import type { Diagnostic, Span, Stage } from '../diagnostics'

export const keywords = 'echo print if elseif else while for foreach as break continue function return true false null and or xor'.split(' ')
const unsupported = new Set('class new namespace trait interface try catch finally throw include include_once require require_once use switch match do declare global static const yield fn list array unset isset empty exit die goto enum public protected private extends implements'.split(' '))
const operators = '... === !== **= <=> ??= <<= >>= == != <> >= <= ++ -- += -= *= /= %= .= && || ** => ?? -> :: << >> &= |= ^= + - * / % . = > < ! & | ^ ~ ? @'.split(' ')
const supportedOperators = new Set('=== !== == != <> >= <= ++ -- += -= *= /= %= .= && || ** **= => + - * / % . = > < !'.split(' '))
export type Category = 'TAG_ABERTURA' | 'TAG_FECHAMENTO' | 'VARIAVEL' | 'PALAVRA_CHAVE' | 'IDENTIFICADOR' | 'INTEIRO' | 'REAL' | 'STRING' | 'OPERADOR' | 'DELIMITADOR' | 'T_INLINE_HTML' | 'EOF'
export interface Token extends Span {
  category: Category
  kind: string
  lexeme: string
  value?: string | number
}

export function lex(source: string) {
  const tokens: Token[] = []
  const diagnostics: Diagnostic[] = []
  let offset = 0, line = 1, column = 1, php = false
  const peek = () => source[offset] ?? ''
  const starts = (value: string) => source.startsWith(value, offset)
  function advance(count = 1) {
    while (count-- > 0 && offset < source.length) {
      const ch = source[offset++]
      if (ch === '\r' || (ch === '\n' && source[offset - 2] !== '\r')) { line++; column = 1 }
      else if (ch !== '\n') column++
    }
  }
  const letter = (ch: string) => /[A-Za-z_\u0080-\uFFFF]/.test(ch)
  const digit = (ch: string) => /[0-9]/.test(ch)
  const word = (ch: string) => letter(ch) || digit(ch)
  const opener = () => /^<\?php(?=\s|$)/i.test(source.slice(offset, offset + 6))

  while (offset < source.length) {
    const start = offset, startLine = line, startColumn = column
    const span = () => ({ start, end: offset, line: startLine, column: startColumn })
    const raw = () => source.slice(start, offset)
    const emit = (category: Category, kind: string = category, value?: string | number) =>
      tokens.push({ ...span(), category, kind, lexeme: raw(), value })
    const issue = (code: string, message: string, suggestion?: string, stage: Stage = 'Léxico') =>
      diagnostics.push({ code, stage, severity: 'erro', message, span: span(), lexeme: raw(), suggestion })
    const ch = peek()
    if (!php) {
      if (opener()) { advance(5); emit('TAG_ABERTURA', 'open'); php = true }
      else if (starts('<?=')) {
        advance(3); php = true
        issue('L07', 'A tag curta de saída está fora do subconjunto.', 'Use <?php e echo.', 'Não suportado')
      } else {
        do { advance() } while (offset < source.length && !opener() && !starts('<?='))
        emit('T_INLINE_HTML')
      }
    } else if (starts('?>')) {
      advance(2); emit('TAG_FECHAMENTO', 'close'); php = false
      if (starts('\r\n')) advance(2)
      else if (peek() === '\n' || peek() === '\r') advance()
    } else if (/\s/.test(ch)) advance()
    else if (starts('//') || (ch === '#' && !starts('#['))) {
      while (peek() && !/[\r\n]/.test(peek()) && !starts('?>')) advance()
    } else if (starts('/*')) {
      advance(2)
      while (peek() && !starts('*/')) advance()
      if (peek()) advance(2)
      else issue('E06', 'Comentário de bloco sem fechamento.', 'Finalize o comentário com */.')
    } else if (ch === '$') {
      advance()
      if (letter(peek())) {
        while (word(peek())) advance()
        emit('VARIAVEL')
      } else if (peek() === '$' || peek() === '{') {
        advance()
        issue('L07', 'Variáveis com nome determinado em execução estão fora do subconjunto.', undefined, 'Não suportado')
      } else {
        while (word(peek())) advance()
        issue('E01', `A variável “${raw()}” possui um nome inválido.`, 'Inicie o nome com letra ou sublinhado, como $nome1.')
      }
    } else if (letter(ch)) {
      while (word(peek())) advance()
      const name = raw().toLowerCase()
      if (keywords.includes(name)) emit('PALAVRA_CHAVE', name)
      else if (unsupported.has(name)) issue('L07', `O recurso “${raw()}” está fora do subconjunto.`, undefined, 'Não suportado')
      else emit('IDENTIFICADOR')
    } else if (digit(ch) || (ch === '.' && digit(source[offset + 1] ?? ''))) {
      while (digit(peek())) advance()
      const real = peek() === '.'
      if (real) {
        advance()
        const decimal = offset
        while (digit(peek())) advance()
        if (offset === decimal || ch === '.') {
          issue('E03', 'Este formato decimal está fora do subconjunto.', 'Escreva dígitos antes e depois do ponto, como 1.0 ou 0.5.', 'Não suportado')
          continue
        }
      }
      if (word(peek()) || (ch === '0' && !real && raw().length > 1)) {
        while (word(peek())) advance()
        issue('L07', 'Este formato numérico está fora do subconjunto.', 'Use decimal sem prefixo, expoente ou separadores.', 'Não suportado')
      } else if (!Number.isFinite(Number(raw()))) issue('E03', 'Número acima do limite de representação.')
      else emit(real ? 'REAL' : 'INTEIRO', real ? 'REAL' : 'INTEIRO', Number(raw()))
    } else if (ch === '"' || ch === "'") {
      advance()
      let value = '', interpolation = false
      while (peek() && peek() !== ch) {
        const current = peek()
        advance()
        if (ch === '"' && (current === '$' && (letter(peek()) || peek() === '{'))) interpolation = true
        if (current === '\\' && peek()) {
          const next = peek()
          advance()
          const escapes: Record<string, string> = { n: '\n', r: '\r', t: '\t', v: '\v', e: '\x1b', f: '\f', '$': '$' }
          if (next === ch || next === '\\') value += next
          else if (ch === '"' && next in escapes) value += escapes[next]
          else {
            if (ch === '"' && /[0-7xu]/.test(next)) interpolation = true
            value += current + next
          }
        } else value += current
      }
      if (!peek()) issue('E04', 'String sem aspas de fechamento.', `Finalize a string com ${ch}.`)
      else {
        advance()
        if (interpolation) issue('L07', 'Interpolação ou escape avançado em string está fora do subconjunto.', 'Use concatenação para inserir valores.', 'Não suportado')
        else emit('STRING', 'STRING', value)
      }
    } else if (starts('<<<') || ch === '`' || ch === '\\') {
      advance(starts('<<<') ? 3 : 1)
      issue('L07', 'Este delimitador introduz um recurso fora do subconjunto.', undefined, 'Não suportado')
    } else if (';,:(){}[]'.includes(ch) && !starts('::')) {
      advance(); emit('DELIMITADOR', ch)
    } else {
      const operator = operators.find(starts)
      if (operator) {
        advance(operator.length)
        if (supportedOperators.has(operator)) emit('OPERADOR', operator)
        else issue(operator === '&' || operator === '|' ? 'E02' : 'L07',
          `O operador “${operator}” está fora do subconjunto.`, undefined, 'Não suportado')
      } else if (starts('#[')) {
        advance(2); issue('L07', 'Atributos PHP estão fora do subconjunto.', undefined, 'Não suportado')
      } else {
        advance(); issue('E05', `Caractere inesperado no código PHP: “${raw()}”.`)
      }
    }
    if (diagnostics.length >= 100) break
  }
  tokens.push({ category: 'EOF', kind: 'EOF', lexeme: '', start: offset, end: offset, line, column })
  return { tokens, diagnostics }
}
