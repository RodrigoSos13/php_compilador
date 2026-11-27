# Gramática e análise sintática

A gramática opera sobre tokens. Literais entre aspas representam o tipo específico do token, e nomes em maiúsculas como `VARIAVEL` representam categorias léxicas. A convenção `ε` indica cadeia vazia.

## Primeira versão

A formulação inicial comprime instruções e expressões em poucas produções. Ela descreve a forma geral e ainda inclui recursão à esquerda, prefixos comuns e a ambiguidade de precedência.

```text
P → P Comando | ε
Comando → '{' P '}' | Expr Fim | 'echo' Expr Fim
        | 'if' '(' Expr ')' Comando
        | 'if' '(' Expr ')' Comando 'else' Comando
        | 'if' '(' Expr ')' Comando 'elseif' '(' Expr ')' Comando
        | 'while' '(' Expr ')' Comando | For | Foreach
        | Funcao | 'return' Expr Fim | 'return' Fim
        | 'break' Fim | 'continue' Fim | Fim | T_INLINE_HTML
Expr → Expr op Expr | alvo opAtrib Expr | prefixo Expr
     | Expr '++' | Expr '--' | Expr '[' Expr ']'
     | '(' Expr ')' | VARIAVEL | literal
     | IDENTIFICADOR '(' Argumentos ')' | '[' Argumentos ']'
     | 'print' Expr
Argumentos → Argumentos ',' Expr | Expr | ε
Fim → ';' | '?>'
```

Para adequar a gramática à descida recursiva, as listas recursivas à esquerda viram repetições com teste do delimitador. Instruções condicionais compartilham um prefixo seguido de uma cauda opcional. O parser vincula `else` ao `if` aberto mais próximo. Expressões são separadas por níveis de precedência e o parser aplica a associatividade de cada nível. A atribuição recebe uma checagem de alvo depois de reconhecer a expressão da esquerda. O parser aceita as tags como fronteiras entre instruções. A tag final também satisfaz o fim de instrução sem precisar ser consumida no mesmo passo.

## Segunda versão

A EBNF usa `{ … }` para repetição e `[ … ]` para opção. Chaves e colchetes entre aspas são terminais. As tags no interior de sequências delimitam segmentos reconhecidos no modo apropriado pelo lexer.

```text
Programa     ::= Sequencia EOF
Sequencia    ::= { TAG_ABERTURA | TAG_FECHAMENTO | Instrucao }
Instrucao    ::= Bloco | Condicional | While | For | Foreach | Funcao
               | 'return' [ Expressao ] Fim | 'break' Fim | 'continue' Fim
               | 'echo' Expressao { ',' Expressao } Fim
               | Expressao Fim | ';' | T_INLINE_HTML
Bloco        ::= '{' Sequencia '}'
Condicional  ::= 'if' Condicao Instrucao CaudaIf
CaudaIf      ::= 'elseif' Condicao Instrucao CaudaIf | 'else' Instrucao | ε
Condicao     ::= '(' Expressao ')'
While        ::= 'while' Condicao Instrucao
For          ::= 'for' '(' ListaOpt ';' ListaOpt ';' ListaOpt ')' Instrucao
Foreach      ::= 'foreach' '(' Expressao 'as' VARIAVEL [ '=>' VARIAVEL ] ')' Instrucao
Funcao       ::= 'function' IDENTIFICADOR '(' [ Parametros ] ')' Bloco
Parametros   ::= VARIAVEL { ',' VARIAVEL } [ ',' ]
ListaOpt     ::= [ Expressao { ',' Expressao } ]
Args         ::= [ Expressao { ',' Expressao } [ ',' ] ]
Fim          ::= ';' | antecipação de TAG_FECHAMENTO
Expressao    ::= OuPalavra
OuPalavra    ::= Xor { 'or' Xor }
Xor          ::= EPalavra { 'xor' EPalavra }
EPalavra     ::= Atribuicao { 'and' Atribuicao }
Atribuicao   ::= Ou [ opAtrib Atribuicao ]
Ou           ::= E { '||' E }
E            ::= Igualdade { '&&' Igualdade }
Igualdade    ::= Relacao [ ( '==' | '!=' | '<>' | '===' | '!==' ) Relacao ]
Relacao      ::= Concatenacao [ ( '<' | '<=' | '>' | '>=' ) Concatenacao ]
Concatenacao ::= Soma { '.' Soma }
Soma         ::= Produto { ( '+' | '-' ) Produto }
Produto      ::= Unario { ( '*' | '/' | '%' ) Unario }
Unario       ::= ( '!' | '+' | '-' ) Unario | Potencia
Potencia     ::= Posfixo [ '**' Unario ]
Posfixo      ::= ( Primario | ( '++' | '--' ) Indexavel )
                 { '[' [ Expressao ] ']' } [ '++' | '--' ]
Indexavel    ::= Primario { '[' [ Expressao ] ']' }
Primario     ::= '(' Expressao ')' | VARIAVEL | Literal
               | IDENTIFICADOR '(' Args ')' | '[' Args ']'
               | 'print' Atribuicao
Literal      ::= INTEIRO | REAL | STRING | 'true' | 'false' | 'null'
opAtrib      ::= '=' | '+=' | '-=' | '*=' | '/=' | '%=' | '**=' | '.='
```

A descrição de `Fim` por antecipação equivale a usar um terminal sintético de comprimento zero antes de `TAG_FECHAMENTO` em um estado que espera terminador. Esse marcador é contextual e o lexer conserva a tag real para a visualização. Alvos de atribuição e atualização precisam ser variáveis ou cadeias de índices enraizadas em uma variável. Colchetes vazios são admitidos na gramática e a semântica impede sua leitura. Declarações de funções são reconhecidas sintaticamente em qualquer bloco e restringidas ao escopo global pela análise semântica.

A tabela de precedência do parser começa em `or` e termina em `**`. Atribuições e potência associam à direita, e os demais operadores binários suportados associam à esquerda, com comparações do mesmo nível exigindo agrupamento quando encadeadas. `print` inicia uma expressão com operando até a precedência de atribuição. A avaliação de incrementos com múltiplas mutações do mesmo alvo segue a ordem da VM. [Precedência de operadores do PHP](https://www.php.net/manual/en/language.operators.precedence.php)

## Relação com o parser

| Produções | Funções |
| --- | --- |
| Programa e sequências | `parse`, `sequence` |
| Instrução, bloco e terminador | `statement`, `block`, `endStatement` |
| Condicional e condição | `conditional`, `condition` |
| Expressão e níveis de precedência | `expression(min)` |
| Primário, unário e agrupamento | `prefix` |
| Listas e argumentos | `list` e a lista de parâmetros em `statement` |
| Restrições de alvo | `target` |

```text
analisar(tokens)
    corpo ← sequencia(EOF)
    devolver Program(corpo), diagnósticos

sequencia(fim)
    enquanto o próximo token não for fim nem EOF
        consumir transições de modo quando presentes
        tentar reconhecer uma instrução pelo token inicial
        em falha, avançar até um terminador, fronteira ou começo de instrução
    devolver instruções recuperadas

expressao(minimo)
    esquerda ← reconhecer prefixo ou primário
    enquanto houver índice, atualização ou operador compatível com minimo
        para um índice/atualização, estender a expressão atual
        para binário, consumir operador e reconhecer direita
        se associativo à direita, usar a mesma precedência como mínimo
        caso contrário, usar precedência + 1
        unir esquerda e direita em um nó
    devolver esquerda
```

## Autômato com pilha

O AP teórico deriva a linguagem sintática a partir da GLC. Converta opções e repetições para auxiliares com produção vazia. O autômato tem estados `q₀`, `q` e `qf`, alfabeto de entrada de tokens e alfabeto de pilha formado pelos símbolos da gramática e `Z`. O topo está à esquerda nas substituições:

- De `q₀`, por ε, empilhe `Programa Z` e vá a `q`.
- Para cada produção `A → α`, inclua `δ(q, ε, A) ⊇ {(q, α)}`. Por exemplo, `Bloco` é substituído por `'{' Sequencia '}'`.
- Para cada terminal `a`, inclua `δ(q, a, a) = {(q, ε)}`. Uma transição de antecipação aceita o marcador sintético de terminador antes da tag.
- Com o EOF consumido e `Z` no topo, use `δ(q, ε, Z) = {(qf, ε)}`.

O AP representa o reconhecimento por expansão da gramática. No código, a pilha de chamadas armazena produções em andamento. O token antecipado, a tabela de precedência e a regra para `else` escolhem as expansões. O mecanismo de recuperação constrói uma árvore parcial e preserva diagnósticos mesmo quando a entrada não pertence à linguagem.

## Derivação do exemplo de média

A estrutura abaixo desenvolve a sequência do `main.php` acadêmico. As setas usam `⇒*` para a expansão intermediária dos níveis de precedência que não contêm operadores no trecho. Os lexemas concretos aparecem nas folhas. Cada linha da tabela desenvolve uma produção de `Instrucao` da sequência de origem, na ordem em que aparece.

```text
Programa
├── Sequencia
│   ├── TAG_ABERTURA (<?php)
│   ├── Instrucao ($nome)
│   ├── Instrucao ($notas)
│   ├── Funcao (calcularMedia)
│   ├── Instrucao ($media)
│   ├── Condicional (if / elseif / else)
│   ├── Instrucao (echo do aluno)
│   ├── Instrucao (echo do rótulo das notas)
│   ├── Foreach (valores das notas)
│   ├── Instrucao (echo da quebra)
│   ├── Instrucao (echo da média)
│   ├── Instrucao (echo da situação)
│   └── TAG_FECHAMENTO (?>)
└── EOF
```

| Trecho | Derivação |
| --- | --- |
| Nome | `Instrucao ⇒ Expressao Fim ⇒* Atribuicao ';' ⇒* VARIAVEL '=' STRING ';' ⇒ $nome = "Carlos";` |
| Notas | `Instrucao ⇒ Expressao Fim ⇒* Atribuicao Fim ⇒* VARIAVEL '=' '[' Args ']' ⇒* $notas = [ REAL ',' REAL ',' REAL ',' REAL ] Fim ⇒* $notas = [8.5, 7.0, 9.0, 6.5];`. |
| Função | `Instrucao ⇒ Funcao ⇒ 'function' IDENTIFICADOR '(' Parametros ')' Bloco`. O identificador é `calcularMedia` e o parâmetro é `$notas`. A sequência do bloco tem as três expansões abaixo. |
| Inicialização na função | `Instrucao ⇒ Expressao Fim ⇒* VARIAVEL '=' INTEIRO ';' ⇒ $soma = 0;` |
| Acumulação na função | `Instrucao ⇒ Foreach ⇒ 'foreach' '(' Expressao 'as' VARIAVEL ')' Bloco ⇒* foreach ($notas as $nota) { $soma += $nota; }`. A instrução interna deriva de `Atribuicao` usando `opAtrib ⇒ '+='`. |
| Retorno na função | `Instrucao ⇒ 'return' Expressao Fim ⇒* 'return' Produto ';' ⇒* return $soma / count($notas);`. O operando à direita deriva de `Primario ⇒ IDENTIFICADOR '(' Args ')'`. |
| Atribuição da média | `Instrucao ⇒ Expressao Fim ⇒* VARIAVEL '=' IDENTIFICADOR '(' Args ')' ';' ⇒* $media = calcularMedia($notas);` |
| Situação | `Instrucao ⇒ Condicional ⇒ 'if' Condicao Bloco CaudaIf`. A primeira `Relacao` deriva `$media >= 7` e o bloco deriva `{$situacao = "Aprovado";}`. `CaudaIf ⇒ 'elseif' Condicao Bloco CaudaIf ⇒* elseif ($media >= 5) {$situacao = "Recuperação";} CaudaIf`. A última cauda deriva `else {$situacao = "Reprovado";}`. |
| Rótulo e aluno | `Instrucao ⇒ 'echo' Expressao Fim ⇒* 'echo' Concatenacao ';' ⇒* echo "Aluno: " . $nome . "\n";` |
| Rótulo das notas | `Instrucao ⇒ 'echo' Expressao Fim ⇒* echo "Notas: ";` |
| Impressão das notas | `Instrucao ⇒ Foreach ⇒* foreach ($notas as $nota) { echo $nota . " "; }`. A expressão de `echo` desenvolve `Concatenacao` em uma variável, o ponto e uma string. |
| Quebra | `Instrucao ⇒ 'echo' Expressao Fim ⇒* echo "\n";` |
| Impressão da média | `Instrucao ⇒ 'echo' Expressao Fim ⇒* echo "Média: " . number_format($media, 2) . "\n";`. O segundo operando de `Concatenacao` contém `Primario ⇒ IDENTIFICADOR '(' Args ')'`, com `Args ⇒* VARIAVEL ',' INTEIRO`. |
| Impressão da situação | `Instrucao ⇒ 'echo' Expressao Fim ⇒* echo "Situação: " . $situacao . "\n";` |

A árvore de derivação registra produções e pontuação. Ao reduzir a atribuição do nome, a AST guarda `Assignment(Variable("$nome"), Literal("Carlos"))` em `ExpressionStatement`, com faixas na fonte. As tags, o ponto e vírgula e os níveis intermediários da gramática já cumpriram seu papel durante o reconhecimento e ficam representados no fluxo de tokens.
