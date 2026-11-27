import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import {
  ArrowDownToLine, Braces, Check, ChevronRight, CircleAlert, CodeXml, Copy,
  Database, FileCode2, FilePlus2, Files, FolderOpen, GitBranch, ListTree,
  PanelBottomClose, PanelBottomOpen, Play, ScanLine, Settings2, Square, Terminal, Trash2, TriangleAlert, Workflow, X,
} from 'lucide-react'
import { CodeEditor, type EditorActions } from './components/CodeEditor'
import { Analysis, type AnalysisTab } from './components/Analysis'
import { ResizeHandle } from './components/ResizeHandle'
import { examples, reportExample } from './examples'
import { sourceLimit, type Compilation } from './compiler/compiler'
import type { Diagnostic } from './compiler/diagnostics'

type Tab = 'Terminal' | AnalysisTab
const tabs: Tab[] = ['Terminal', 'Problemas', 'Tokens', 'Árvore sintática', 'Tabela de símbolos', 'Código intermediário']
const activities = [
  { name: 'Explorador', icon: Files },
  { name: 'Análise léxica', icon: ListTree, tab: 'Tokens' },
  { name: 'Análise sintática', icon: Workflow, tab: 'Árvore sintática' },
  { name: 'Análise semântica', icon: Database, tab: 'Tabela de símbolos' },
  { name: 'Código intermediário', icon: Braces, tab: 'Código intermediário' },
  { name: 'Configurações', icon: Settings2 },
] as const
const storageKey = 'php-studio.v1'
const fileName = (name: string) => name.trim().replace(/[\\/]/g, '_').replace(/\.php$/i, '') + '.php'
const normalizeSource = (source: string) => source.replace(/\r\n?/g, '\n').replace(/^\uFEFF/, '')
const isCompact = () => window.matchMedia('(max-width: 535px)').matches
const defaults = { source: reportExample, name: 'main.php', baseline: reportExample, activeExample: 'Média de um aluno', fontSize: 14, wrap: false }
function restore() {
  try {
    const stored = JSON.parse(localStorage.getItem(storageKey) ?? 'null')
    if (typeof stored?.source === 'string' && typeof stored?.name === 'string' && typeof stored?.baseline === 'string') {
      return {
        source: normalizeSource(stored.source), name: fileName(stored.name), baseline: normalizeSource(stored.baseline),
        activeExample: typeof stored.activeExample === 'string' ? stored.activeExample : '',
        fontSize: Number.isFinite(stored.fontSize) ? Math.max(11, Math.min(24, stored.fontSize)) : defaults.fontSize,
        wrap: stored.wrap === true,
      }
    }
  } catch { /* O documento inicial também funciona com o armazenamento indisponível. */ }
  return defaults
}
interface Log { text: string; tone: 'meta' | 'ok' | 'error' | 'warning' | 'output' }
function IconButton({ label, children, onClick, disabled }: {
  label: string; children: ReactNode; onClick: () => void; disabled?: boolean
}) {
  return <button className="icon-button" type="button" title={label} aria-label={label} onClick={onClick} disabled={disabled}>{children}</button>
}

export default function App() {
  const [document, setDocument] = useState(restore)
  const [documentId, setDocumentId] = useState(0)
  const [cursor, setCursor] = useState({ line: 1, column: 1 })
  const [sidebar, setSidebar] = useState<'explorer' | 'settings' | null>(() => isCompact() ? null : 'explorer')
  const [sideWidth, setSideWidth] = useState(244), [panelHeight, setPanelHeight] = useState(244)
  const [panelOpen, setPanelOpen] = useState(true), [tab, setTab] = useState<Tab>('Terminal')
  const [result, setResult] = useState<Compilation | null>(null)
  const [internal, setInternal] = useState<Diagnostic | null>(null)
  const [status, setStatus] = useState('Pronto')
  const [busy, setBusy] = useState(false)
  const [storageOk, setStorageOk] = useState(true)
  const [logs, setLogs] = useState<Log[]>([])
  const [notice, setNotice] = useState('')
  const editor = useRef<EditorActions | null>(null)
  const fileInput = useRef<HTMLInputElement>(null)
  const terminal = useRef<HTMLDivElement>(null)
  const task = useRef<{ worker: Worker; watchdog: number } | null>(null)
  const actionKeys = useRef<Record<string, () => void>>({})
  const latestDocument = useRef(document)
  latestDocument.current = document
  const fileRequest = useRef(0)
  const isDirty = document.source !== document.baseline
  const diagnostics = result?.diagnostics ?? (internal ? [internal] : [])
  const errors = diagnostics.filter(item => item.severity === 'erro').length
  const warnings = diagnostics.length - errors

  useEffect(() => {
    try { localStorage.setItem(storageKey, JSON.stringify(document)); setStorageOk(true) }
    catch { setStorageOk(false) }
  }, [document])
  useEffect(() => {
    if (terminal.current) terminal.current.scrollTop = terminal.current.scrollHeight
  }, [logs, tab, panelOpen])
  useEffect(() => {
    if (!notice) return
    const timer = window.setTimeout(() => setNotice(''), 3000)
    return () => window.clearTimeout(timer)
  }, [notice])
  useEffect(() => {
    function shortcut(event: KeyboardEvent) {
      if ((!event.ctrlKey && !event.metaKey) || event.altKey) return
      const key = event.key.toLowerCase()
      const action = actionKeys.current[key === 'enter' && event.shiftKey ? 'analyze' : key]
      if (action && (!event.shiftKey || key === 'enter')) { event.preventDefault(); action() }
    }
    window.addEventListener('keydown', shortcut, true)
    return () => { window.removeEventListener('keydown', shortcut, true); release() }
  }, [])

  function release() {
    if (!task.current) return
    window.clearTimeout(task.current.watchdog)
    task.current.worker.terminate()
    task.current = null
  }

  function stop(message = 'Execução interrompida.', code = 130) {
    if (!task.current) return
    release()
    setBusy(false)
    setStatus(code === 130 ? 'Interrompido' : 'Falha')
    setLogs(items => [...items, { tone: 'error', text: `[Compilador] ${message}\nProcesso finalizado com código ${code}.\n` }])
  }

  function show(next: Tab) { setTab(next); setPanelOpen(true) }

  function analyze(run: boolean) {
    if (task.current) return
    setResult(null); setInternal(null); setBusy(true)
    setStatus(run ? 'Executando' : 'Analisando')
    show('Terminal')
    setLogs([{ tone: 'meta', text: `[Compilador] Iniciando análise de ${document.name}…\n` }])
    function internalFailure(message: string) {
      release(); setBusy(false); setStatus('Falha')
      setInternal({ code: 'C03', stage: 'Execução', severity: 'erro', message })
      setLogs(items => [...items, { text: `[Erro] ${message}\nProcesso finalizado com código 1.\n`, tone: 'error' }])
      show('Problemas')
    }
    try {
      const worker = new Worker(new URL('./workers/compiler.worker.ts', import.meta.url), { type: 'module' })
      const watchdog = window.setTimeout(() => internalFailure('O compilador excedeu o tempo máximo de resposta.'), 5000)
      task.current = { worker, watchdog }
      worker.onmessage = ({ data }: MessageEvent<{ result?: Compilation; error?: string }>) => {
        if (task.current?.worker !== worker) return
        if (!data.result) { internalFailure(data.error ?? 'Resposta inválida do compilador.'); return }
        release(); setBusy(false)
        const compiled = data.result
        setResult(compiled)
        const entries: Log[] = compiled.stages.map(stage => ({ tone: 'ok', text: `[OK] ${stage}\n` }))
        const execution = compiled.runtime
        const failures = compiled.diagnostics.some(item => item.severity === 'erro')
        const code = execution?.exitCode ?? Number(failures)
        const analysisDiagnostics = compiled.diagnostics.slice(0, compiled.diagnostics.length - (execution?.diagnostics.length ?? 0))
        for (const item of analysisDiagnostics) {
          entries.push({
            tone: item.severity === 'erro' ? 'error' : 'warning',
            text: `[${item.code}] ${item.span ? `${item.span.line}:${item.span.column} · ` : ''}${item.message}\n`,
          })
        }
        if (execution) {
          entries.push({ tone: 'meta', text: '\n── Saída do programa ──\n' })
          entries.push({ tone: 'output', text: execution.output })
          entries.push({ tone: 'meta', text: `${execution.output && !execution.output.endsWith('\n') ? '\n' : ''}── Fim da execução ──\n` })
          for (const item of execution.diagnostics) entries.push({
            tone: item.severity === 'erro' ? 'error' : 'warning', text: `[${item.code}] ${item.message}\n`,
          })
        }
        entries.push({
          tone: code ? 'error' : 'meta',
          text: `\n${run && !execution ? 'Execução cancelada. ' : ''}${run ? 'Processo' : 'Análise'} finalizado${run ? '' : 'a'} com código ${code}${execution ? ` · ${execution.milliseconds.toFixed(2)} ms` : ''}.\n`,
        })
        setLogs(items => [...items, ...entries])
        setStatus(code ? 'Falha' : run ? 'Executado' : 'Analisado')
        if (failures && !execution) show('Problemas')
      }
      worker.onerror = event => { event.preventDefault(); internalFailure('Falha ao iniciar o Web Worker do compilador.') }
      worker.postMessage({ source: document.source, run })
    } catch { internalFailure('Não foi possível iniciar o Web Worker do compilador.') }
  }

  function edited(source: string) {
    setDocument(previous => previous.source === source ? previous : { ...previous, source })
    if (source === document.source) return
    stop('Execução interrompida porque o código foi alterado.')
    setResult(null); setInternal(null); setStatus('Pronto')
  }

  function replace(name: string, source: string, activeExample = '') {
    const current = latestDocument.current
    if (current.source !== current.baseline && !window.confirm('Há alterações no arquivo atual. Substituir o conteúdo sem baixá-las?')) return
    stop('Execução interrompida porque o arquivo foi trocado.')
    setDocument(previous => ({ ...previous, source, baseline: source, name, activeExample }))
    fileRequest.current++
    if (isCompact()) setSidebar(null)
    setDocumentId(value => value + 1)
    setResult(null); setInternal(null); setLogs([]); setStatus('Pronto'); setCursor({ line: 1, column: 1 })
  }
  function newFile() { replace('main.php', '<?php\n\n') }
  async function openFile(file?: File) {
    if (!file) return
    const request = ++fileRequest.current
    if (!/\.php$/i.test(file.name)) { setNotice('Escolha um arquivo com extensão .php.'); return }
    if (file.size > sourceLimit * 4) { setNotice('O arquivo excede o tamanho aceito.'); return }
    try {
      const source = normalizeSource(await file.text())
      if (request !== fileRequest.current) return
      if (source.length > sourceLimit) { setNotice('O arquivo excede o limite de código-fonte.'); return }
      replace(fileName(file.name), source)
    } catch { setNotice('Não foi possível ler o arquivo.') }
  }
  function save() {
    const url = URL.createObjectURL(new Blob([document.source], { type: 'text/plain;charset=utf-8' }))
    const link = window.document.createElement('a')
    link.href = url; link.download = document.name; link.click()
    window.setTimeout(() => URL.revokeObjectURL(url), 1000)
    setDocument(previous => ({ ...previous, baseline: previous.source }))
    setNotice(`${document.name} baixado.`)
  }
  function openPicker() { fileInput.current?.click() }
  async function copy() {
    try {
      await navigator.clipboard.writeText(logs.map(item => item.text).join(''))
      setNotice('Terminal copiado.')
    } catch { setNotice('Não foi possível copiar automaticamente. Selecione o texto no terminal.') }
  }
  actionKeys.current = {
    enter: () => analyze(true), analyze: () => analyze(false), s: save, o: openPicker, n: newFile,
    f: () => editor.current?.find(), j: () => setPanelOpen(value => !value),
  }

  return <div className="studio" style={{ '--sidebar-width': `${sideWidth}px`, '--panel-height': `${panelHeight}px` } as CSSProperties}>
    <header className="topbar">
      <div className="brand"><span className="brand-mark"><CodeXml size={21} strokeWidth={2.1} /></span><strong>PHP Studio</strong></div>
      <div className="top-actions">
        <button className="bar-button" onClick={openPicker} title="Abrir arquivo (Ctrl+O)" aria-label="Abrir arquivo"><FolderOpen size={16} /><span>Abrir</span></button>
        <button className="bar-button" onClick={save} title="Salvar arquivo (Ctrl+S)" aria-label="Salvar arquivo"><ArrowDownToLine size={16} /><span>Salvar</span></button>
        <span className="toolbar-divider" />
        <button className="bar-button bordered" onClick={() => analyze(false)} disabled={busy} title="Analisar (Ctrl+Shift+Enter)" aria-label="Analisar"><ScanLine size={16} /><span>Analisar</span></button>
        <button className="bar-button primary" onClick={() => analyze(true)} disabled={busy} title="Executar (Ctrl+Enter)" aria-label="Executar"><Play size={15} fill="currentColor" /><span>Executar</span></button>
        {busy && <button className="bar-button stop" onClick={() => stop()} title="Interromper" aria-label="Interromper"><Square size={14} /><span>Interromper</span></button>}
        <span className="toolbar-divider" />
        <IconButton label="Configurações" onClick={() => setSidebar(value => value === 'settings' ? null : 'settings')}><Settings2 size={18} /></IconButton>
      </div>
      <input type="file" accept=".php,text/x-php" ref={fileInput} hidden onChange={event => {
        void openFile(event.target.files?.[0]); event.target.value = ''
      }} />
    </header>

    <div className="workspace">
      <nav className="activity" aria-label="Atividades">
        {activities.map(({ name, icon: Icon, ...item }) => {
          const active = 'tab' in item ? panelOpen && tab === item.tab : name === 'Explorador' ? sidebar === 'explorer' : sidebar === 'settings'
          return <button key={name} title={name} aria-label={name} aria-pressed={active} onClick={() => {
            if ('tab' in item) show(item.tab)
            else {
              const next = name === 'Explorador' ? 'explorer' : 'settings'
              setSidebar(value => value === next ? null : next)
            }
          }}><Icon size={21} strokeWidth={1.65} /></button>
        })}
      </nav>
      {sidebar && <>
        <aside className="sidebar">
          <div className="side-heading"><h2>{sidebar === 'explorer' ? 'Explorador' : 'Configurações'}</h2>
            {sidebar === 'explorer' && <IconButton label="Novo arquivo (Ctrl+N)" onClick={newFile}><FilePlus2 size={17} /></IconButton>}
          </div>
          {sidebar === 'explorer' ? <>
            <details className="side-section" open>
              <summary><ChevronRight size={14} />Arquivo atual</summary>
              <button className="file-row" onClick={() => editor.current?.focus()}><FileCode2 size={16} /><span>{document.name}</span>{isDirty && <i title="Alterações locais" />}</button>
            </details>
            <details className="side-section examples" open>
              <summary><ChevronRight size={14} />Exemplos</summary>
              {examples.map(group => <div className="example-group" key={group.group}>
                <h3>{group.group}</h3>
                {group.items.map(example => <button key={example.name} className={document.activeExample === example.name ? 'selected' : ''}
                  onClick={() => replace('main.php', example.code, example.name)}><CodeXml size={14} /><span>{example.name}</span></button>)}
              </div>)}
            </details>
            <div className="side-footer"><span>UFOPA</span><span>Ciência da Computação</span></div>
          </> : <div className="settings-form">
            <label htmlFor="font-size">Tamanho da fonte <strong>{document.fontSize} px</strong></label>
            <input id="font-size" type="range" min={11} max={24} value={document.fontSize}
              onChange={event => { const fontSize = Number(event.target.value); setDocument(value => ({ ...value, fontSize })) }} />
            <label className="check-control"><input type="checkbox" checked={document.wrap}
              onChange={event => { const wrap = event.target.checked; setDocument(value => ({ ...value, wrap })) }} />Quebrar linhas no editor</label>
            <button className="bar-button bordered" onClick={() => setDocument(value => ({ ...value, fontSize: defaults.fontSize, wrap: defaults.wrap }))}>Restaurar padrões</button>
          </div>}
        </aside>
        <ResizeHandle axis="x" value={sideWidth} min={172} max={420} label="Redimensionar barra lateral" onChange={setSideWidth} />
      </>}
      <main className="main">
        <div className="file-tabs"><div className="file-tab"><FileCode2 size={16} /><span>{document.name}</span>{isDirty && <i title="Alterações locais" />}</div></div>
        <div className="breadcrumbs"><span>Editor</span><ChevronRight size={13} /><FileCode2 size={13} /><span>{document.name}</span></div>
        <CodeEditor source={document.source} documentId={documentId} fontSize={document.fontSize} wrap={document.wrap}
          diagnostics={diagnostics} onChange={edited} onCursor={(line, column) => setCursor({ line, column })} actions={editor} />
        {panelOpen && <ResizeHandle axis="y" value={panelHeight} min={110} max={Math.max(110, Math.floor(window.innerHeight * .67))}
          label="Redimensionar painel inferior" onChange={setPanelHeight} />}
        <section className={`bottom-panel ${panelOpen ? '' : 'collapsed'}`} aria-label="Painel inferior">
          <header className="panel-header">
            <div className="panel-tabs" aria-label="Visualizações">
              {tabs.map(item => <button key={item} aria-pressed={tab === item && panelOpen} onClick={() => show(item)}>
                {item === 'Terminal' && <Terminal size={15} />}{item}
                {item === 'Problemas' && errors + warnings > 0 && <span className="problem-count">{errors + warnings}</span>}
              </button>)}
            </div>
            <div className="panel-actions">
              {panelOpen && tab === 'Terminal' && <>
                <IconButton label="Copiar terminal" onClick={() => void copy()} disabled={!logs.length}><Copy size={15} /></IconButton>
                <IconButton label="Limpar terminal" onClick={() => setLogs([])} disabled={!logs.length}><Trash2 size={15} /></IconButton>
              </>}
              <IconButton label={panelOpen ? 'Recolher painel (Ctrl+J)' : 'Expandir painel (Ctrl+J)'} onClick={() => setPanelOpen(value => !value)}>
                {panelOpen ? <PanelBottomClose size={16} /> : <PanelBottomOpen size={16} />}
              </IconButton>
            </div>
          </header>
          {panelOpen && (tab === 'Terminal'
            ? <div className="terminal panel-content" ref={terminal} tabIndex={0} aria-live="polite">
              {logs.length ? logs.map(({ text, tone }, index) => <span key={index} className={tone}>{text}</span>)
                : <div className="terminal-idle"><span className="terminal-prompt">›</span><div><strong>Terminal pronto</strong><p>Execute o programa para ver a saída aqui.</p>
                  <span className="key-hint"><kbd>Ctrl</kbd> + <kbd>Enter</kbd></span></div></div>}
            </div>
            : <div className="panel-content"><Analysis tab={tab} result={result} diagnostics={diagnostics} reveal={span => editor.current?.reveal(span)} /></div>)}
        </section>
      </main>
    </div>

    <footer className="statusbar">
      <div className="status-group">
        <span className="compile-status" title="Estado da compilação"><span className={`status-dot ${status === 'Falha' ? 'failed' : busy ? 'working' : ''}`} />{status}</span>
        <button onClick={() => show('Problemas')} title="Ver problemas" aria-label={`${errors} erros e ${warnings} avisos`}>
          <CircleAlert size={13} />{errors}<TriangleAlert size={13} />{warnings}
        </button>
      </div>
      <div className="status-group">
        <span title={storageOk ? 'Salvamento automático local' : 'Armazenamento local indisponível'} className="storage-state">
          {storageOk ? <Check size={13} /> : <TriangleAlert size={13} />}{storageOk ? 'Salvo no navegador' : 'Salvamento indisponível'}
        </span>
        {result?.runtime && <span>{result.runtime.milliseconds.toFixed(2)} ms</span>}
        <span title="Linha e coluna do cursor">L {cursor.line}, C {cursor.column}</span><span>UTF-8</span><span><GitBranch size={13} /> PHP</span>
      </div>
    </footer>
    {notice && <div className="notice" role="status">{notice}<IconButton label="Fechar aviso" onClick={() => setNotice('')}><X size={15} /></IconButton></div>}
  </div>
}
