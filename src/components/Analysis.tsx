import { useState, type ReactNode } from 'react'
import { Braces, ChevronDown, ChevronLeft, ChevronRight, CircleAlert, Search, TriangleAlert } from 'lucide-react'
import type { Compilation } from '../compiler/compiler'
import type { Diagnostic, Span } from '../compiler/diagnostics'
import type { CodeSection } from '../compiler/ir'

export type AnalysisTab = 'Problemas' | 'Tokens' | 'Árvore sintática' | 'Tabela de símbolos' | 'Código intermediário'
type Reveal = (span: Span) => void

function Empty({ children }: { children: ReactNode }) {
  return <div className="empty-state"><Braces size={20} />{children}</div>
}
function DataTable({ headings, children }: { headings: string[]; children: ReactNode }) {
  return <table className="data-table"><thead><tr>{headings.map(heading => <th key={heading}>{heading}</th>)}</tr></thead>
    <tbody>{children}</tbody></table>
}
const position = (span: Span) => `${span.line}:${span.column}`

function Problems({ diagnostics, reveal }: { diagnostics: Diagnostic[]; reveal: Reveal }) {
  if (!diagnostics.length) return <Empty>Nenhum problema encontrado.</Empty>
  return <ul className="problems">{diagnostics.map((item, index) => {
    const Icon = item.severity === 'erro' ? CircleAlert : TriangleAlert
    const content = <>
      <Icon size={17} className={item.severity === 'erro' ? 'error' : 'warning'} />
      <div>
        <div className="problem-meta">
          <strong>{item.code}</strong><span>{item.severity === 'erro' ? 'Erro' : 'Aviso'} · {item.stage}</span>
          {item.span && <span>Linha {item.span.line}, coluna {item.span.column}</span>}
        </div>
        <div>{item.message}</div>
        {item.lexeme && <code className="problem-lexeme">{JSON.stringify(item.lexeme.slice(0, 160))}</code>}
        {item.suggestion && <small>Sugestão de correção · {item.suggestion}</small>}
      </div>
    </>
    return <li key={index}>{item.span ? <button className="problem" onClick={() => reveal(item.span!)}>{content}</button>
      : <div className="problem">{content}</div>}</li>
  })}</ul>
}

const pageSize = 150

function Pagination({ page, pages, onChange }: { page: number; pages: number; onChange: (page: number) => void }) {
  if (pages <= 1) return null
  return <div className="pagination">
    <button title="Página anterior" aria-label="Página anterior" disabled={page === 0} onClick={() => onChange(page - 1)}><ChevronLeft size={15} /></button>
    {page + 1}/{pages}
    <button title="Próxima página" aria-label="Próxima página" disabled={page + 1 >= pages} onClick={() => onChange(page + 1)}><ChevronRight size={15} /></button>
  </div>
}

function Tokens({ tokens, reveal }: { tokens: Compilation['tokens']; reveal: Reveal }) {
  const [query, setQuery] = useState(''), [category, setCategory] = useState(''), [page, setPage] = useState(0)
  const categories = [...new Set(tokens.map(token => token.category))]
  const filtered = tokens.map((token, index) => ({ token, index })).filter(({ token }) =>
    (!category || token.category === category) && token.lexeme.toLowerCase().includes(query.toLowerCase()))
  const pages = Math.max(1, Math.ceil(filtered.length / pageSize))
  const visiblePage = Math.min(page, pages - 1)
  return <>
    <div className="data-toolbar">
      <label className="search-control"><Search size={14} /><input aria-label="Pesquisar lexemas" placeholder="Pesquisar lexemas" value={query}
        onChange={event => { setQuery(event.target.value); setPage(0) }} /></label>
      <select aria-label="Categoria de token" value={category} onChange={event => { setCategory(event.target.value); setPage(0) }}>
        <option value="">Todas as categorias</option>{categories.map(value => <option key={value}>{value}</option>)}
      </select>
      <span>{filtered.length} / {tokens.length} tokens</span>
      <Pagination page={visiblePage} pages={pages} onChange={setPage} />
    </div>
    {filtered.length ? <DataTable headings={['Índice', 'Categoria', 'Lexema', 'Linha', 'Coluna']}>
      {filtered.slice(visiblePage * pageSize, (visiblePage + 1) * pageSize).map(({ token, index }) => <tr key={index}>
        <td>{index + 1}</td><td><span className="token-category" data-category={token.category}>{token.category}</span></td>
        <td><button className="text-button lexeme" onClick={() => reveal(token)}>{token.kind === 'EOF' ? 'Fim do arquivo' : JSON.stringify(token.lexeme.slice(0, 240)) + (token.lexeme.length > 240 ? '…' : '')}</button></td>
        <td>{token.line}</td><td>{token.column}</td>
      </tr>)}
    </DataTable> : <Empty>Nenhum token corresponde ao filtro.</Empty>}
  </>
}

type AstNode = { kind: string; span: Span }
const isNode = (value: unknown): value is AstNode =>
  Boolean(value && typeof value === 'object' && 'kind' in value && 'span' in value)

function TreeNode({ node, label, reveal, initial = false }: { node: AstNode; label?: string; reveal: Reveal; initial?: boolean }) {
  const [open, setOpen] = useState(initial)
  const children = Object.entries(node).flatMap(([field, value]) =>
    Array.isArray(value) ? value.filter(isNode).map((entry, index) => ({ entry, label: `${field}[${index}]` }))
      : isNode(value) ? [{ entry: value, label: field }] : [])
  const properties = Object.fromEntries(Object.entries(node)) as Record<string, unknown>
  const detail = ['name', 'operator', 'value', 'text'].flatMap(field =>
    field in properties && (properties[field] === null || ['string', 'number', 'boolean'].includes(typeof properties[field]))
      ? [JSON.stringify(properties[field]).slice(0, 100)] : []).join(' ')
  return <li>
    <div className="tree-row">
      {children.length > 0
        ? <button aria-label={open ? 'Recolher nó' : 'Expandir nó'} aria-expanded={open} onClick={() => setOpen(!open)}>
          {open ? <ChevronDown size={15} /> : <ChevronRight size={15} />}</button>
        : <span className="tree-indent" />}
      <button className="tree-select" onClick={() => reveal(node.span)}>
        {label && <span className="muted">{label} · </span>}<strong>{node.kind}</strong>
        {detail && <code>{detail}</code>}<span className="muted">{position(node.span)}</span>
      </button>
    </div>
    {open && children.length > 0 && <ul>{children.map(({ entry, label: key }) => <TreeNode key={key} node={entry} label={key} reveal={reveal} />)}</ul>}
  </li>
}

function Instructions({ section, reveal }: { section: CodeSection; reveal: Reveal }) {
  const [open, setOpen] = useState(section.name === '<principal>')
  const [page, setPage] = useState(0)
  const pages = Math.max(1, Math.ceil(section.instructions.length / pageSize))
  const offset = page * pageSize
  return <details open={open} onToggle={event => setOpen(event.currentTarget.open)}>
    <summary>{section.name}({section.params.join(', ')})<span>{section.instructions.length} instruções</span></summary>
    {open && <>
      {pages > 1 && <div className="data-toolbar"><Pagination page={page} pages={pages} onChange={setPage} /></div>}
      <DataTable headings={['Endereço', 'Instrução', 'Operandos', 'Origem']}>
        {section.instructions.slice(offset, offset + pageSize).map(({ op, span, ...args }, index) => <tr key={offset + index}>
          <td className="mono">{String(offset + index).padStart(4, '0')}</td><td className="mono accent">{op}</td>
          <td className="mono lexeme">{Object.entries(args).map(([name, value]) => `${name}=${JSON.stringify(value)}`).join('  ').slice(0, 200) || '—'}</td>
          <td><button className="text-button" onClick={() => reveal(span)}>{position(span)}</button></td>
        </tr>)}
      </DataTable>
    </>}
  </details>
}

export function Analysis({ tab, result, diagnostics, reveal }: {
  tab: AnalysisTab; result: Compilation | null; diagnostics: Diagnostic[]; reveal: Reveal
}) {
  if (tab === 'Problemas' && (result || diagnostics.length)) return <Problems diagnostics={diagnostics} reveal={reveal} />
  if (!result) return <Empty>Use Analisar para consultar os dados do compilador.</Empty>
  switch (tab) {
    case 'Problemas': return <Problems diagnostics={diagnostics} reveal={reveal} />
    case 'Tokens': return <Tokens tokens={result.tokens} reveal={reveal} />
    case 'Árvore sintática':
      return result.ast
        ? <ul className="ast"><TreeNode node={result.ast} reveal={reveal} initial /></ul>
        : <Empty>A análise sintática ainda não gerou uma árvore.</Empty>
    case 'Tabela de símbolos':
      return result.symbols.length ? <DataTable headings={['Nome', 'Categoria', 'Tipo inferido', 'Escopo', 'Linha']}>
        {result.symbols.map(symbol => <tr key={symbol.scope + ':' + symbol.name + ':' + symbol.category}>
          <td><button className="text-button mono" onClick={() => reveal(symbol.span)}>{symbol.name}</button></td>
          <td>{symbol.category}</td><td>{symbol.type}</td><td>{symbol.scope}</td><td>{symbol.span.line}</td>
        </tr>)}
      </DataTable> : <Empty>Nenhum símbolo disponível.</Empty>
    case 'Código intermediário':
      return result.bytecode ? <div className="bytecode">{result.bytecode.map(section =>
        <Instructions key={section.name} section={section} reveal={reveal} />)}</div> : <Empty>Corrija os erros de compilação para gerar as instruções.</Empty>
  }
}
