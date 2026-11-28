import { useState, type ReactNode } from 'react'
import { ChevronRight, FileCode2, FilePlus2, Folder, FolderOpen, FolderPlus, Pencil, Trash2 } from 'lucide-react'
import type { Entry, Workspace } from '../workspace'

type Editing = { mode: 'file' | 'folder' | 'rename'; parent: string | null; id?: string } | null
const order = (a: Entry, b: Entry) =>
  a.kind === b.kind ? a.name.localeCompare(b.name, 'pt-BR') : a.kind === 'folder' ? -1 : 1

export function FileTree({ ws }: { ws: Workspace }) {
  const [editing, setEditing] = useState<Editing>(null)
  const [draft, setDraft] = useState('')
  const [error, setError] = useState('')
  const selected = ws.entries.find(entry => entry.id === ws.selectedId)
  const target = selected?.kind === 'folder' ? selected.id : selected?.parent ?? null

  function begin(next: NonNullable<Editing>, initial = '') { setEditing(next); setDraft(initial); setError('') }
  function add(mode: 'file' | 'folder') { if (target) ws.expand(target); begin({ mode, parent: target }) }
  function commit() {
    if (!editing) return
    const problem = editing.mode === 'rename'
      ? ws.rename(editing.id!, draft)
      : ws.create(editing.mode, editing.parent, draft)
    if (problem) setError(problem)
    else setEditing(null)
  }

  function field(depth: number, icon: ReactNode, isFile: boolean) {
    const base = draft.trim().replace(/\.php$/i, '')
    return <div className="fx-edit" style={{ paddingLeft: 12 + depth * 14 }}>
      <div className="fx-edit-row">
        {icon}
        <input autoFocus aria-label="Nome" spellCheck={false} value={draft}
          onChange={event => { setDraft(event.target.value); setError('') }}
          onFocus={event => event.currentTarget.setSelectionRange(0, event.currentTarget.value.replace(/\.php$/i, '').length)}
          onBlur={() => setEditing(null)}
          onKeyDown={event => {
            if (event.key === 'Enter') commit()
            if (event.key === 'Escape') setEditing(null)
          }} />
      </div>
      {error
        ? <small className="fx-error" role="alert">{error}</small>
        : isFile && <small className="fx-hint">
          {base ? `Será salvo automaticamente como ${base}.php` : 'Os arquivos são criados e salvos automaticamente em .php'}
        </small>}
    </div>
  }

  function rows(parent: string | null, depth: number): ReactNode {
    return <>
      {editing && editing.mode !== 'rename' && editing.parent === parent &&
        field(depth, editing.mode === 'folder' ? <Folder size={16} /> : <FileCode2 size={16} />, editing.mode === 'file')}
      {ws.entries.filter(entry => entry.parent === parent).sort(order).map(entry =>
        editing?.mode === 'rename' && editing.id === entry.id
          ? <div key={entry.id}>{field(depth, entry.kind === 'folder' ? <Folder size={16} /> : <FileCode2 size={16} />, entry.kind === 'file')}</div>
          : <div key={entry.id}>
            <div className={`fx-row ${entry.id === ws.activeId ? 'active' : ''} ${entry.id === ws.selectedId ? 'selected' : ''}`}
              style={{ paddingLeft: 12 + depth * 14 }}>
              <button className="fx-main" title={entry.name} onClick={() => ws.open(entry.id)}>
                {entry.kind === 'folder'
                  ? <><ChevronRight size={14} className={entry.open ? 'open' : ''} />{entry.open ? <FolderOpen size={16} /> : <Folder size={16} />}</>
                  : <><span className="fx-gap" /><FileCode2 size={16} /></>}
                <span>{entry.name}</span>
                {entry.kind === 'file' && entry.content !== entry.baseline && <i title="Alterações locais" />}
              </button>
              <span className="fx-actions">
                <button title="Renomear" aria-label={`Renomear ${entry.name}`}
                  onClick={() => begin({ mode: 'rename', parent: entry.parent, id: entry.id }, entry.name)}><Pencil size={13} /></button>
                <button title="Excluir" aria-label={`Excluir ${entry.name}`} onClick={() => ws.remove(entry.id)}><Trash2 size={13} /></button>
              </span>
            </div>
            {entry.kind === 'folder' && entry.open && rows(entry.id, depth + 1)}
          </div>)}
    </>
  }

  return <section className="tree" aria-label="Arquivos do projeto">
    <div className="fx-head">
      <span>Arquivos</span>
      <span className="fx-tools">
        <button title="Novo arquivo (salvo automaticamente como .php)" aria-label="Novo arquivo" onClick={() => add('file')}><FilePlus2 size={15} /></button>
        <button title="Nova pasta" aria-label="Nova pasta" onClick={() => add('folder')}><FolderPlus size={15} /></button>
      </span>
    </div>
    <div className="fx-body" onClick={event => { if (event.target === event.currentTarget) ws.select(null) }}>
      {rows(null, 0)}
    </div>
  </section>
}