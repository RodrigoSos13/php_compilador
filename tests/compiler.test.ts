import { describe, expect, it } from 'vitest'
import { compile, sourceLimit, tokenLimit } from '../src/compiler/compiler'
import { execute, runtimeLimits } from '../src/compiler/runtime'
import { examples, reportExample } from '../src/examples'

const source = (code: string) => '<?php\n' + code
function run(code: string) {
  const result = compile(source(code), true)
  expect(result.diagnostics.filter(item => item.severity === 'erro')).toEqual([])
  return result.runtime!.output
}

describe('Sintaxe', () => {
  it('constrói AST com precedência e posições de origem', () => {
    const result = compile(source('$x = 1 + 2 * 3;'))
    expect(result.ast).toMatchObject({
      kind: 'Program', body: [{ kind: 'ExpressionStatement', expression: {
        kind: 'Assignment', target: { kind: 'Variable', name: '$x' },
        value: { kind: 'BinaryExpression', operator: '+', right: { kind: 'BinaryExpression', operator: '*' } },
        span: { line: 2, column: 1 },
      } }],
    })
  })
  it.each([
    'echo 1\necho 2;', 'echo (2;', 'if (true) { echo 1;', 'echo 1 + ;',
    'echo * 1;', 'function f($x { return $x; }', 'if true { echo 1; }', 'elseif (true) echo 1;', 'echo 1 < abs(2) < 3;',
  ])('diagnostica sintaxe inválida em %s', code => {
    expect(compile(source(code), true).diagnostics[0]).toMatchObject({ stage: 'Sintático', severity: 'erro' })
  })
  it('recupera no início da próxima instrução', () => {
    const result = compile(source('echo 1\necho 2 + ;\necho 3;'))
    expect(result.diagnostics).toHaveLength(2)
    expect(result.ast?.body).toHaveLength(1)
    expect(result.bytecode).toBeNull()
  })
  it('classifica recursos fora do subconjunto', () => {
    for (const code of ['class Exemplo {}', 'echo 1 & 2;', 'echo 1.;', 'echo "Olá $nome";', 'echo [1 => 2];', 'function f($a = 2) {}']) {
      expect(compile(source(code), true).diagnostics[0].stage).toBe('Não suportado')
    }
  })
})

describe('Semântica', () => {
  it('identifica inicialização condicional sem exigir tipos fixos', () => {
    const result = compile(source('if (true) {$a = 2;} else {$a = "oi";} echo $a; if (false) {$b = 1;} echo $b;'))
    expect(result.diagnostics.map(item => [item.code, item.severity, item.lexeme])).toEqual([['M01', 'aviso', '$b']])
    expect(result.symbols[0]).toMatchObject({ name: '$a', type: 'Dinâmico', scope: 'Global' })
    expect(result.runtime).toBeNull()
    expect(result.bytecode).toBeTruthy()
  })
  it('verifica escopos, chamadas, duplicatas e controle de laço', () => {
    const result = compile(source('function F($x) { break; echo $global; } function f() {} echo ausente(), strlen(), [] * 2;'), true)
    expect(result.diagnostics.map(item => item.code)).toEqual(['M04', 'M05', 'M01', 'M02', 'M03', 'M06'])
    expect(result.symbols).toContainEqual(expect.objectContaining({ name: '$x', category: 'Parâmetro', scope: 'F' }))
    expect(result.runtime).toBeNull()
  })
  it('impede leitura com colchetes vazios', () => {
    expect(compile(source('$a = []; echo $a[];')).diagnostics[0].code).toBe('M07')
  })
})

describe('Execução de ponta a ponta', () => {
  it('reproduz o programa do relatório e executa o bytecode exibido', () => {
    const result = compile(reportExample, true)
    expect(result.diagnostics).toEqual([])
    const expected = 'Aluno: Carlos\nNotas: 8.5 7 9 6.5 \nMédia: 7.75\nSituação: Aprovado\n'
    expect(result.runtime).toMatchObject({ output: expected, exitCode: 0 })
    expect(result.stages).toHaveLength(4)
    expect(result.bytecode?.[0].instructions).toContainEqual(expect.objectContaining({ op: 'CALL', name: 'calcularmedia' }))
    expect(execute(result.bytecode!, reportExample).output).toBe(expected)
  })
  it('executa exemplos válidos e diagnostica exemplos inválidos', () => {
    for (const group of examples) {
      for (const example of group.items) {
        const result = compile(example.code, true)
        if (group.group === 'Diagnósticos') {
          expect(result.diagnostics[0].stage).toBe(example.name === 'Erro léxico' ? 'Léxico' : example.name === 'Erro sintático' ? 'Sintático' : 'Semântico')
        } else expect(result.runtime?.exitCode, example.name).toBe(0)
      }
    }
  })
  it('executa operadores, associatividade, coerção e curto-circuito', () => {
    expect(run('$x = $y = 4; echo 1 + 2 * 3, ",", 2 ** 3 ** 2, ",", -2 ** 2, ",", $x++ + ++$y, ",", 7 % 4;'))
      .toBe('7,512,-4,9,3')
    expect(run('echo 1 == "1", 1 === 1.0, "0" || false, true || (1 / 0), false && (1 / 0);')).toBe('11')
    expect(run('$x = true and false; echo $x, (print "x"), "," . 2 + 3;')).toBe('1x1,5')
  })
  it('executa condicionais, for e while com saltos e continue', () => {
    expect(run('for ($i = 0; $i < 6; $i++) { if ($i == 1) continue; elseif ($i == 4) break; else echo $i; } while ($i > 2) { echo --$i; }'))
      .toBe('02332')
  })
  it('usa escopo local, funções recursivas e nativas', () => {
    expect(run('echo teste(4), "|", strlen("á"), "|", abs(-3), "|", round(-2.5), "|", number_format(1234.5, 2, ",", "."); function Teste($i) { if ($i < 2) return 1; return $i * teste($i - 1); }'))
      .toBe('24|2|3|-3|1.234,50')
  })
  it('mantém valor de arrays, índices, ordem de inserção e append', () => {
    expect(run('$a = [[1]]; $b = $a; $a[0][] = 2; $a[3] = [5]; $a[] = [6]; $a[0][0] += 3; echo $b[0][0], ":"; foreach ($a as $i => $v) { echo $i, "=", count($v), ","; } echo $a[0][0];'))
      .toBe('1:0=2,3=1,4=1,4')
  })
  it('arredonda com precisão negativa e mantém índices automáticos após uma chave negativa', () => {
    expect(run('$a = []; $a[-2] = "x"; $a[] = "y"; echo $a[-1], number_format(1234, -2);'))
      .toBe('y1,200')
  })
  it('distingue operações inválidas e recursos fora do subconjunto detectados em execução', () => {
    expect(compile(source('$x = "texto"; echo $x[0];'), true).diagnostics[0])
      .toMatchObject({ code: 'R08', stage: 'Não suportado' })
    expect(compile(source('echo strlen([]);'), true).diagnostics[0])
      .toMatchObject({ code: 'R03', stage: 'Execução' })
  })
  it('preserva HTML como texto e o fechamento implícito da instrução', () => {
    expect(compile('<p><?php echo "texto" ?>\r\n</p>', true).runtime?.output).toBe('<p>texto</p>')
  })
  it('reporta divisão por zero com saída parcial e origem', () => {
    const result = compile(source('echo "antes";\necho 1 / 0;'), true)
    expect(result.runtime).toMatchObject({ exitCode: 1, output: 'antes' })
    expect(result.diagnostics[0]).toMatchObject({ code: 'R01', stage: 'Execução', span: { line: 3, column: 6 } })
  })
})

describe('Limites', () => {
  it('interrompe laços infinitos pelo orçamento e pelo relógio', () => {
    const code = source('for (;;) {}')
    const bytecode = compile(code).bytecode!
    expect(execute(bytecode, code, { ...runtimeLimits, instructions: 25 })).toMatchObject({
      exitCode: 1, steps: 26, diagnostics: [expect.objectContaining({ code: 'R02', message: expect.stringContaining('instruções') })],
    })
    expect(execute(bytecode, code, { ...runtimeLimits, milliseconds: -1 }).diagnostics[0].message).toContain('Tempo máximo')
  })
  it.each([
    ['echo "12345";', { output: 4 }, 'truncada', '1234'],
    ['echo "abc" . "de";', { string: 4 }, 'string', ''],
    ['$x = [1, 2, 3]; $x[] = 4;', { array: 3 }, 'array', ''],
    ['function f() { return f(); } f();', { calls: 3 }, 'chamadas', ''],
  ])('limita recursos em %s', (snippet, overrides, message, output) => {
    const code = source(snippet)
    const bytecode = compile(code).bytecode!
    expect(execute(bytecode, code, { ...runtimeLimits, ...overrides })).toMatchObject({
      diagnostics: [expect.objectContaining({ code: 'R02', message: expect.stringContaining(message) })], output, exitCode: 1,
    })
  })
  it('limita a profundidade total da AST de expressões encadeadas e agrupadas', () => {
    let expr = '1'
    for (let i = 0; i < 3; i++) expr = '(' + expr + ' + 1'.repeat(110) + ')'
    expect(compile(source('echo ' + expr + ';'))).toMatchObject({
      ast: null, diagnostics: [expect.objectContaining({ code: 'C02' })],
    })
  })
  it('valida tamanho da entrada e da lista de tokens', () => {
    expect(compile('x'.repeat(sourceLimit + 1)).diagnostics[0].code).toBe('C01')
    expect(compile(source(';'.repeat(tokenLimit))).diagnostics[0].code).toBe('C02')
  })
})
