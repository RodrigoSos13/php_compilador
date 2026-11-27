# Análise léxica

A implementação segue as figuras 4 a 6 e a tabela de erros de *Atividades de Compiladores.pdf*, páginas 28 a 35. O roteiro *Roteiro_do_Relatrio (1) (1).docx* orienta a formalização, a simulação e a apresentação do módulo de erros.

`src/compiler/lexer/index.ts` usa um cursor sobre a entrada. O cursor inicia em 1:1 e fornece offsets UTF-16 com fim exclusivo para integração com o Monaco. CRLF conta como uma quebra. O controlador começa em HTML e alterna para PHP em `<?php` sem distinção de caixa, com espaço subsequente ou fim de entrada. Em `?>`, emite a tag e consome uma quebra imediatamente depois dela, se houver. Fora do modo PHP, o texto é agrupado em `T_INLINE_HTML`.

```mermaid
flowchart TD
  Start[Iniciar no modo HTML] --> EOF{Fim da fonte?}
  EOF -- Sim --> Done[Emitir EOF]
  EOF -- Não --> Mode{Modo atual}
  Mode -- HTML --> HTML[Agrupar texto ou consumir tag de abertura]
  Mode -- PHP --> PHP[Reconhecer tag final, ignoráveis ou lexema]
  PHP --> State{Lexema reconhecido?}
  State -- Sim --> Token[Consultar palavras reservadas e emitir token]
  State -- Não --> Error[Registrar código e descartar o trecho inválido]
  State -- Ignorável --> EOF
  HTML --> EOF
  Token --> EOF
  Error --> EOF
```

## Estados e expressões regulares

Nesta notação, `L = [A-Za-z_\u0080-\uFFFF]`, `D = [0-9]` e `W = L | D`. Os nomes de estados abaixo referenciam o AFD do relatório. Laços e testes locais do código representam as transições.

| Lexema | ER ou regra | Transições principais |
| --- | --- | --- |
| Identificador | `LW*` | q0 → q1 por L, q1 → q1 por W |
| Variável | `\$LW*` | q0 → q5 por $, q5 → q6 por L, q6 → q6 por W |
| Inteiro | `D+` com restrição para zeros iniciais | q0 → q4 por D, q4 → q4 por D |
| Real | `D+\.D+` | q4 → q20 por ponto, q20 → q21 por D, q21 → q21 por D |
| String dupla | `"([^"\\]│\\[\s\S])*"` | q0 → q22, laço de conteúdo, fechamento por aspas duplas |
| String simples | `'([^'\\]│\\[\s\S])*'` | q0 → q23, laço de conteúdo, fechamento por aspas simples |
| Operador | Enumeração de lexemas | Estados finais permitem extensões, por exemplo `=` → `==` → `===` |
| Delimitador | `[;,:(){}\[\]]` | Consumo unitário |

O símbolo `│` nas ERs representa alternância. A gramática regular à direita das variáveis é `S → '$' A`, `A → L B`, `B → W B | ε`. Para números, `S → D I`, `I → D I | '.' P | ε`, `P → D R`, `R → D R | ε`. Aqui L, D e W abreviam produções alternativas para cada caractere admissível. A implementação faz checagens extras de formato e faixa após percorrer o lexema.

Palavras reservadas usam o caminho de identificador seguido de consulta em minúsculas. O lexema original permanece no token. Os operadores usam uma lista ordenada do mais longo para o mais curto entre prefixos comuns. Comentários `//` e `#` terminam na quebra de linha ou na tag de fechamento. Comentários `/* … */` usam o primeiro fechamento e podem atravessar linhas.

## Diagnósticos e decisões

| Código | Condição | Recuperação |
| --- | --- | --- |
| E01 | Nome inválido após `$` | Descarta o nome inválido e retoma no primeiro separador |
| E02 | `&` isolado, também aplicado a `\|` por simetria | Consome o operador e marca recurso fora do subconjunto |
| E03 | Decimal sem dígitos em um dos lados do ponto, ou valor não representável | Consome o fragmento numérico e segue |
| E04 | Fim do arquivo dentro da string | Encerra a leitura após registrar a posição da abertura |
| E05 | Caractere que o reconhecedor não aceita | Descarta o caractere e segue |
| E06 | Fim do arquivo dentro de comentário de bloco | Encerra após registrar a posição da abertura |
| L07 | Recurso lexicamente reconhecido fora do subconjunto | Consome o lexema e segue |

Em `$1nome = "Carlos";`, o leitor percorre `$` até q5, acumula `1nome` para o diagnóstico E01 e emite normalmente os tokens de atribuição, string e delimitador. Em `8.5` passa por q4, q20 e q21. Em `+=` mantém a leitura após o primeiro estado final de `+`. Em `elseif` percorre q1 e classifica o lexema pela tabela de palavras reservadas.

O relatório apresenta uma descrição geral que sugere tags dos dois lados do arquivo e ponto e vírgula em toda instrução. O Studio aceita arquivos PHP sem a tag final e considera `?>` um terminador implícito onde a gramática aguarda `;`. O relatório também menciona construções da linguagem completa, como `switch` e `match`, que recebem diagnóstico de recurso fora do subconjunto. A tabela simplificada de estados omite operadores usados no projeto, como `||`, `--` e `.=`. Suas extensões foram incluídas no casamento mais longo. O scanner aceita letras acentuadas por uma faixa de unidades UTF-16, enquanto a definição do relatório usa apenas ASCII e o PHP oficial descreve identificadores em bytes.

O PHP oficial aceita `&` e `|` bit a bit e formatos como `1.`, `.5` e notação científica. E02, E03 de formato e L07 representam o recorte didático nesses casos. A referência para as divergências é o manual do PHP. [Operadores bit a bit](https://www.php.net/manual/en/language.operators.bitwise.php) · [Reais](https://www.php.net/manual/en/language.types.float.php) · [Separação de instruções](https://www.php.net/manual/en/language.basic-syntax.instruction-separation.php)
