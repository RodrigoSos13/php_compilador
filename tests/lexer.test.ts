import { describe, expect, it } from 'vitest'
import { lex } from '../src/compiler/lexer'

describe('Analisador léxico', () => {
  it('reconhece tags, HTML, palavras reservadas e identificadores, preservando lexemas', () => {
    const result = lex('<p><?PHP IF ($A === $a) EcHo contar($_b1); ?>\n</p>')
    expect(result.diagnostics).toEqual([])
    expect(result.tokens.map(({ category, lexeme }) => [category, lexeme])).toEqual([
      ['T_INLINE_HTML', '<p>'], ['TAG_ABERTURA', '<?PHP'], ['PALAVRA_CHAVE', 'IF'],
      ['DELIMITADOR', '('], ['VARIAVEL', '$A'], ['OPERADOR', '==='], ['VARIAVEL', '$a'],
      ['DELIMITADOR', ')'], ['PALAVRA_CHAVE', 'EcHo'], ['IDENTIFICADOR', 'contar'],
      ['DELIMITADOR', '('], ['VARIAVEL', '$_b1'], ['DELIMITADOR', ')'], ['DELIMITADOR', ';'],
      ['TAG_FECHAMENTO', '?>'], ['T_INLINE_HTML', '</p>'], ['EOF', ''],
    ])
  })
  it('reconhece números, aspas e escapes', () => {
    const result = lex(String.raw`<?php 0 16 7.0 0.5 "a\n\"b" 'a\n\'b'`)
    expect(result.diagnostics).toEqual([])
    expect(result.tokens.slice(1, -1).map(({ category, value }) => [category, value])).toEqual([
      ['INTEIRO', 0], ['INTEIRO', 16], ['REAL', 7], ['REAL', 0.5], ['STRING', 'a\n"b'], ['STRING', "a\\n'b"],
    ])
  })
  it('aplica o casamento mais longo', () => {
    const operators = '=== == >= <= != !== ++ += -- -= *= /= %= .= **= ** && || =>'
    expect(lex('<?php ' + operators).tokens.slice(1, -1).map(token => token.lexeme)).toEqual(operators.split(' '))
  })
  it('ignora comentários e acompanha linha, coluna e offsets CRLF', () => {
    const source = '<?php\r\n// comentário\r\n# comentário\r\n/* linha\r\n linha */\r\n  $nome // até ?>\r\nHTML'
    const { tokens, diagnostics } = lex(source)
    expect(diagnostics).toEqual([])
    const variable = tokens[1]
    expect(variable).toMatchObject({ lexeme: '$nome', line: 6, column: 3 })
    expect(source.slice(variable.start, variable.end)).toBe('$nome')
    expect(tokens[3]).toMatchObject({ lexeme: 'HTML', line: 7, column: 1 })
  })
  it('recupera de erros E01, E02, E03 e E05 preservando tokens seguintes', () => {
    const result = lex('<?php\n$1nome & 1. \u0007; echo 2;')
    expect(result.diagnostics.map(item => item.code)).toEqual(['E01', 'E02', 'E03', 'E05'])
    expect(result.diagnostics[0]).toMatchObject({ lexeme: '$1nome', span: { line: 2, column: 1 } })
    expect(result.diagnostics.slice(1, 3).map(item => item.stage)).toEqual(['Não suportado', 'Não suportado'])
    expect(result.tokens.map(token => token.lexeme)).toContain('echo')
  })
  it.each([['"ab', 'E04'], ["'ab", 'E04'], ['/* ab', 'E06']])('diagnostica fim inesperado em %s', (fragment, code) => {
    expect(lex('<?php ' + fragment).diagnostics[0].code).toBe(code)
  })
})
