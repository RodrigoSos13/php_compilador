import { lex } from './lexer'
import { parse } from './parser'
import { analyze } from './semantic'
import { generate } from './ir'
import { execute } from './runtime'
import type { Program } from './ast'
import type { Diagnostic } from './diagnostics'
import type { Token } from './lexer'
import type { SymbolEntry } from './semantic'
import type { Bytecode } from './ir'

export const sourceLimit = 100_000
export const tokenLimit = 12_000
const astDepthLimit = 256

// Expansões iterativas do parser também podem formar uma cadeia longa de nós.
function excessiveDepth(program: Program) {
  const pending: { node: object; depth: number }[] = [{ node: program, depth: 1 }]
  while (pending.length) {
    const { node, depth } = pending.pop()!
    if (depth > astDepthLimit) return true
    for (const property of Object.values(node)) {
      const children: unknown[] = Array.isArray(property) ? property : [property]
      for (const child of children) {
        if (child && typeof child === 'object' && 'kind' in child) pending.push({ node: child, depth: depth + 1 })
      }
    }
  }
  return false
}
export interface Compilation {
  tokens: Token[]
  ast: Program | null
  symbols: SymbolEntry[]
  bytecode: Bytecode | null
  diagnostics: Diagnostic[]
  stages: string[]
  runtime: ReturnType<typeof execute> | null
}

export function compile(source: string, run = false): Compilation {
  const result: Compilation = {
    tokens: [], ast: null, symbols: [], bytecode: null, diagnostics: [], stages: [], runtime: null,
  }
  if (source.length > sourceLimit) {
    result.diagnostics.push({
      code: 'C01', stage: 'Léxico', severity: 'erro', message: `O código excede o limite de ${sourceLimit.toLocaleString('pt-BR')} caracteres.`,
    })
    return result
  }
  const lexical = lex(source)
  result.tokens = lexical.tokens
  result.diagnostics = lexical.diagnostics
  if (lexical.diagnostics.length) return result
  result.stages.push('Análise léxica concluída.')
  if (lexical.tokens.length > tokenLimit) {
    result.diagnostics.push({ code: 'C02', severity: 'erro', stage: 'Sintático', message: 'O programa excede o limite de tokens para análise sintática.' })
    return result
  }
  const syntax = parse(lexical.tokens)
  result.diagnostics.push(...syntax.diagnostics)
  if (excessiveDepth(syntax.ast)) {
    result.diagnostics.push({
      code: 'C02', severity: 'erro', stage: 'Sintático',
      message: `A árvore sintática excede o limite de ${astDepthLimit} níveis. Divida expressões extensas.`,
    })
    return result
  }
  result.ast = syntax.ast
  if (syntax.diagnostics.length) return result
  result.stages.push('Análise sintática concluída.')
  const semantics = analyze(syntax.ast, source)
  result.symbols = semantics.symbols
  result.diagnostics.push(...semantics.diagnostics)
  if (semantics.diagnostics.some(item => item.severity === 'erro')) return result
  result.stages.push('Análise semântica concluída.')
  result.bytecode = generate(syntax.ast)
  result.stages.push('Código intermediário gerado.')
  if (run) {
    result.runtime = execute(result.bytecode, source)
    result.diagnostics.push(...result.runtime.diagnostics)
  }
  return result
}
