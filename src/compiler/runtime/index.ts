import type { Bytecode, CodeSection, Instruction } from '../ir'
import type { Diagnostic } from '../diagnostics'
import {
  compare, emptyArray, invalid, isArray, keyOf, limit, number, numeric, outsideSubset, RuntimeFailure, stringify, truth,
  type Numeric, type Value,
} from './values'

export const runtimeLimits = {
  milliseconds: 1000, instructions: 250_000, output: 32_768, calls: 64,
  array: 4096, string: 65_536, work: 1_000_000,
}
type Limits = { [Key in keyof typeof runtimeLimits]: number }
interface Reference { name: string; keys: (number | null)[] }
interface Frame {
  section: CodeSection
  ip: number
  vars: Map<string, Value>
  stack: (Value | Reference)[]
  iterators: Map<string, IterableIterator<[number, Value]>>
}
const encoder = new TextEncoder()

export function execute(bytecode: Bytecode, source: string, limits: Limits = runtimeLimits) {
  const now = () => performance.now()
  const started = now()
  const diagnostics: Diagnostic[] = []
  const output: string[] = []
  let steps = 0, work = 0, written = 0, instruction: Instruction | undefined
  let exitCode = 0
  const functions = new Map(bytecode.slice(1).map(section => [section.name.toLowerCase(), section]))
  const frame = (section: CodeSection, args: Value[] = []): Frame => ({
    section, ip: 0, vars: new Map(section.params.map((name, index) => [name, args[index]])),
    stack: [], iterators: new Map(),
  })
  const frames = [frame(bytecode[0])]

  function charge(amount = 1) {
    work += amount
    if (work > limits.work) limit('Limite de trabalho da máquina virtual atingido.')
    if (now() - started > limits.milliseconds) limit('Tempo máximo de execução atingido.')
  }
  function checkedString(text: string) {
    if (text.length > limits.string) limit('A string excedeu o tamanho máximo permitido.')
    return text
  }
  function checkedNumber(value: number, real?: boolean) {
    if (!Number.isFinite(value)) invalid('O resultado numérico está fora do intervalo representável.')
    return number(value, real || !Number.isSafeInteger(value))
  }
  function warn(code: string, message: string) {
    if (diagnostics.length < 100 && !diagnostics.some(item => item.code === code && item.span?.start === instruction?.span.start)) {
      diagnostics.push({ code, stage: 'Execução', severity: 'aviso', message, span: instruction?.span,
        lexeme: instruction && source.slice(instruction.span.start, instruction.span.end) })
    }
  }
  function text(value: Value) {
    if (isArray(value)) warn('R06', 'A conversão de um array para string produz “Array”.')
    return stringify(value)
  }
  function load(vars: Map<string, Value>, name: string) {
    if (!vars.has(name)) warn('R04', `A variável ${name} não foi inicializada. A leitura produziu null.`)
    return vars.get(name) ?? null
  }
  function index(array: Value, key: number) {
    if (!isArray(array)) {
      if (typeof array === 'string') outsideSubset('A indexação de strings está fora do subconjunto.')
      warn('R05', 'A leitura de posição em um valor que não é array produziu null.')
      return null
    }
    if (!array.entries.has(key)) warn('R05', `O índice ${key} está ausente. A leitura produziu null.`)
    return array.entries.get(key) ?? null
  }
  // Atualiza somente os mapas do caminho. Outras variáveis preservam os arrays anteriores.
  function updateArray(value: Value, keys: Reference['keys'], at: number, replacement: Value): Value {
    if (at === keys.length) return replacement
    const array = value === null || value === false ? emptyArray()
      : isArray(value) ? value : invalid('A escrita por índice exige um array ou uma variável vazia.')
    const key = keys[at] ?? array.next
    if (!Number.isSafeInteger(key)) limit('Limite do índice automático atingido.')
    if (!array.entries.has(key) && array.entries.size >= limits.array) limit('O array excedeu a quantidade máxima de elementos.')
    charge(array.entries.size + 1)
    const entries = new Map(array.entries)
    entries.set(key, updateArray(entries.get(key) ?? null, keys, at + 1, replacement))
    return { entries, next: array.entries.size ? Math.max(array.next, key + 1) : key + 1 }
  }
  function getReference(ref: Reference, vars: Frame['vars']) {
    let value = load(vars, ref.name)
    for (const key of ref.keys) value = index(value, key ?? invalid('[] precisa de um valor para acrescentar.'))
    return value
  }
  function putReference(ref: Reference, vars: Frame['vars'], value: Value) {
    vars.set(ref.name, updateArray(vars.get(ref.name) ?? null, ref.keys, 0, value))
  }
  function arithmetic(op: string, left: Value, right: Value): Value {
    if (op === 'CONCAT') {
      const a = text(left), b = text(right)
      const joined = checkedString(a + b)
      charge(Math.ceil(joined.length / 8))
      return joined
    }
    if (op === 'ADD' && isArray(left) && isArray(right)) {
      charge(left.entries.size + right.entries.size)
      const entries = new Map(left.entries)
      let next = left.next
      for (const [key, value] of right.entries) {
        if (!entries.has(key)) { entries.set(key, value); next = Math.max(next, key + 1) }
        if (entries.size > limits.array) limit('A união excedeu o tamanho máximo de array.')
      }
      return { entries, next }
    }
    const a = numeric(left), b = numeric(right)
    const x = a.number, y = b.number, real = a.real || b.real
    if ((op === 'DIV' && y === 0) || (op === 'MOD' && Math.trunc(y) === 0)) {
      throw new RuntimeFailure('R01', 'Divisão por zero.', 'Verifique se o divisor é diferente de zero.')
    }
    switch (op) {
      case 'ADD': return checkedNumber(x + y, real)
      case 'SUB': return checkedNumber(x - y, real)
      case 'MUL': return checkedNumber(x * y, real)
      case 'DIV': return checkedNumber(x / y, real)
      case 'MOD': return checkedNumber(Math.trunc(x) % Math.trunc(y), false)
      default: return checkedNumber(x ** y, real)
    }
  }

  function rounded(value: Numeric, precision: number) {
    const power = 10 ** precision
    const magnitude = Math.abs(value.number) * power
    if (!Number.isFinite(magnitude) && precision > 0) return checkedNumber(value.number, true)
    const roundedMagnitude = Math.floor(magnitude + 0.5 + Math.min(1e-8, magnitude * Number.EPSILON))
    return checkedNumber(Math.sign(value.number) * roundedMagnitude / power, true)
  }
  function native(name: string, args: Value[]): Value {
    const first = args[0]
    if (name === 'count') return isArray(first) ? number(first.entries.size) : invalid('count() exige um array.')
    if (name === 'strlen') {
      if (isArray(first)) invalid('strlen() exige um valor conversível para string.')
      const string = text(first)
      charge(Math.ceil(string.length / 8))
      return number(encoder.encode(string).length)
    }
    const value = numeric(first)
    if (name === 'abs') return checkedNumber(Math.abs(value.number), value.real)
    const precision = args.length > 1 ? Math.trunc(numeric(args[1]).number) : 0
    if (name === 'round' || name === 'number_format') {
      if (!Number.isFinite(precision) || Math.abs(precision) > 20) limit('A precisão deve estar entre -20 e 20.')
      const digits = name === 'number_format' ? Math.max(0, precision) : precision
      const result = rounded(value, precision)
      if (name === 'round') return result
      const decimal = args.length > 2 ? text(args[2]) : '.'
      const thousands = args.length > 3 ? text(args[3]) : ','
      const parts = new Intl.NumberFormat('en-US', {
        minimumFractionDigits: digits, maximumFractionDigits: digits,
      }).formatToParts(Object.is(result.number, -0) ? 0 : result.number)
      let formatted = ''
      for (const part of parts) {
        formatted = checkedString(formatted + (part.type === 'decimal' ? decimal : part.type === 'group' ? thousands : part.value))
      }
      return formatted
    }
    return invalid(`Função “${name}” indisponível.`)
  }
  try {
    while (frames.length) {
      const active = frames.at(-1)!
      const { stack, vars, iterators } = active
      instruction = active.section.instructions[active.ip++]
      if (++steps > limits.instructions) limit('Limite de instruções atingido. Verifique se o programa contém um laço infinito.')
      charge()
      const value = () => stack.pop() as Value
      const ref = () => stack.pop() as Reference
      switch (instruction.op) {
        case 'PUSH_CONST':
          stack.push(typeof instruction.value === 'number' ? checkedNumber(instruction.value, instruction.real)
            : typeof instruction.value === 'string' ? checkedString(instruction.value) : instruction.value)
          break
        case 'LOAD_VAR': stack.push(load(vars, instruction.arg)); break
        case 'MAKE_REF': {
          const keys: Reference['keys'] = []
          for (let i = instruction.appendFlags.length - 1; i >= 0; i--) {
            keys.unshift(instruction.appendFlags[i] ? null : keyOf(value()))
          }
          stack.push({ name: instruction.name, keys }); break
        }
        case 'LOAD_REF': stack.push(getReference(ref(), vars)); break
        case 'STORE_REF': {
          const replacement = value()
          putReference(ref(), vars, replacement)
          stack.push(replacement)
          break
        }
        case 'GET_INDEX': {
          const key = instruction.append ? invalid('Informe um índice para ler o array.') : keyOf(value())
          stack.push(index(value(), key))
          break
        }
        case 'MAKE_ARRAY': {
          const count = instruction.arg
          if (count > limits.array) limit('O literal excedeu o tamanho máximo de array.')
          charge(count)
          const values = stack.splice(stack.length - count, count) as Value[]
          stack.push({ entries: new Map(values.map((item, key) => [key, item])), next: count })
          break
        }
        case 'POP': stack.pop(); break
        case 'DUP': stack.push(stack.at(-1)!); break
        case 'UPDATE': {
          const target = ref(), before = getReference(target, vars)
          if (typeof before === 'boolean' || typeof before === 'string') outsideSubset('Incremento e decremento aceitam somente números e null neste subconjunto.')
          const numericValue = numeric(before)
          const after = before === null && instruction.delta < 0 ? null
            : checkedNumber(numericValue.number + instruction.delta, numericValue.real)
          putReference(target, vars, after)
          stack.push(instruction.prefix ? after : before)
          break
        }
        case 'UNARY': {
          const operand = value()
          if (instruction.arg === '!') stack.push(!truth(operand))
          else {
            const n = numeric(operand)
            stack.push(checkedNumber(instruction.arg === '-' ? -n.number : n.number, n.real))
          }
          break
        }
        case 'ADD': case 'SUB': case 'MUL': case 'DIV': case 'MOD': case 'POW': case 'CONCAT': {
          const right = value()
          stack.push(arithmetic(instruction.op, value(), right)); break
        }
        case 'COMPARE': {
          const right = value()
          stack.push(compare(instruction.arg, value(), right, charge)); break
        }
        case 'TO_BOOL': stack.push(truth(value())); break
        case 'JUMP': active.ip = instruction.arg; break
        case 'JUMP_IF_FALSE': if (!truth(value())) active.ip = instruction.arg; break
        case 'JUMP_IF_TRUE': if (truth(value())) active.ip = instruction.arg; break
        case 'PRINT': {
          const chunk = text(value())
          if (written + chunk.length > limits.output) {
            output.push(chunk.slice(0, limits.output - written))
            limit('A saída foi truncada ao atingir o limite do terminal.')
          }
          if (chunk) output.push(chunk)
          written += chunk.length
          break
        }
        case 'ITER_BEGIN': {
          const array = value()
          if (isArray(array)) iterators.set(instruction.arg, array.entries.entries())
          else {
            warn('R07', 'foreach recebeu um valor que não é array. O corpo foi ignorado.')
            iterators.set(instruction.arg, emptyArray().entries.entries())
          }
          break
        }
        case 'ITER_NEXT': {
          const entry = iterators.get(instruction.id)!.next()
          if (entry.done) active.ip = instruction.address
          else {
            if (instruction.key) vars.set(instruction.key, number(entry.value[0]))
            vars.set(instruction.item, entry.value[1])
          }
          break
        }
        case 'ITER_END': iterators.delete(instruction.arg); break
        case 'CALL': {
          const args = stack.splice(stack.length - instruction.argc, instruction.argc) as Value[]
          const fn = functions.get(instruction.name)
          if (fn) {
            if (frames.length > limits.calls) limit('Limite de profundidade de chamadas atingido.')
            frames.push(frame(fn, args))
          } else stack.push(native(instruction.name, args))
          break
        }
        case 'RETURN': {
          const result = value()
          frames.pop(); frames.at(-1)?.stack.push(result)
          break
        }
        case 'HALT': frames.pop(); break
      }
    }
  } catch (error) {
    if (!(error instanceof RuntimeFailure)) throw error
    exitCode = 1
    diagnostics.push({
      code: error.code, stage: error.unsupported ? 'Não suportado' : 'Execução', severity: 'erro', message: error.message, suggestion: error.suggestion,
      span: instruction?.span, lexeme: instruction && source.slice(instruction.span.start, instruction.span.end),
    })
  }
  return { output: output.join(''), diagnostics, exitCode, milliseconds: now() - started, steps }
}
