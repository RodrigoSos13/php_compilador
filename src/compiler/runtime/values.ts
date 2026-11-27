export interface Numeric { number: number; real: boolean }
export interface IndexedArray { entries: Map<number, Value>; next: number }
export type Value = Numeric | IndexedArray | string | boolean | null
export const number = (value: number, real = !Number.isSafeInteger(value)): Numeric => ({ number: value, real })
export const isArray = (value: Value): value is IndexedArray => value !== null && typeof value === 'object' && 'entries' in value
const isNumber = (value: Value): value is Numeric => value !== null && typeof value === 'object' && 'number' in value

export class RuntimeFailure extends Error {
  constructor(public code: string, message: string, public suggestion?: string, public unsupported = false) { super(message) }
}
export const limit = (message: string): never => { throw new RuntimeFailure('R02', message) }
export const invalid = (message: string): never => { throw new RuntimeFailure('R03', message) }
export const outsideSubset = (message: string): never => { throw new RuntimeFailure('R08', message, undefined, true) }
export function truth(value: Value) {
  if (isArray(value)) return value.entries.size > 0
  if (isNumber(value)) return value.number !== 0
  return value !== '' && value !== '0' && Boolean(value)
}
const numericPattern = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i
export function numeric(value: Value): Numeric {
  if (isNumber(value)) return value
  if (value === null || typeof value === 'boolean') return number(Number(value))
  if (typeof value === 'string' && numericPattern.test(value.trim())) {
    return number(Number(value), /[.e]/i.test(value))
  }
  return invalid('A operação exige um valor numérico ou uma string numérica.')
}
export function stringify(value: Value): string {
  if (isArray(value)) return 'Array'
  if (isNumber(value)) return String(value.number)
  return value === true ? '1' : value === false || value === null ? '' : value
}
export function keyOf(value: Value): number {
  if (typeof value === 'string' && !/^-?(0|[1-9]\d*)$/.test(value)) outsideSubset('Chaves de array que não representam índices inteiros estão fora do subconjunto.')
  const key = value === null ? NaN : Math.trunc(numeric(value).number)
  if (!Number.isSafeInteger(key)) invalid('A chave precisa ser um inteiro dentro do intervalo seguro.')
  return key
}
export const emptyArray = (): IndexedArray => ({ entries: new Map(), next: 0 })

export function compare(operator: string, left: Value, right: Value, charge: () => void) {
  function order(a: Value, b: Value, strict: boolean, depth = 0): number {
    charge()
    if (depth > 64) limit('A comparação excedeu o limite de profundidade de arrays.')
    if (a === b) return 0
    if (isArray(a) && isArray(b)) {
      if (a.entries.size !== b.entries.size) return Math.sign(a.entries.size - b.entries.size)
      const keys = strict ? b.entries.keys() : null
      for (const [key, item] of a.entries) {
        if ((keys && keys.next().value !== key) || !b.entries.has(key)) return NaN
        const result = order(item, b.entries.get(key)!, strict, depth + 1)
        if (result !== 0) return result
      }
      return 0
    }
    if (isNumber(a) && isNumber(b)) {
      if (strict && a.real !== b.real) return NaN
      return Math.sign(a.number - b.number)
    }
    if (strict) return NaN
    if (typeof a === 'boolean' || typeof b === 'boolean') return Number(truth(a)) - Number(truth(b))
    if (a === null || b === null) {
      if (typeof a === 'string' || typeof b === 'string') {
        a ??= ''; b ??= ''
      } else return Number(truth(a)) - Number(truth(b))
    }
    if (isArray(a) || isArray(b)) return isArray(a) ? 1 : -1
    const numericString = (value: Value) => typeof value === 'string' && numericPattern.test(value.trim())
    if ((isNumber(a) || numericString(a)) && (isNumber(b) || numericString(b))) {
      return Math.sign(numeric(a).number - numeric(b).number)
    }
    const aText = stringify(a), bText = stringify(b)
    return aText === bText ? 0 : aText < bText ? -1 : 1
  }

  if (operator === 'xor') return truth(left) !== truth(right)
  const result = order(left, right, operator === '===' || operator === '!==')
  switch (operator) {
    case '==': case '===': return result === 0
    case '!=': case '<>': case '!==': return result !== 0
    case '<': return result < 0
    case '>': return result > 0
    case '<=': return result <= 0
    case '>=': return result >= 0
    default: return invalid('Comparação desconhecida.')
  }
}
