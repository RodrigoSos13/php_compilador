import { useEffect, useRef, useState } from 'react'
import { ArrowDown, ArrowUp, Replace, X } from 'lucide-react'
import * as monaco from 'monaco-editor/esm/vs/editor/editor.api'
import 'monaco-editor/esm/vs/basic-languages/php/php.contribution'
import 'monaco-editor/esm/vs/editor/contrib/bracketMatching/browser/bracketMatching'
import 'monaco-editor/esm/vs/editor/contrib/hover/browser/hoverContribution'
import 'monaco-editor/esm/vs/editor/contrib/suggest/browser/suggestController'
import 'monaco-editor/esm/vs/editor/contrib/indentation/browser/indentation'
import 'monaco-editor/esm/vs/editor/contrib/linesOperations/browser/linesOperations'
import EditorWorker from 'monaco-editor/esm/vs/editor/editor.worker?worker'
import type { Diagnostic, Span } from '../compiler/diagnostics'
import { keywords } from '../compiler/lexer'

self.MonacoEnvironment = { getWorker: () => new EditorWorker() }
monaco.editor.defineTheme('php-studio', {
  base: 'vs-dark', inherit: true,
  rules: [
    { token: 'comment', foreground: '7B776F', fontStyle: 'italic' },
    { token: 'keyword', foreground: 'E87D8A' },
    { token: 'variable', foreground: '7FD1C2' },
    { token: 'string', foreground: 'A7D08C' },
    { token: 'number', foreground: 'F0A35E' },
    { token: 'metatag', foreground: 'B9A88A' },
    { token: 'operator', foreground: 'D9A766' },
  ],
  colors: {
    'editor.background': '#1A1A19', 'editor.foreground': '#EBE6DC',
    'editorLineNumber.foreground': '#6E6A63', 'editorLineNumber.activeForeground': '#D9A766',
    'editor.lineHighlightBackground': '#232321', 'editor.lineHighlightBorder': '#00000000',
    'editor.selectionBackground': '#4A3C28', 'editor.inactiveSelectionBackground': '#33291D',
    'editorCursor.foreground': '#D9A766', 'editorIndentGuide.background1': '#2B2B28',
    'editorIndentGuide.activeBackground1': '#4A3C28', 'editorError.foreground': '#F87171',
    'editorWarning.foreground': '#FBBF24', 'editorWidget.background': '#232321',
    'editorWidget.border': '#2B2B28', 'editorHoverWidget.background': '#232321',
  },
})
monaco.languages.registerCompletionItemProvider('php', {
  provideCompletionItems(model, position) {
    const word = model.getWordUntilPosition(position)
    const range = new monaco.Range(position.lineNumber, word.startColumn, position.lineNumber, word.endColumn)
    return { suggestions: keywords.map(label => ({
      label, insertText: label, range, kind: monaco.languages.CompletionItemKind.Keyword,
      detail: 'Palavra reservada do PHP Studio',
    })) }
  },
})
type Editor = monaco.editor.IStandaloneCodeEditor
export interface EditorActions { reveal: (span: Span) => void; find: () => void; focus: () => void }
interface Props {
  source: string
  documentId: number
  fontSize: number
  wrap: boolean
  diagnostics: Diagnostic[]
  onChange: (source: string) => void
  onCursor: (line: number, column: number) => void
  actions: { current: EditorActions | null }
}

export function CodeEditor(props: Props) {
  const host = useRef<HTMLDivElement>(null)
  const editor = useRef<Editor | null>(null)
  const loadedDocumentId = useRef(props.documentId)
  const current = useRef(props)
  current.current = props
  const [findOpen, setFindOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [replacement, setReplacement] = useState('')
  const [findMessage, setFindMessage] = useState('')
  const search = useRef<HTMLInputElement>(null)

  useEffect(() => {
    const instance = monaco.editor.create(host.current!, {
      value: current.current.source, language: 'php', theme: 'php-studio', ariaLabel: 'Editor PHP',
      automaticLayout: true, minimap: { enabled: false }, fontSize: current.current.fontSize,
      fontFamily: '"IBM Plex Mono", "Cascadia Mono", Consolas, monospace',
      lineHeight: 24, padding: { top: 12, bottom: 12 }, scrollBeyondLastLine: false,
      tabSize: 4, insertSpaces: true, detectIndentation: false, contextmenu: false,
      renderLineHighlight: 'all', smoothScrolling: false, folding: false, glyphMargin: false,
      lineNumbersMinChars: 3, lineDecorationsWidth: 14, matchBrackets: 'always',
      autoIndent: 'full', autoClosingBrackets: 'always', autoClosingQuotes: 'always',
      wordWrap: current.current.wrap ? 'on' : 'off', links: false, accessibilitySupport: 'auto',
      scrollbar: { verticalScrollbarSize: 9, horizontalScrollbarSize: 9 },
    })
    editor.current = instance
    void document.fonts.ready.then(() => monaco.editor.remeasureFonts())
    const change = instance.onDidChangeModelContent(() => current.current.onChange(instance.getValue()))
    const cursor = instance.onDidChangeCursorPosition(({ position }) => current.current.onCursor(position.lineNumber, position.column))
    current.current.actions.current = {
      find: () => {
        const selection = instance.getSelection()
        if (selection && !selection.isEmpty() && selection.startLineNumber === selection.endLineNumber) {
          setQuery(instance.getModel()!.getValueInRange(selection))
        }
        setFindOpen(true)
        requestAnimationFrame(() => { search.current?.focus(); search.current?.select() })
      },
      reveal: span => {
        const model = instance.getModel()!
        const from = model.getPositionAt(span.start), to = model.getPositionAt(span.end)
        instance.setSelection(new monaco.Selection(to.lineNumber, to.column, from.lineNumber, from.column))
        instance.revealPositionInCenter(from)
        instance.focus()
      },
      focus: () => instance.focus(),
    }
    return () => {
      change.dispose(); cursor.dispose()
      const model = instance.getModel()
      instance.dispose(); model?.dispose()
      current.current.actions.current = null
      editor.current = null
    }
  }, [])

  useEffect(() => {
    const instance = editor.current
    if (!instance || loadedDocumentId.current === props.documentId) return
    loadedDocumentId.current = props.documentId
    instance.setValue(current.current.source)
    instance.setPosition({ lineNumber: 1, column: 1 })
    instance.setScrollTop(0)
  }, [props.documentId])

  useEffect(() => {
    editor.current?.updateOptions({ fontSize: props.fontSize, wordWrap: props.wrap ? 'on' : 'off' })
  }, [props.fontSize, props.wrap])

  useEffect(() => {
    const model = editor.current?.getModel()
    if (!model) return
    monaco.editor.setModelMarkers(model, 'php-studio', props.diagnostics.flatMap(item => {
      if (!item.span) return []
      const from = model.getPositionAt(item.span.start)
      const to = model.getPositionAt(Math.max(item.span.start + 1, item.span.end))
      return [{
        startLineNumber: from.lineNumber, startColumn: from.column,
        endLineNumber: to.lineNumber, endColumn: to.column,
        code: item.code, source: item.stage, message: [item.message, item.suggestion].filter(Boolean).join('\n'),
        severity: item.severity === 'erro' ? monaco.MarkerSeverity.Error : monaco.MarkerSeverity.Warning,
      }]
    }))
  }, [props.diagnostics])

  function searchMatch(previous = false, replace = false) {
    const instance = editor.current, model = instance?.getModel()
    if (!instance || !model || !query) return
    const matches = model.findMatches(query, false, false, false, null, false, 100_000)
    const selection = instance.getSelection()!
    if (!matches.length) { setFindMessage('Nenhuma ocorrência'); return }
    const selected = matches.findIndex(match => match.range.equalsRange(selection))
    if (replace && selected >= 0) {
      instance.pushUndoStop()
      instance.executeEdits('substituir', [{ range: matches[selected].range, text: replacement }])
      instance.pushUndoStop()
      return
    }
    const next = matches.findIndex(match =>
      monaco.Position.compare(match.range.getStartPosition(), selection.getPosition()) >= 0)
    const index = selected >= 0
      ? (selected + (previous ? -1 : 1) + matches.length) % matches.length
      : (Math.max(0, next) - Number(previous) + matches.length) % matches.length
    const range = matches[index].range
    instance.setSelection(range); instance.revealRangeInCenterIfOutsideViewport(range)
    setFindMessage(`${index + 1} de ${matches.length}`)
  }
  function closeFind() { setFindOpen(false); editor.current?.focus() }

  return <div className="editor-surface">
    <div className="monaco-host" ref={host} />
    {findOpen && <section className="find-widget" aria-label="Busca e substituição"
      onKeyDown={event => { if (event.key === 'Escape') closeFind() }}>
      <div>
        <input ref={search} aria-label="Pesquisar no editor" placeholder="Pesquisar" value={query}
          onChange={event => { setQuery(event.target.value); setFindMessage('') }}
          onKeyDown={event => { if (event.key === 'Enter') searchMatch(event.shiftKey) }} />
        <button title="Anterior" aria-label="Anterior" onClick={() => searchMatch(true)}><ArrowUp size={15} /></button>
        <button title="Próximo" aria-label="Próximo" onClick={() => searchMatch()}><ArrowDown size={15} /></button>
        <button title="Fechar pesquisa" aria-label="Fechar pesquisa" onClick={closeFind}><X size={15} /></button>
      </div>
      <div>
        <input aria-label="Substituir por" placeholder="Substituir por" value={replacement} onChange={event => setReplacement(event.target.value)}
          onKeyDown={event => { if (event.key === 'Enter') searchMatch(false, true) }} />
        <button title="Substituir ocorrência" aria-label="Substituir ocorrência" onClick={() => searchMatch(false, true)}><Replace size={15} /></button>
        <small aria-live="polite">{findMessage}</small>
      </div>
    </section>}
  </div>
}
