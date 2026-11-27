import type { Span } from '../diagnostics'

interface Node { span: Span }
export type LiteralValue = number | string | boolean | null
export type Expression = Node & (
  | { kind: 'Literal'; value: LiteralValue; numericType?: 'Inteiro' | 'Real' }
  | { kind: 'Variable'; name: string }
  | { kind: 'ArrayExpression'; items: Expression[] }
  | { kind: 'IndexExpression'; array: Expression; index: Expression | null }
  | { kind: 'Assignment'; target: Target; operator: string; value: Expression }
  | { kind: 'UpdateExpression'; target: Target; operator: string; prefix: boolean }
  | { kind: 'UnaryExpression'; operator: string; operand: Expression }
  | { kind: 'BinaryExpression'; operator: string; left: Expression; right: Expression }
  | { kind: 'FunctionCall'; name: string; args: Expression[] }
  | { kind: 'PrintExpression'; value: Expression }
)
export type Target = Extract<Expression, { kind: 'Variable' | 'IndexExpression' }>
export type Block = Node & { kind: 'Block'; body: Statement[] }
export type Variable = Extract<Expression, { kind: 'Variable' }>
export type Statement = Node & (
  | Block
  | { kind: 'EmptyStatement' }
  | { kind: 'InlineHtml'; text: string }
  | { kind: 'ExpressionStatement'; expression: Expression }
  | { kind: 'EchoStatement'; values: Expression[] }
  | { kind: 'IfStatement'; test: Expression; then: Statement; otherwise: Statement | null }
  | { kind: 'WhileStatement'; test: Expression; body: Statement }
  | { kind: 'ForStatement'; init: Expression[]; test: Expression[]; step: Expression[]; body: Statement }
  | { kind: 'ForeachStatement'; array: Expression; key: Variable | null; item: Variable; body: Statement }
  | { kind: 'FunctionDeclaration'; name: string; params: Variable[]; body: Block }
  | { kind: 'ReturnStatement'; value: Expression | null }
  | { kind: 'BreakStatement' }
  | { kind: 'ContinueStatement' }
)
export type Program = Node & { kind: 'Program'; body: Statement[] }
