import { FileCode2, X } from 'lucide-react'
import type { Workspace } from '../workspace'

export function EditorTabs({ ws }: { ws: Workspace }) {
  return <div className="file-tabs" role="tablist" aria-label="Arquivos abertos">
    {ws.openIds.map(id => {
      const file = ws.entries.find(entry => entry.id === id)
      if (!file || file.kind !== 'file') return null
      const active = id === ws.activeId
      return <div key={id} className={`etab ${active ? 'active' : ''}`} role="tab" aria-selected={active}>
        <button className="etab-name" title={file.name} onClick={() => ws.open(id)}
          onAuxClick={event => { if (event.button === 1) ws.close(id) }}>
          <FileCode2 size={16} /><span>{file.name}</span>
        </button>
        {file.content !== file.baseline && <i title="Alterações locais" />}
        <button className="etab-close" aria-label={`Fechar ${file.name}`} title="Fechar" onClick={() => ws.close(id)}><X size={14} /></button>
      </div>
    })}
  </div>
}