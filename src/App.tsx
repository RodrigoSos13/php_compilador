import { EditorTabs } from './components/EditorTabs'
import { PipelineStepper, type Step, type StepStatus } from './components/PipelineStepper'
import { TokenOverview } from './components/TokenOverview'
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import {
  ArrowDownToLine, Braces, Check, ChevronRight, CircleAlert, CodeXml, Copy,
  Database, FileCode2, Files, FolderOpen, GitBranch, ListTree, PanelBottomClose,
  PanelBottomOpen, Play, ScanLine, Search, Settings2, Square, Terminal, Trash2,
  TriangleAlert, Workflow, X,
} from 'lucide-react'
import { SiPhp } from 'react-icons/si'
import { FileTree } from './components/FileTree'
import { SearchPanel } from './components/SearchPanel'
import { StageDetail, type DetailTab } from './components/StageDetail'
import { CodeEditor, type EditorActions } from './components/CodeEditor'
import { Analysis, type AnalysisTab } from './components/Analysis'
import { ResizeHandle } from './components/ResizeHandle'
import { examples, reportExample } from './examples'
import { sourceLimit, type Compilation } from './compiler/compiler'
import type { Diagnostic, Span } from './compiler/diagnostics'
import { useWorkspace, type FileEntry } from './workspace'

type Tab = 'Terminal' | AnalysisTab
const tabs: Tab[] = ['Terminal', 'Problemas', 'Tokens', 'Árvore sintática', 'Tabela de símbolos', 'Código intermediário']
const activities = [
  { name: 'Explorador', icon: Files, panel: 'explorer' },
  { name: 'Pesquisar', icon: Search, panel: 'search' },
  { name: 'Análise léxica', icon: ListTree, detail: 'Tokens' },
  { name: 'Análise sintática', icon: Workflow, detail: 'Árvore sintática' },
  { name: 'Análise semântica', icon: Database, detail: 'Tabela de símbolos' },
  { name: 'Código intermediário', icon: Braces, detail: 'Código intermediário' },
  { name: 'Configurações', icon: Settings2, panel: 'settings' },
] as const
const sidebarTitle = { explorer: 'Explorador', search: 'Pesquisar', settings: 'Configurações' }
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
  const [sidebar, setSidebar] = useState<'explorer' | 'search' | 'settings' | null>(() => isCompact() ? null : 'explorer')
  const [detail, setDetail] = useState<DetailTab | null>(null)
  const [sideWidth, setSideWidth] = useState(244), [panelHeight, setPanelHeight] = useState(244)
  const [examplesHeight, setExamplesHeight] = useState(240)
  const [examplesOpen, setExamplesOpen] = useState(true)
  const [panelOpen, setPanelOpen] = useState(true), [tab, setTab] = useState<Tab>('Terminal')
  const [result, setResult] = useState<Compilation | null>(null)
  const [internal, setInternal] = useState<Diagnostic | null>(null)
  const [status, setStatus] = useState('Pronto')
  const [busy, setBusy] = useState(false)
  const [elapsed, setElapsed] = useState<number | null>(null)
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

  function openInEditor(file: FileEntry) {
    stop('Execução interrompida porque o arquivo foi trocado.')
    setDocument(previous => ({
      ...previous, source: file.content, baseline: file.baseline, name: file.name, activeExample: '',
    }))
    fileRequest.current++
    if (isCompact()) setSidebar(null)
    setDocumentId(value => value + 1)
    setResult(null); setInternal(null); setLogs([]); setStatus('Pronto'); setCursor({ line: 1, column: 1 })
  }
  const ws = useWorkspace(document, {
    load: openInEditor,
    renameActive: name => setDocument(previous => ({ ...previous, name })),
  })
  function goTo(id: string, span: Span) {
    ws.open(id)
    window.setTimeout(() => editor.current?.reveal(span), 40)
  }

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
    if (!detail) return
    const close = (event: KeyboardEvent) => { if (event.key === 'Escape') setDetail(null) }
    window.addEventListener('keydown', close)
    return () => window.removeEventListener('keydown', close)
  }, [detail])
  useEffect(() => {
    function shortcut(event: KeyboardEvent) {
      if ((!event.ctrlKey && !event.metaKey) || event.altKey) return
      const key = event.key.toLowerCase()
      const action = actionKeys.current[key === 'enter' && event.shiftKey ? 'analyze' : key === 'f' && event.shiftKey ? 'search' : key]
      if (action && (!event.shiftKey || key === 'enter' || key === 'f')) { event.preventDefault(); action() }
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
    if (task.current || ws.openIds.length === 0) return
    setResult(null); setInternal(null); setBusy(true)
    setStatus(run ? 'Executando' : 'Analisando')
    show('Terminal')
    if (run) setDetail(null)
    setLogs([{ tone: 'meta', text: `[Compilador] Iniciando análise de ${document.name}…\n` }])
    function internalFailure(message: string) {
      release(); setBusy(false); setStatus('Falha')
      setInternal({ code: 'C03', stage: 'Execução', severity: 'erro', message })
      setLogs(items => [...items, { text: `[Erro] ${message}\nProcesso finalizado com código 1.\n`, tone: 'error' }])
      show('Problemas')
    }
    try {
      const started = performance.now()
      const worker = new Worker(new URL('./workers/compiler.worker.ts', import.meta.url), { type: 'module' })
      const watchdog = window.setTimeout(() => internalFailure('O compilador excedeu o tempo máximo de resposta.'), 5000)
      task.current = { worker, watchdog }
      worker.onmessage = ({ data }: MessageEvent<{ result?: Compilation; error?: string }>) => {
        if (task.current?.worker !== worker) return
        if (!data.result) { internalFailure(data.error ?? 'Resposta inválida do compilador.'); return }
        release(); setBusy(false)
        const compiled = data.result
        setElapsed(Math.round(performance.now() - started))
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
  async function openFile(file?: File) {
    if (!file) return
    const request = ++fileRequest.current
    if (!/\.php$/i.test(file.name)) { setNotice('Escolha um arquivo com extensão .php.'); return }
    if (file.size > sourceLimit * 4) { setNotice('O arquivo excede o tamanho aceito.'); return }
    try {
      const source = normalizeSource(await file.text())
      if (request !== fileRequest.current) return
      if (source.length > sourceLimit) { setNotice('O arquivo excede o limite de código-fonte.'); return }
      const message = ws.create('file', null, fileName(file.name), source)
      if (message) setNotice(message)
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
    enter: () => analyze(true), analyze: () => analyze(false), s: save, o: openPicker,
    search: () => setSidebar('search'),
    f: () => editor.current?.find(), j: () => setPanelOpen(value => !value),
  }

const done = result?.stages.length ?? 0
const stepStatus = (i: number): StepStatus =>
  !result ? 'idle' : i < done ? 'ok' : i === done && errors > 0 ? 'error' : 'idle'
const stepDetail = (i: number, ok: string) =>
  stepStatus(i) === 'ok' ? ok : stepStatus(i) === 'error' ? 'Com erros' : 'Aguardando'
const steps: Step[] = [
  { title: 'Léxico', tab: 'Tokens', status: stepStatus(0),
    detail: stepStatus(0) === 'ok' ? `${(result?.tokens.length ?? 1) - 1} tokens` : stepDetail(0, '') },
  { title: 'Sintático', tab: 'Árvore sintática', status: stepStatus(1), detail: stepDetail(1, 'Árvore válida') },
  { title: 'Semântico', tab: 'Tabela de símbolos', status: stepStatus(2), detail: stepDetail(2, 'Sem erros') },
  { title: 'Geração', tab: 'Código intermediário', status: stepStatus(3), detail: stepDetail(3, 'Concluída') },
]

  return <div className="studio" style={{ '--sidebar-width': `${sideWidth}px`, '--panel-height': `${panelHeight}px` } as CSSProperties}>
    <header className="topbar">
      <div className="brand"><span className="brand-mark"><SiPhp size={28} /></span>
        <div><strong>PHP Studio</strong><small>Compiladores / UFOPA</small></div></div>
      <span className="doc-name">{document.name}</span>

      <div className="top-actions">
        <button className="bar-button" onClick={openPicker} title="Abrir arquivo (Ctrl+O)" aria-label="Abrir arquivo"><FolderOpen size={16} /><span>Abrir</span></button>
        <button className="bar-button" onClick={save} title="Salvar arquivo (Ctrl+S)" aria-label="Salvar arquivo"><ArrowDownToLine size={16} /><span>Salvar</span></button>
        <span className="toolbar-divider" />
        <button className="bar-button bordered" onClick={() => analyze(false)} disabled={busy || ws.openIds.length === 0} title="Analisar (Ctrl+Shift+Enter)" aria-label="Analisar"><ScanLine size={16} /><span>Analisar</span></button>
        <button className="bar-button primary" onClick={() => analyze(true)} disabled={busy || ws.openIds.length === 0} title="Executar (Ctrl+Enter)" aria-label="Executar"><Play size={15} fill="currentColor" /><span>Executar</span></button>
        {busy && <button className="bar-button stop" onClick={() => stop()} title="Interromper" aria-label="Interromper"><Square size={14} /><span>Interromper</span></button>}
      </div>
      <input type="file" accept=".php,text/x-php" ref={fileInput} hidden onChange={event => {
        void openFile(event.target.files?.[0]); event.target.value = ''
      }} />
    </header>

    <div className="workspace">
      <nav className="activity" aria-label="Atividades">
        {activities.map(item => {
          const Icon = item.icon
          const active = 'detail' in item ? detail === item.detail : detail === null && sidebar === item.panel
          return <button key={item.name} title={item.name} aria-label={item.name} aria-pressed={active}
            onClick={() => 'detail' in item
  ? setDetail(value => value === item.detail ? null : item.detail)
  : (() => {
      const hadDetail = detail !== null
      setDetail(null)
      setSidebar(value => value === item.panel && !hadDetail ? null : item.panel)
    })()}>
            <Icon size={21} strokeWidth={1.65} />
          </button>
        })}
      </nav>
      {sidebar && <>
        <aside className="sidebar">
          <div className="side-heading"><h2>{sidebarTitle[sidebar]}</h2></div>
          {sidebar === 'search' ? <SearchPanel ws={ws} onOpen={goTo} /> : sidebar === 'explorer' ? <>
            <div className="fx-wrap"><FileTree ws={ws} /></div>
            {examplesOpen && <ResizeHandle axis="y" value={examplesHeight} min={90}
              max={Math.max(120, window.innerHeight - 300)} label="Redimensionar exemplos" onChange={setExamplesHeight} />}
            <div className="side-section examples" style={examplesOpen ? { height: examplesHeight } : undefined}>
              <button className="section-toggle" aria-expanded={examplesOpen} onClick={() => setExamplesOpen(value => !value)}>
                <ChevronRight size={14} className={examplesOpen ? 'open' : ''} />Exemplos
              </button>
              {examplesOpen && <div className="examples-list">
                {examples.map(group => <div className="example-group" key={group.group}>
                  <h3>{group.group}</h3>
                  {group.items.map(example => <button key={example.name} className={document.activeExample === example.name ? 'selected' : ''}
                    onClick={() => replace(document.name, example.code, example.name)}><CodeXml size={14} /><span>{example.name}</span></button>)}
                </div>)}
              </div>}
            </div>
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
        {detail && <StageDetail tab={detail} result={result} diagnostics={diagnostics}
          reveal={span => { setDetail(null); editor.current?.reveal(span) }} onClose={() => setDetail(null)} />}
        <div className="editor-card">
          <EditorTabs ws={ws} />
          <div className="breadcrumbs"><span>Editor</span>
            {document.activeExample && <><ChevronRight size={13} /><span>Exemplos</span></>}
            <ChevronRight size={13} /><FileCode2 size={13} /><span>{document.activeExample || document.name}</span>
          </div>
          {ws.openIds.length > 0
            ? <CodeEditor source={document.source} documentId={documentId} fontSize={document.fontSize} wrap={document.wrap}
              diagnostics={diagnostics} onChange={edited} onCursor={(line, column) => setCursor({ line, column })} actions={editor} />
            : <div className="editor-empty">
              <SiPhp size={56} />
              <p>Nenhum arquivo aberto</p>
              <small>Escolha um arquivo no explorador ou crie um novo.</small>
            </div>}
        </div>
        <PipelineStepper steps={steps} elapsed={result ? elapsed : null} onSelect={show} />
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
            : <div className="panel-content" key={tab}>
    {tab === 'Tokens' && result && <TokenOverview result={result} onOpen={show} />}
    <Analysis tab={tab} result={result} diagnostics={diagnostics} reveal={span => editor.current?.reveal(span)} />
  </div>)}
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
