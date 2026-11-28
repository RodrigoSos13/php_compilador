import type { Compilation } from '../compiler/compiler'
import type { AnalysisTab } from './Analysis'

const badge: Record<string, string> = {
  TAG_ABERTURA: 'TAG', TAG_FECHAMENTO: 'TAG', VARIAVEL: 'VAR', PALAVRA_CHAVE: 'KW', IDENTIFICADOR: 'ID',
  INTEIRO: 'INT', REAL: 'REAL', STRING: 'STR', OPERADOR: 'OP', DELIMITADOR: 'DEL', T_INLINE_HTML: 'HTML',
}
const isNode = (value: unknown): value is { kind: string } =>
  Boolean(value && typeof value === 'object' && 'kind' in value)
const childKinds = (node: object) => Object.values(node)
  .flatMap(value => Array.isArray(value) ? value.filter(isNode) : isNode(value) ? [value] : [])
  .map(child => child.kind)

export function TokenOverview({ result, onOpen }: { result: Compilation; onOpen: (tab: AnalysisTab) => void }) {
  const tokens = result.tokens.filter(token => token.category !== 'EOF')
  const kids = result.ast ? childKinds(result.ast) : []
  return <div className="overview">
    <section className="ov-card">
      <header><h3>Fluxo de tokens</h3><span>{Math.min(12, tokens.length)} de {tokens.length} · ordem de leitura</span></header>
      <div className="chips">
        {tokens.slice(0, 12).map((token, index) => <span className="chip" key={index} data-category={token.category}>
          <em>{badge[token.category] ?? token.category}</em><code>{token.lexeme}</code>
        </span>)}
      </div>
      <footer><span>KW palavra-chave</span><span>VAR variável</span><span>OP operador</span><span>DEL delimitador</span></footer>
    </section>
    <section className="ov-card">
      <header><h3>Árvore sintática</h3><button className="text-button" onClick={() => onOpen('Árvore sintática')}>AST</button></header>
      {result.ast ? <>
        <div className="ast-root">{result.ast.kind}</div>
        <ul className="ast-kids">{kids.slice(0, 4).map((kind, index) => <li key={index}>{kind}</li>)}</ul>
        <footer><span>{kids.length} nós no topo</span></footer>
      </> : <p className="muted">Sem árvore gerada.</p>}
    </section>
    <section className="ov-card">
      <header><h3>Tabela de símbolos</h3><button className="text-button" onClick={() => onOpen('Tabela de símbolos')}>{result.symbols.length} símbolo(s)</button></header>
      {result.symbols.length ? <table>
        <thead><tr><th>Nome</th><th>Tipo</th><th>Escopo</th></tr></thead>
        <tbody>{result.symbols.slice(0, 4).map(symbol => <tr key={symbol.scope + symbol.name + symbol.category}>
          <td className="sym-name">{symbol.name}</td><td>{symbol.type}</td><td>{symbol.scope}</td>
        </tr>)}</tbody>
      </table> : <p className="muted">Nenhum símbolo.</p>}
    </section>
  </div>
}