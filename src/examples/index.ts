export const reportExample = String.raw`<?php

$nome = "Carlos";
$notas = [8.5, 7.0, 9.0, 6.5];

function calcularMedia($notas) {
    $soma = 0;

    foreach ($notas as $nota) {
        $soma += $nota;
    }

    return $soma / count($notas);
}

$media = calcularMedia($notas);

if ($media >= 7) {
    $situacao = "Aprovado";
} elseif ($media >= 5) {
    $situacao = "Recuperação";
} else {
    $situacao = "Reprovado";
}

echo "Aluno: " . $nome . "\n";
echo "Notas: ";

foreach ($notas as $nota) {
    echo $nota . " ";
}

echo "\n";
echo "Média: "
    . number_format($media, 2) . "\n";
echo "Situação: " . $situacao .
    "\n";

?>
`

export const examples = [
  {
    group: 'Fundamentos', items: [
      ['Olá, mundo', String.raw`echo "Olá, mundo!\n";`],
      ['Variáveis e tipos', String.raw`$inteiro = 42;
$real = 3.14;
$texto = "PHP Studio";
$ativo = true;
$vazio = null;
echo $texto, " — ", $inteiro, ", ", $real, "\n";`],
      ['Operadores aritméticos', String.raw`$total = 2 + 3 * 4;
$total += 2;
$total++;
echo "Total: ", $total, "\n";`],
    ],
  },
  {
    group: 'Estruturas de controle', items: [
      ['Condicionais', String.raw`$nota = 6.5;
if ($nota >= 7) {
    echo "Aprovado\n";
} elseif ($nota >= 5) {
    echo "Recuperação\n";
} else {
    echo "Reprovado\n";
}`],
      ['Laços de repetição', String.raw`for ($i = 0; $i < 5; $i++) {
    if ($i === 2) { continue; }
    echo $i, "\n";
}
while ($i > 0) {
    $i--;
    if ($i === 2) { break; }
    echo $i, "\n";
}`],
      ['Arrays', String.raw`$frutas = ["Açaí", "Cupuaçu"];
$frutas[] = "Taperebá";
foreach ($frutas as $indice => $fruta) {
    echo $indice, ": ", $fruta, "\n";
}
echo "Total: ", count($frutas), "\n";`],
      ['Funções', String.raw`function quadrado($numero) {
    return $numero * $numero;
}
echo quadrado(6), "\n";`],
      ['Média de um aluno', reportExample],
    ],
  },
  {
    group: 'Diagnósticos', items: [
      ['Erro léxico', '$1nome = "Carlos";\necho "Depois do erro";'],
      ['Erro sintático', '$nome = "Carlos"\necho $nome;'],
      ['Erro semântico', 'echo funcaoDesconhecida(42);\nbreak;'],
    ],
  },
].map(({ group, items }) => ({
  group, items: items.map(([name, code]) => ({ name, code: code.startsWith('<?php') ? code : '<?php\n\n' + code + '\n' })),
}))
