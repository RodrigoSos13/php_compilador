# PHP Studio

Projeto da disciplina de Compiladores do curso de Ciência da Computação da Universidade Federal do Oeste do Pará (UFOPA). Compila e executa um subconjunto do PHP no navegador.

## Instalação e execução

Use Node.js 22.12 ou superior e npm.

```sh
npm ci
npm run dev
```

Abra o endereço exibido no terminal pelo Vite.

## Testes e build

```sh
npm test
npm run typecheck
npm run build
npm run preview
```

O build é gerado em `dist/`. O comando `npm run preview` serve essa pasta localmente.

## Uso

O arquivo inicial, `main.php`, contém o programa de cálculo de média do relatório. **Analisar** preenche os painéis de tokens, árvore sintática, símbolos, problemas e código intermediário. **Executar** roda o programa e mostra a saída e o tempo de execução no terminal.

```text
Aluno: Carlos
Notas: 8.5 7 9 6.5
Média: 7.75
Situação: Aprovado
```

O explorador também inclui exemplos com erros léxicos, sintáticos e semânticos. Clique em um diagnóstico para ir à linha correspondente. **Salvar** baixa o arquivo `.php`. O navegador guarda o documento ativo e as preferências no LocalStorage.

| Ação | Atalho |
| --- | --- |
| Executar | Ctrl + Enter |
| Analisar | Ctrl + Shift + Enter |
| Baixar arquivo | Ctrl + S |
| Abrir arquivo local | Ctrl + O |
| Novo arquivo | Ctrl + N |
| Pesquisar e substituir | Ctrl + F |
| Alternar painel inferior | Ctrl + J |

## Arquitetura

O compilador fica em `src/compiler/` e pode ser testado com Vitest sem abrir o navegador. O código passa pelas análises léxica, sintática e semântica antes da geração de bytecode. Um Web Worker cuida da compilação e da execução na máquina virtual. O botão **Interromper** encerra o Worker.

A interface usa React, TypeScript, Tailwind CSS, Monaco Editor e ícones do Lucide. O Vite cuida do servidor de desenvolvimento e do build.

- [Arquitetura, semântica, VM e validação](docs/arquitetura.md)
- [Analisador léxico, autômatos e decisões do relatório](docs/lexico.md)
- [Gramática, autômato com pilha e derivação](docs/gramatica.md)

## Subconjunto PHP

- Inteiros e reais decimais, strings com aspas simples ou duplas, booleanos, `null` e arrays de índices inteiros.
- Atribuição, aritmética, potência, comparação, lógica com curto-circuito, concatenação, incremento, decremento e atribuições compostas.
- `if`, `elseif`, `else`, `while`, `for`, `foreach`, `break` e `continue`.
- Funções declaradas no escopo global, parâmetros posicionais, recursão, retorno e variáveis locais.
- `echo`, `print`, `count()`, `strlen()`, `abs()`, `round()` e `number_format()`.

O subconjunto segue a sintaxe do PHP 8. Os números usam a representação do JavaScript, e as conversões de tipo e assinaturas das funções nativas são parciais. Objetos, referências, chaves de texto em arrays, interpolação de strings, acesso a arquivos, rede e extensões ficam fora do escopo. A análise pode avisar sobre variáveis em caminhos que o programa nunca percorre.

Algumas mensagens do Monaco podem aparecer em inglês.
