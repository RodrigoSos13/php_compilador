# Tradutor e máquina virtual

PHP surgiu em 1994 com Rasmus Lerdorf e se consolidou como uma linguagem de script de propósito geral usada no servidor. A implementação acadêmica usa um subconjunto do PHP 8, com recursos imperativos e funções. [História do PHP](https://www.php.net/manual/en/history.php.php)

```mermaid
flowchart LR
  UI[Editor e painéis] -->|fonte e modo| Worker[Web Worker]
  Worker --> Lex[Lexer]
  Lex --> Parser[Parser]
  Parser --> Sem[Semântica]
  Sem --> IR[Geração de bytecode]
  IR -->|Executar| VM[Máquina virtual]
  Worker -->|artefatos e diagnósticos| UI
```

O módulo `compiler.ts` coordena os módulos em sequência. Uma falha léxica preserva os tokens reconhecidos. Uma falha sintática preserva a AST parcial. Uma falha semântica preserva símbolos e diagnósticos, mas bloqueia a geração de instruções. A opção Analisar chega à geração de bytecode se a análise permitir, sem chamar a VM. O leitor apresenta as categorias do relatório e emite offsets e posições de origem usados em todo o pipeline.

## Semântica

Uma primeira passagem registra as assinaturas das funções globais, permitindo chamadas que aparecem antes da declaração e chamadas recursivas. A segunda percorre instruções e expressões. Cada corpo de função recebe uma tabela de variáveis e parâmetros separada. Identificadores de função são comparados em minúsculas e variáveis mantêm a grafia original. A tabela mostra o tipo inferido de atribuições conhecidas. Atribuições heterogêneas ou de valor desconhecido resultam em tipo Dinâmico.

A análise de atribuição definida intersecta os conjuntos de variáveis inicializadas nas duas alternativas de `if` e considera que um laço pode executar zero vezes. O mesmo princípio vale para o lado direito de operadores de curto-circuito. O analisador usa aproximação conservadora, sem propagação de constantes ou cálculo de alcançabilidade completa. Tipos de expressões diretamente conhecidas permitem checar incompatibilidades evidentes, como multiplicar um literal de array.

| Código | Interpretação |
| --- | --- |
| M01 | Aviso de leitura de variável possivelmente não inicializada |
| M02/M03 | Função indisponível ou número de argumentos incompatível |
| M04 | Declaração duplicada ou parâmetro repetido |
| M05 | `break` ou `continue` fora de um laço |
| M06/M07 | Operação estática incompatível ou leitura com colchetes vazios |
| M08 | Função aninhada ou condicional fora do subconjunto |

## Síntese

Cada seção tem uma lista de instruções e endereços locais. A função de emissão vincula a faixa de origem a cada instrução. O gerador visita expressões em ordem de avaliação e usa uma pilha de operandos. Chamadas emitem os argumentos antes de `CALL`. A carga e escrita por `MAKE_REF`, `LOAD_REF` e `STORE_REF` preservam o índice calculado uma única vez em atribuições compostas.

Por exemplo, `echo 2 + 3 * 4;` produz:

```text
0000 PUSH_CONST 2
0001 PUSH_CONST 3
0002 PUSH_CONST 4
0003 MUL
0004 ADD
0005 PRINT
0006 HALT
```

A instrução `MUL` retira 3 e 4 da pilha e coloca 12. `ADD` soma 2 e 12, entregando 14 a `PRINT`. Em estruturas de controle, o gerador emite saltos com alvo provisório e preenche os endereços quando visita o destino. `continue` salta para a atualização do `for` ou o próximo teste/elemento nos demais laços. `break` salta para o fim do corpo, e o `foreach` também libera seu iterador.

## Execução

A VM mantém um contador de instrução, pilha de operandos, variáveis e iteradores por quadro de chamada. `CALL` despacha apenas funções compiladas e as cinco nativas conhecidas. `RETURN` devolve o valor ao quadro chamador ou finaliza o programa. Arrays são mapas ordenados de chaves inteiras. Uma escrita copia apenas os mapas do caminho alterado, preservando o valor em atribuições, chamadas e iterações já iniciadas. Strings usam a representação JavaScript. `strlen` mede os bytes UTF-8.

| Limite | Valor |
| --- | --- |
| Entrada | 100.000 unidades UTF-16 |
| Tokens | 12.000 incluindo EOF |
| Aninhamento do parser e cadeia de operações | 128 |
| Profundidade total da AST | 256 |
| Tempo na VM | 1 segundo |
| Resposta total do Worker | 5 segundos |
| Instruções | 250.000 |
| Orçamento interno de trabalho (instruções e operações de custo variável) | 1.000.000 |
| Saída do programa | 32.768 unidades UTF-16 |
| Chamadas ativas de funções | 64 |
| Elementos por array e unidades UTF-16 por string | 4.096 e 65.536 |

O botão Interromper termina o Worker. O próximo comando cria um Worker novo. A saída é recebida ao término da VM, inclusive a saída parcial em erros de execução tratados. Ao encerrar o Worker manualmente, a execução em andamento é descartada. Os códigos da aplicação são 0 para sucesso, 1 para falha e 130 para interrupção manual.

## Tratamento de erros

Os diagnósticos carregam código, etapa, severidade, mensagem e, quando disponíveis, faixa de origem, lexema e sugestão. O scanner descarta trechos inválidos. O parser procura ponto e vírgula, fechamento ou início de instrução. A semântica registra problemas independentes ao visitar a AST. A VM encerra em divisão por zero (R01), limites (R02) ou operação inválida (R03) e preserva a saída acumulada. Leituras sem valor e iterações incompatíveis podem produzir avisos R04 a R07. R08 identifica recursos fora do subconjunto quando a distinção depende do tipo em execução. Problemas globais, como falha do Worker, aparecem sem linha ou coluna.

## Diferenças em relação ao PHP oficial

- As instruções são de uma VM de pilha própria. O PHP oficial usa opcodes da Zend Engine.
- Tipos são dinâmicos, mas a representação numérica usa `Number`, com marca para distinguir real de inteiro em comparações estritas. Inteiros grandes, arredondamento, conversões e comparações heterogêneas podem divergir da representação nativa do PHP.
- Arrays aceitam apenas índices inteiros, e o próximo índice automático começa em zero. A sintaxe de índices é `[]`, com atribuição por posição ou append. Chaves explícitas e associative arrays de texto ficam fora do subconjunto.
- Funções do usuário exigem sua aridade declarada. Parâmetros tipados, por referência, opcionais, variádicos e chamadas indiretas ficam fora do subconjunto. `round()` oferece um ou dois argumentos e usa arredondamento de empate para longe de zero. O argumento de precisão está limitado ao intervalo de −20 a 20. Em `number_format()`, a precisão negativa arredonda à esquerda do ponto decimal.
- Sintaxes alternativas de controle, objetos, classes, namespaces, exceções, interpolação de strings e funções fora da lista implementada ficam fora do escopo. Construções reconhecíveis recebem diagnóstico específico. Uma chamada sem definição conhecida recebe M02.
- A importação normaliza quebras de linha para LF e remove o BOM UTF-8 para manter as posições do editor consistentes. O terminal recebe texto. O programa executado dispõe apenas da pilha, seus dados e as operações da VM.

## Validação

`tests/lexer.test.ts` cobre categorias, maior casamento, escapes, comentários, posições e códigos E01 a E06. `tests/compiler.test.ts` cobre precedência, AST, recuperação, semântica, saída do exemplo acadêmico, exemplos válidos e inválidos, funções, arrays, HTML literal, divisão por zero e limites da VM. Cada teste de integração parte da fonte real. O exemplo acadêmico também tem seu bytecode executado diretamente para conferir que as instruções visualizadas são as mesmas consumidas pela VM.
