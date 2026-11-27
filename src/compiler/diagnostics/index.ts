export interface Span { start: number; end: number; line: number; column: number }
export type Stage = 'Léxico' | 'Sintático' | 'Semântico' | 'Execução' | 'Não suportado'
export interface Diagnostic {
  code: string
  stage: Stage
  severity: 'erro' | 'aviso'
  message: string
  span?: Span
  lexeme?: string
  suggestion?: string
}
