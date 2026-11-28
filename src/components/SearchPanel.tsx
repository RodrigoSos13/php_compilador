import { useMemo, useState } from 'react'
import { CaseSensitive, FileCode2, WholeWord } from 'lucide-react'
import { pathOf, type FileEntry, type Workspace } from '../workspace'

export interface Hit { start: number; end: number; line: number; column: number; before: string; match: string; after: string }

const perFile = 200
const isWord = (ch: string | undefined) => Boolean(ch && /[\p{L}\p{N}_]/u.test(ch))

function findAll(content: string, query: string, matchCase: boolean, whole: boolean): Hit[] {
  const hay = matchCase ? content : content.toLowerCase()
  const needle = matchCase ? query : query.toLowerCase()
  const hits: Hit[] = []
  let line = 1, scanned = 0, lineStart = 0, from = hay.indexOf(needle)
  while (from !== -1 && hits.length < perFile) {
    const end = from + needle.length
    for (; scanned < from; scanned++) if (content[scanned] === '\n') { line++; lineStart = scanned + 1 }
    if (!whole || (!isWord(content[from - 1]) && !isWord(content[end]))) {
      const lineEnd = content.indexOf('\n', from)
      const text = content.slice(lineStart, lineEnd === -1 ? content.length : lineEnd)
      const column = from - lineStart
      hits.push({
        start: from, end, line, column: column + 1,
        before: text.slice(Math.max(0, column - 20), column).trimStart(),
        match: text.slice(column, column + needle.length),
        after: text.slice(column + needle.length, column + needle.length + 60),
      })
    }
    from = hay.indexOf(needle, end)
  }
  return hits
}

export function SearchPanel({ ws, onOpen }: { ws: Workspace; onOpen: (fileId: string, hit: Hit) => void }) {
  const [query, setQuery] = useState('')
  const [matchCase, setMatchCase] = useState(false)
  const [whole, setWhole] = useState(false)
  const results = useMemo(() => !query ? [] : ws.entries
    .filter((entry): entry is FileEntry => entry.kind === 'file')
    .map(file => ({ file, hits: findAll(file.content, query, matchCase, whole) }))
    .filter(result => result.hits.length), [ws.entries, query, matchCase, whole])
  const total = results.reduce((sum, result) => sum + result.hits.length, 0)

  return <div className="search-panel">
    <div className="search-box">
      <input autoFocus aria-label="Pesquisar palavra no projeto" placeholder="Pesquisar no projeto" value={query}
        onChange={event => setQuery(event.target.value)} />
      <button aria-pressed={matchCase} title="Diferenciar maiúsculas e minúsculas" aria-label="Diferenciar maiúsculas e minúsculas"
        onClick={() => setMatchCase(value => !value)}><CaseSensitive size={16} /></button>
      <button aria-pressed={whole} title="Palavra inteira" aria-label="Palavra inteira"
        onClick={() => setWhole(value => !value)}><WholeWord size={16} /></button>
    </div>
    <p className="search-summary" aria-live="polite">
      {!query ? 'Digite uma palavra para pesquisar em todos os arquivos.'
        : total ? `${total} resultado(s) em ${results.length} arquivo(s)` : 'Nenhum resultado.'}
    </p>
    {results.map(({ file, hits }) => <details key={file.id} open>
      <summary><FileCode2 size={14} /><span>{pathOf(ws.entries, file)}</span><b>{hits.length}</b></summary>
      {hits.map(hit => <button key={hit.start} className="hit" onClick={() => onOpen(file.id, hit)}>
        <span>{hit.before}<mark>{hit.match}</mark>{hit.after}</span><small>{hit.line}</small>
      </button>)}
    </details>)}
  </div>
}