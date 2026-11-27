import type { Block, Expression, Program, Statement, Target, Variable } from '../ast'
import type { Diagnostic, Span } from '../diagnostics'
import type { Token } from '../lexer'

const assignment = new Set('= += -= *= /= %= .= **='.split(' '))
const precedence: Record<string, number> = {
  or: 1, xor: 2, and: 3,
  '=': 4, '+=': 4, '-=': 4, '*=': 4, '/=': 4, '%=': 4, '.=': 4, '**=': 4,
  '||': 5, '&&': 6,
  '==': 7, '!=': 7, '<>': 7, '===': 7, '!==': 7,
  '<': 8, '>': 8, '<=': 8, '>=': 8, '.': 9,
  '+': 10, '-': 10, '*': 11, '/': 11, '%': 11, '**': 13,
}
const statementStart = new Set('if elseif else while for foreach function echo print return break continue {'.split(' '))
class ParseFailure extends Error {}

export function parse(tokens: Token[]) {
  const diagnostics: Diagnostic[] = []
  let index = 0, depth = 0
  const current = () => tokens[index]
  const kind = () => current().kind
  const take = () => kind() === 'EOF' ? current() : tokens[index++]
  const match = (type: string) => kind() === type && !!take()
  const span = (start: Span): Span => ({
    start: start.start, line: start.line, column: start.column,
    end: Math.max(start.end, tokens[index - 1]?.end ?? start.end),
  })

  function fail(message: string, suggestion?: string, token = current(), unsupported = false): never {
    diagnostics.push({
      code: unsupported ? 'S02' : 'S01', stage: unsupported ? 'Não suportado' : 'Sintático',
      severity: 'erro', message, span: token, lexeme: token.lexeme, suggestion,
    })
    throw new ParseFailure()
  }

  function need(type: string, message = `Esperava “${type}”.`) {
    if (kind() !== type) fail(message, type.length === 1 ? `Insira “${type}” nesta posição.` : undefined)
    return take()
  }

  function nested<T>(action: () => T): T {
    if (depth >= 128) fail('O aninhamento excedeu o limite de 128 níveis.')
    depth++
    try { return action() } finally { depth-- }
  }

  function sequence(stop: string): Statement[] {
    const body: Statement[] = []
    while (kind() !== stop && kind() !== 'EOF' && diagnostics.length < 100) {
      const start = index
      if (match('open') || match('close')) continue
      try { body.push(statement()) } catch (error) {
        if (!(error instanceof ParseFailure)) throw error
        // Garante progresso e preserva a próxima instrução ou o fim do bloco.
        if (index === start && kind() !== stop) take()
        while (![stop, 'EOF', 'close', 'open', 'T_INLINE_HTML'].includes(kind())) {
          if (match(';') || statementStart.has(kind())) break
          take()
        }
      }
    }
    return body
  }

  function endStatement() {
    if (kind() === 'close') return
    need(';', 'Falta ponto e vírgula ao final da instrução.')
  }

  function block(): Block {
    const start = need('{')
    const body = sequence('}')
    need('}', 'Falta fechar o bloco com “}”.')
    return { kind: 'Block', body, span: span(start) }
  }

  function variable(): Variable {
    const token = need('VARIAVEL', 'Esperava uma variável iniciada por $.')
    return { kind: 'Variable', name: token.lexeme, span: token }
  }

  function list(end: string, trailing = false, min = 1): Expression[] {
    const items: Expression[] = []
    if (kind() !== end) {
      do {
        if (trailing && kind() === end) break
        items.push(expression(min))
      } while (match(','))
    }
    return items
  }

  function condition() {
    need('(')
    const test = expression()
    need(')')
    if (kind() === ':') fail('A sintaxe de controle com dois-pontos está fora do subconjunto.', 'Use chaves para delimitar o corpo.', current(), true)
    return test
  }

  function conditional(start: Token): Statement {
    const test = condition()
    const then = statement()
    let otherwise: Statement | null = null
    if (kind() === 'elseif') {
      const branch = take()
      otherwise = nested(() => conditional(branch))
    } else if (match('else')) otherwise = statement()
    return { kind: 'IfStatement', test, then, otherwise, span: span(start) }
  }

  function statement(): Statement {
    return nested(() => {
      const start = current()
      switch (kind()) {
        case '{': return block()
        case ';': take(); return { kind: 'EmptyStatement', span: start }
        case 'T_INLINE_HTML': take(); return { kind: 'InlineHtml', text: start.lexeme, span: start }
        case 'if': return conditional(take())
        case 'while': {
          take()
          const test = condition(), body = statement()
          return { kind: 'WhileStatement', test, body, span: span(start) }
        }
        case 'for': {
          take(); need('(')
          const init = list(';'); need(';')
          const test = list(';'); need(';')
          const step = list(')'); need(')')
          if (kind() === ':') fail('A sintaxe alternativa de for está fora do subconjunto.', 'Use chaves.', current(), true)
          const body = statement()
          return { kind: 'ForStatement', init, test, step, body, span: span(start) }
        }
        case 'foreach': {
          take(); need('(')
          const array = expression(); need('as')
          const first = variable()
          const key = match('=>') ? first : null
          const item = key ? variable() : first
          need(')')
          if (kind() === ':') fail('A sintaxe alternativa de foreach está fora do subconjunto.', 'Use chaves.', current(), true)
          const body = statement()
          return { kind: 'ForeachStatement', array, key, item, body, span: span(start) }
        }
        case 'function': {
          take()
          const name = need('IDENTIFICADOR', 'Informe um nome para a função.').lexeme
          need('(')
          const params: Variable[] = []
          while (kind() !== ')') {
            if (kind() === 'IDENTIFICADOR' || kind() === '?') fail('Parâmetros tipados estão fora do subconjunto.', undefined, current(), true)
            params.push(variable())
            if (kind() === '=') fail('Parâmetros com valor padrão estão fora do subconjunto.', undefined, current(), true)
            if (!match(',')) break
          }
          need(')')
          if (kind() === ':') fail('Tipos de retorno estão fora do subconjunto.', undefined, current(), true)
          const body = block()
          return { kind: 'FunctionDeclaration', name, params, body, span: span(start) }
        }
        case 'return': {
          take()
          const value = [';', 'close'].includes(kind()) ? null : expression()
          endStatement()
          return { kind: 'ReturnStatement', value, span: span(start) }
        }
        case 'break':
        case 'continue':
          take()
          if (kind() === 'INTEIRO') fail('Níveis explícitos de laços estão fora do subconjunto.', undefined, current(), true)
          endStatement()
          return { kind: start.kind === 'break' ? 'BreakStatement' : 'ContinueStatement', span: span(start) }
        case 'echo': {
          take()
          const values = [expression()]
          while (match(',')) values.push(expression())
          endStatement()
          return { kind: 'EchoStatement', values, span: span(start) }
        }
        default: {
          const value = expression()
          endStatement()
          return { kind: 'ExpressionStatement', expression: value, span: span(start) }
        }
      }
    })
  }

  function target(value: Expression): Target {
    if (value.kind === 'Variable') return value
    if (value.kind === 'IndexExpression') {
      let root: Expression = value
      while (root.kind === 'IndexExpression') root = root.array
      if (root.kind === 'Variable') return value
    }
    return fail('Atribuição ou atualização exige uma variável ou posição de um array.')
  }

  function prefix(): Expression {
    const token = current()
    switch (token.kind) {
      case 'VARIAVEL': return variable()
      case 'STRING': case 'INTEIRO': case 'REAL':
        take()
        return { kind: 'Literal', value: token.value!, numericType: token.kind === 'INTEIRO' ? 'Inteiro' : token.kind === 'REAL' ? 'Real' : undefined, span: token }
      case 'true': case 'false': case 'null':
        take(); return { kind: 'Literal', value: token.kind === 'null' ? null : token.kind === 'true', span: token }
      case 'IDENTIFICADOR': {
        take()
        if (!match('(')) fail(`O identificador “${token.lexeme}” precisa ser uma chamada de função neste subconjunto.`, undefined, token, true)
        const args = list(')', true)
        need(')')
        return { kind: 'FunctionCall', name: token.lexeme, args, span: span(token) }
      }
      case '(': {
        take(); const value = expression(); need(')')
        return { ...value, span: span(token) }
      }
      case '[': {
        take(); const items = list(']', true)
        if (kind() === '=>') fail('Chaves explícitas em literais de array estão fora do subconjunto.', undefined, current(), true)
        need(']')
        return { kind: 'ArrayExpression', items, span: span(token) }
      }
      case 'print':
        take()
        return { kind: 'PrintExpression', value: expression(4), span: span(token) }
      case '!': case '+': case '-':
        take()
        return { kind: 'UnaryExpression', operator: token.kind, operand: expression(12), span: span(token) }
      case '++': case '--': {
        take()
        const value = expression(14)
        return { kind: 'UpdateExpression', operator: token.kind, target: target(value), prefix: true, span: span(token) }
      }
      default: return fail(`Esperava uma expressão, encontrei ${token.lexeme ? `“${token.lexeme}”` : 'o fim do arquivo'}.`)
    }
  }

  // A precedência mínima define quais operadores pertencem à chamada atual.
  function expression(min = 1): Expression {
    return nested(() => {
      const start = current()
      let left = prefix()
      let grouped = start.kind === '('
      let chain = 0
      while (true) {
        if (chain++ > 128) fail('A expressão excedeu o limite de 128 operações encadeadas.')
        if (match('[')) {
          const key = kind() === ']' ? null : expression()
          need(']')
          left = { kind: 'IndexExpression', array: left, index: key, span: span(start) }
          grouped = false
          continue
        }
        const operator = kind()
        if (min <= 13 && (operator === '++' || operator === '--')) {
          take()
          left = { kind: 'UpdateExpression', target: target(left), operator, prefix: false, span: span(start) }
          grouped = false
          continue
        }
        const level = Object.hasOwn(precedence, operator) ? precedence[operator] : 0
        if (level < min) return left
        if ((level === 7 || level === 8) && left.kind === 'BinaryExpression' &&
            precedence[left.operator] === level && !grouped) {
          fail('Comparações do mesmo nível precisam de parênteses quando encadeadas.')
        }
        take()
        const right = expression(assignment.has(operator) || operator === '**' ? level : level + 1)
        left = assignment.has(operator)
          ? { kind: 'Assignment', target: target(left), operator, value: right, span: span(start) }
          : { kind: 'BinaryExpression', operator, left, right, span: span(start) }
        grouped = false
      }
    })
  }

  const body = sequence('EOF')
  const ast: Program = { kind: 'Program', body, span: span(tokens[0]) }
  return { ast, diagnostics }
}
