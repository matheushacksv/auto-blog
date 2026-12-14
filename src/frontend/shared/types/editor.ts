// Análise de artigo e calendário editorial. Contrato: docs/editor-calendario-simulacao.md (B1 e B2).

export type CheckStatus = 'ok' | 'warn' | 'fail'

export interface AnalysisCheck {
  key: string
  label: string
  status: CheckStatus
  detail: string
  weight: number
}

export interface AnalysisSlopHit {
  phrase: string
  count: number
}

export interface ArticleAnalysis {
  score: number
  word_count: number
  reading_minutes: number
  checks: AnalysisCheck[]
  slop: { hits: AnalysisSlopHit[]; penalty: number }
  focus_keyword: string | null
  faq: { question: string }[]
  links: { internal: number; external: number; broken_internal: string[] }
}

/** Corpo de `POST /api/articles/analyze`. Não grava nada. */
export interface AnalyzeInput {
  title: string
  excerpt: string
  meta_description: string
  content: string
  tags: string[]
  slug?: string | null
}

export type CalendarEventKind = 'published' | 'scheduled' | 'agent_run' | 'workflow_run' | 'waiting_approval'

export interface CalendarEvent {
  id: string
  kind: CalendarEventKind
  at: string
  title: string
  subtitle: string | null
  status: string | null
  link: string
  projected: boolean
}

export interface CalendarResponse {
  events: CalendarEvent[]
}
