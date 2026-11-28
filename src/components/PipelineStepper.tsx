import { Check, ChevronRight, X } from 'lucide-react'
import type { AnalysisTab } from './Analysis'

export type StepStatus = 'ok' | 'error' | 'idle'
export interface Step { title: string; detail: string; status: StepStatus; tab: AnalysisTab }

export function PipelineStepper({ steps, elapsed, onSelect }: {
  steps: Step[]; elapsed: number | null; onSelect: (tab: AnalysisTab) => void
}) {
  return <nav className="stepper" aria-label="Etapas do compilador">
    {steps.map((step, index) => <div className="stepper-item" key={step.title}>
      <button className={`step step-${step.status}`} onClick={() => onSelect(step.tab)}>
        <span className="step-icon" aria-hidden>
        {step.status === 'ok' ? <Check size={16} /> : step.status === 'error' ? <X size={16} /> : index + 1}
        </span>
        <span><strong>{step.title}</strong><small>{step.detail}</small></span>
      </button>
      {index < steps.length - 1 && <ChevronRight className="step-sep" size={16} aria-hidden />}
    </div>)}
    {elapsed !== null && <span className="step-time">{elapsed} ms</span>}
  </nav>
}