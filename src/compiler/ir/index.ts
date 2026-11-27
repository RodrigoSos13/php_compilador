import type { Expression, Program, Statement, Target } from '../ast'
import type { Span } from '../diagnostics'

type SimpleOp = 'POP' | 'DUP' | 'LOAD_REF' | 'STORE_REF' | 'PRINT' | 'TO_BOOL' |
  'ADD' | 'SUB' | 'MUL' | 'DIV' | 'MOD' | 'POW' | 'CONCAT' | 'RETURN' | 'HALT'
type Operation =
  | { op: SimpleOp }
  | { op: 'PUSH_CONST'; value: number | string | boolean | null; real?: boolean }
  | { op: 'LOAD_VAR' | 'UNARY' | 'COMPARE' | 'ITER_BEGIN' | 'ITER_END'; arg: string }
  | { op: 'GET_INDEX'; append: boolean }
  | { op: 'MAKE_REF'; name: string; appendFlags: boolean[] }
  | { op: 'MAKE_ARRAY' | 'JUMP' | 'JUMP_IF_FALSE' | 'JUMP_IF_TRUE'; arg: number }
  | { op: 'UPDATE'; delta: number; prefix: boolean }
  | { op: 'CALL'; name: string; argc: number }
  | { op: 'ITER_NEXT'; id: string; item: string; key?: string; address: number }
export type Instruction = Operation & { span: Span }
export interface CodeSection { name: string; params: string[]; instructions: Instruction[] }
export type Bytecode = CodeSection[]
const arithmetic = new Map<string, SimpleOp>([
  ['+', 'ADD'], ['-', 'SUB'], ['*', 'MUL'], ['/', 'DIV'], ['%', 'MOD'], ['**', 'POW'], ['.', 'CONCAT'],
])

export function generate(ast: Program): Bytecode {
  function section(name: string, params: string[], body: Statement[], isMain: boolean): CodeSection {
    const instructions: Instruction[] = []
    const loops: { breaks: number[]; continues: number[] }[] = []
    const emit = (op: Operation, span: Span) => instructions.push({ ...op, span }) - 1
    const address = () => instructions.length
    const patch = (index: number, destination = address()) => {
      const instruction = instructions[index]
      if (instruction.op === 'ITER_NEXT') instruction.address = destination
      else if (instruction.op === 'JUMP' || instruction.op === 'JUMP_IF_FALSE' || instruction.op === 'JUMP_IF_TRUE') instruction.arg = destination
    }
    function binary(operator: string, span: Span) {
      const op = arithmetic.get(operator)
      emit(op ? { op } : { op: 'COMPARE', arg: operator }, span)
    }
    function reference(node: Target) {
      let root = node
      const keys: (Expression | null)[] = []
      while (root.kind === 'IndexExpression') {
        keys.unshift(root.index)
        root = root.array as Target
      }
      for (const key of keys) if (key) expr(key)
      emit({ op: 'MAKE_REF', name: root.name, appendFlags: keys.map(key => key === null) }, node.span)
    }
    function expr(node: Expression): void {
      const { span } = node
      switch (node.kind) {
        case 'Literal': emit({ op: 'PUSH_CONST', value: node.value, real: node.numericType === 'Real' }, span); break
        case 'Variable': emit({ op: 'LOAD_VAR', arg: node.name }, span); break
        case 'IndexExpression':
          expr(node.array)
          if (node.index) expr(node.index)
          emit({ op: 'GET_INDEX', append: !node.index }, span)
          break
        case 'ArrayExpression':
          node.items.forEach(expr)
          emit({ op: 'MAKE_ARRAY', arg: node.items.length }, span)
          break
        case 'Assignment':
          reference(node.target)
          if (node.operator !== '=') { emit({ op: 'DUP' }, span); emit({ op: 'LOAD_REF' }, span) }
          expr(node.value)
          if (node.operator !== '=') binary(node.operator.slice(0, -1), span)
          emit({ op: 'STORE_REF' }, span)
          break
        case 'UpdateExpression':
          reference(node.target)
          emit({ op: 'UPDATE', delta: node.operator === '++' ? 1 : -1, prefix: node.prefix }, span)
          break
        case 'UnaryExpression':
          expr(node.operand)
          emit({ op: 'UNARY', arg: node.operator }, span)
          break
        case 'BinaryExpression':
          expr(node.left)
          if (['&&', 'and', '||', 'or'].includes(node.operator)) {
            emit({ op: 'TO_BOOL' }, span); emit({ op: 'DUP' }, span)
            const skip = emit({ op: ['&&', 'and'].includes(node.operator) ? 'JUMP_IF_FALSE' : 'JUMP_IF_TRUE', arg: -1 }, span)
            emit({ op: 'POP' }, span); expr(node.right); emit({ op: 'TO_BOOL' }, span)
            patch(skip)
          } else {
            expr(node.right); binary(node.operator, span)
          }
          break
        case 'FunctionCall':
          node.args.forEach(expr)
          emit({ op: 'CALL', name: node.name.toLowerCase(), argc: node.args.length }, span)
          break
        case 'PrintExpression':
          expr(node.value); emit({ op: 'PRINT' }, span); emit({ op: 'PUSH_CONST', value: 1 }, span)
          break
      }
    }
    function loop(body: Statement, start: number, end: number, step: () => void, span: Span) {
      const jumps = { breaks: [], continues: [] } as { breaks: number[]; continues: number[] }
      loops.push(jumps)
      statement(body)
      jumps.continues.forEach(index => patch(index))
      step()
      emit({ op: 'JUMP', arg: start }, span)
      if (end >= 0) patch(end)
      jumps.breaks.forEach(index => patch(index))
      loops.pop()
    }
    function discard(node: Expression) {
      expr(node); emit({ op: 'POP' }, node.span)
    }
    function statement(node: Statement): void {
      const { span } = node
      switch (node.kind) {
        case 'Block': node.body.forEach(statement); break
        case 'ExpressionStatement': discard(node.expression); break
        case 'InlineHtml': emit({ op: 'PUSH_CONST', value: node.text }, span); emit({ op: 'PRINT' }, span); break
        case 'EchoStatement': node.values.forEach(value => { expr(value); emit({ op: 'PRINT' }, span) }); break
        case 'IfStatement': {
          expr(node.test)
          const alternative = emit({ op: 'JUMP_IF_FALSE', arg: -1 }, span)
          statement(node.then)
          if (node.otherwise) {
            const end = emit({ op: 'JUMP', arg: -1 }, span)
            patch(alternative); statement(node.otherwise); patch(end)
          } else patch(alternative)
          break
        }
        case 'WhileStatement': {
          const start = address()
          expr(node.test)
          const end = emit({ op: 'JUMP_IF_FALSE', arg: -1 }, span)
          loop(node.body, start, end, () => {}, span)
          break
        }
        case 'ForStatement': {
          node.init.forEach(discard)
          const start = address()
          node.test.slice(0, -1).forEach(discard)
          const test = node.test.at(-1)
          if (test) expr(test)
          const end = test ? emit({ op: 'JUMP_IF_FALSE', arg: -1 }, span) : -1
          loop(node.body, start, end, () => node.step.forEach(discard), span)
          break
        }
        case 'ForeachStatement': {
          const id = String(address())
          expr(node.array); emit({ op: 'ITER_BEGIN', arg: id }, span)
          const start = address()
          const end = emit({ op: 'ITER_NEXT', id, item: node.item.name, key: node.key?.name, address: -1 }, span)
          loop(node.body, start, end, () => {}, span)
          emit({ op: 'ITER_END', arg: id }, span)
          break
        }
        case 'BreakStatement': case 'ContinueStatement':
          loops.at(-1)![node.kind === 'BreakStatement' ? 'breaks' : 'continues'].push(emit({ op: 'JUMP', arg: -1 }, span))
          break
        case 'ReturnStatement':
          if (node.value) expr(node.value)
          else emit({ op: 'PUSH_CONST', value: null }, span)
          emit({ op: 'RETURN' }, span)
          break
      }
    }
    body.forEach(statement)
    if (isMain) emit({ op: 'HALT' }, ast.span)
    else {
      emit({ op: 'PUSH_CONST', value: null }, body.at(-1)?.span ?? ast.span)
      emit({ op: 'RETURN' }, body.at(-1)?.span ?? ast.span)
    }
    return { name, params, instructions }
  }

  const functions = ast.body.flatMap(node => node.kind === 'FunctionDeclaration'
    ? [section(node.name, node.params.map(param => param.name), node.body.body, false)] : [])
  return [section('<principal>', [], ast.body, true), ...functions]
}
