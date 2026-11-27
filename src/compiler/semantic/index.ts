import type { Expression, Program, Statement, Target, Variable } from '../ast'
import type { Diagnostic, Span } from '../diagnostics'

export const nativeArity = new Map<string, readonly number[]>([
  ['count', [1]], ['strlen', [1]], ['abs', [1]], ['round', [1, 2]],
  ['number_format', [1, 2, 3, 4]],
])
type KnownType = 'Inteiro' | 'Real' | 'String' | 'Booleano' | 'Null' | 'Array' | 'Dinâmico'
export interface SymbolEntry {
  name: string
  category: 'Variável' | 'Função' | 'Parâmetro'
  type: KnownType
  scope: string
  span: Span
}

export function analyze(ast: Program, source: string) {
  const diagnostics: Diagnostic[] = []
  const symbols: SymbolEntry[] = []
  const functions = new Map<string, number>()
  let scope = 'Global'
  let locals = new Map<string, SymbolEntry>()
  let initialized = new Set<string>()

  function report(code: string, message: string, span: Span, severity: Diagnostic['severity'] = 'erro', suggestion?: string, unsupported = false) {
    if (diagnostics.length >= 100) return
    diagnostics.push({ code, stage: unsupported ? 'Não suportado' : 'Semântico', severity, message, span, lexeme: source.slice(span.start, span.end), suggestion })
  }

  function define(variable: Variable, type: KnownType, category: 'Variável' | 'Parâmetro' = 'Variável') {
    const prior = locals.get(variable.name)
    if (prior) {
      if (type !== prior.type) prior.type = 'Dinâmico'
    } else {
      const entry: SymbolEntry = { name: variable.name, category, type, scope, span: variable.span }
      locals.set(variable.name, entry)
      symbols.push(entry)
    }
    initialized.add(variable.name)
  }

  function read(variable: Variable) {
    if (!initialized.has(variable.name)) {
      report('M01', `A variável ${variable.name} pode não estar inicializada neste caminho.`,
        variable.span, 'aviso', 'Atribua um valor antes da leitura.')
    }
  }

  function assignmentRoot(node: Target, readsValue: boolean): Variable {
    if (node.kind === 'Variable') {
      if (readsValue) read(node)
      return node
    }
    const root = assignmentRoot(node.array as Target, readsValue)
    if (node.index) expr(node.index)
    else if (readsValue) report('M07', 'Use [] somente para acrescentar um elemento ao array.', node.span)
    return root
  }

  // Junta somente as inicializações que estão presentes nos dois caminhos.
  function branch(first: () => void, second: () => void) {
    const before = new Set(initialized)
    first()
    const left = initialized
    initialized = before
    second()
    initialized = new Set([...initialized].filter(name => left.has(name)))
  }

  function expr(node: Expression): KnownType {
    switch (node.kind) {
      case 'Literal':
        return node.numericType ?? (node.value === null ? 'Null' : typeof node.value === 'string' ? 'String' : 'Booleano')
      case 'Variable': read(node); return 'Dinâmico'
      case 'ArrayExpression': node.items.forEach(expr); return 'Array'
      case 'IndexExpression':
        expr(node.array)
        if (node.index) expr(node.index)
        else report('M07', 'Use [] somente para acrescentar um elemento ao array.', node.span)
        return 'Dinâmico'
      case 'Assignment': {
        const root = assignmentRoot(node.target, node.operator !== '=')
        const type = expr(node.value)
        define(root, node.target.kind === 'IndexExpression' ? 'Array' : node.operator === '=' ? type : 'Dinâmico')
        return node.operator === '=' ? type : 'Dinâmico'
      }
      case 'UpdateExpression': {
        const root = assignmentRoot(node.target, true)
        define(root, node.target.kind === 'IndexExpression' ? 'Array' : 'Dinâmico')
        return 'Dinâmico'
      }
      case 'UnaryExpression': {
        const type = expr(node.operand)
        if (type === 'Array' && node.operator !== '!') report('M06', 'Esta operação numérica não aceita um array.', node.span)
        return node.operator === '!' ? 'Booleano' : 'Dinâmico'
      }
      case 'BinaryExpression': {
        const left = expr(node.left)
        let right: KnownType = 'Dinâmico'
        if (['&&', '||', 'and', 'or'].includes(node.operator)) branch(() => { right = expr(node.right) }, () => {})
        else right = expr(node.right)
        if (['-', '*', '/', '%', '**'].includes(node.operator) && [left, right].includes('Array')) {
          report('M06', 'Esta operação numérica não aceita um array.', node.span)
        }
        if (node.operator === '+' && ((left === 'Array' && !['Array', 'Dinâmico'].includes(right)) ||
          (right === 'Array' && !['Array', 'Dinâmico'].includes(left)))) {
          report('M06', 'Some dois arrays ou dois valores numéricos.', node.span)
        }
        if (['==', '!=', '<>', '===', '!==', '<', '<=', '>', '>=', '&&', '||', 'and', 'or', 'xor'].includes(node.operator)) return 'Booleano'
        return node.operator === '.' ? 'String' : 'Dinâmico'
      }
      case 'PrintExpression': expr(node.value); return 'Inteiro'
      case 'FunctionCall': {
        node.args.forEach(expr)
        const name = node.name.toLowerCase()
        const arity = nativeArity.get(name) ?? (functions.has(name) ? [functions.get(name)!] : undefined)
        if (!arity) report('M02', `A função “${node.name}” não foi declarada nem faz parte das funções nativas disponíveis.`, node.span)
        else if (!arity.includes(node.args.length)) {
          report('M03', `“${node.name}” aceita ${arity.join(' ou ')} argumento(s). Foram fornecidos ${node.args.length}.`, node.span)
        }
        return 'Dinâmico'
      }
    }
  }

  function statement(node: Statement, loops: number, topLevel = false): void {
    switch (node.kind) {
      case 'Block': node.body.forEach(child => statement(child, loops)); break
      case 'EchoStatement': node.values.forEach(expr); break
      case 'ExpressionStatement': expr(node.expression); break
      case 'ReturnStatement': if (node.value) expr(node.value); break
      case 'IfStatement':
        expr(node.test)
        branch(() => statement(node.then, loops), () => { if (node.otherwise) statement(node.otherwise, loops) })
        break
      case 'WhileStatement':
        expr(node.test)
        branch(() => statement(node.body, loops + 1), () => {})
        break
      case 'ForStatement':
        node.init.forEach(expr); node.test.forEach(expr)
        branch(() => { statement(node.body, loops + 1); node.step.forEach(expr) }, () => {})
        break
      case 'ForeachStatement':
        expr(node.array)
        branch(() => {
          if (node.key) define(node.key, 'Inteiro')
          define(node.item, 'Dinâmico')
          statement(node.body, loops + 1)
        }, () => {})
        break
      case 'BreakStatement': case 'ContinueStatement':
        if (!loops) report('M05', `Use ${node.kind === 'BreakStatement' ? 'break' : 'continue'} dentro de um laço.`, node.span)
        break
      case 'FunctionDeclaration': {
        if (!topLevel) {
          report('M08', 'Declarações condicionais ou aninhadas de funções estão fora do subconjunto.', node.span, 'erro', 'Declare a função no escopo global.', true)
          break
        }
        const globalLocals = locals, globalInitialized = initialized
        scope = node.name; locals = new Map(); initialized = new Set()
        for (const parameter of node.params) {
          if (initialized.has(parameter.name)) report('M04', `Parâmetro duplicado: ${parameter.name}.`, parameter.span)
          define(parameter, 'Dinâmico', 'Parâmetro')
        }
        statement(node.body, 0)
        scope = 'Global'; locals = globalLocals; initialized = globalInitialized
        break
      }
    }
  }

  for (const node of ast.body) {
    if (node.kind !== 'FunctionDeclaration') continue
    const name = node.name.toLowerCase()
    if (functions.has(name) || nativeArity.has(name)) report('M04', `A função “${node.name}” já está definida.`, node.span)
    else {
      functions.set(name, node.params.length)
      symbols.push({ name: node.name, category: 'Função', type: 'Dinâmico', scope: 'Global', span: node.span })
    }
  }
  ast.body.forEach(node => statement(node, 0, true))
  return { symbols, diagnostics }
}
