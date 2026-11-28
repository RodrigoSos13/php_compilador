import { X } from 'lucide-react'
import { Analysis, type AnalysisTab } from './Analysis'
import type { Compilation } from '../compiler/compiler'
import type { Diagnostic, Span, Stage } from '../compiler/diagnostics'

export type DetailTab = Exclude<AnalysisTab, 'Problemas'>

const info: Record<DetailTab, { title: string; text: string; stages: Stage[] }> = {
  'Tokens': {
    title: 'Análise léxica', stages: ['Léxico', 'Não suportado'],
    text: 'Lê o código PHP caractere a caractere e o divide em tokens: a tag <?php, variáveis com $, palavras-chave, literais e operadores.',
  },
  'Árvore sintática': {
    title: 'Análise sintática', stages: ['Sintático'],
    text: 'Agrupa os tokens conforme a gramática do subconjunto de PHP e monta a árvore sintática (AST) do programa.',
  },
  'Tabela de símbolos': {
    title: 'Análise semântica', stages: ['Semântico'],
    text: 'Registra variáveis, parâmetros e funções com tipo inferido e escopo, e valida o uso de cada um.',
  },
  'Código intermediário': {
    title: 'Código intermediário', stages: ['Execução'],
    text: 'Traduz a árvore em instruções de bytecode, que a máquina virtual do PHP Studio executa.',
  },
}

function chips(tab: DetailTab, result: Compilation | null): string[] {
  if (!result) return []
  if (tab === 'Tokens') return [`${Math.max(0, result.tokens.length - 1)} tokens`, `${new Set(result.tokens.map(token => token.category)).size} categorias`]
  if (tab === 'Tabela de símbolos') return [`${result.symbols.length} símbolos`]
  if (tab === 'Código intermediário') {
    return result.bytecode
      ? [`${result.bytecode.length} seções`, `${result.bytecode.reduce((sum, section) => sum + section.instructions.length, 0)} instruções`]
      : []
  }
  return result.ast ? ['Árvore gerada'] : []
}

export function StageDetail({ tab, result, diagnostics, reveal, onClose }: {
  tab: DetailTab; result: Compilation | null; diagnostics: Diagnostic[]; reveal: (span: Span) => void; onClose: () => void
}) {
  const meta = info[tab]
  const own = diagnostics.filter(item => meta.stages.includes(item.stage))
  const stats = chips(tab, result)
  return <section className="detail" aria-label={meta.title}>
    <header className="detail-head">
      <div><h2>{meta.title}</h2><p>{meta.text}</p></div>
      <button className="icon-button" onClick={onClose} title="Fechar (Esc)" aria-label="Fechar detalhes"><X size={18} /></button>
    </header>
    {stats.length > 0 && <div className="detail-stats">{stats.map(text => <span key={text}>{text}</span>)}</div>}
    <div className="detail-body">
      {own.length > 0 && <div className="detail-block">
        <h3>Problemas desta etapa</h3>
        <Analysis tab="Problemas" result={result} diagnostics={own} reveal={reveal} />
      </div>}
      <Analysis tab={tab} result={result} diagnostics={diagnostics} reveal={reveal} />
    </div>
  </section>
}