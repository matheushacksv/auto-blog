// Tipos da fila "Para revisar" (espelham /api/review-queue e /api/review-queue/count).
// Contrato: docs/revisao-manual-e-backup.md.
import type { RefreshMetrics, RefreshReason } from './search-console'

export interface ReviewLastReview {
  score: number | null
  issues: string[]
  /** Nota dada pela IA antes dos descontos automáticos (ausente em revisões antigas). */
  llm_score?: number | null
  /** Descontos aplicados, só os diferentes de zero: slop, fact_check, experience, duplicate, competitors. */
  penalties?: Record<string, number>
  unsupported_claims?: string[]
}

/** Resumo do artigo exibido no cartão da execução aguardando aprovação. */
export interface ReviewWaitingArticle {
  title: string
  excerpt: string
  word_count: number
  /** Opcionais: quando o backend os envia, o painel já os usa sem buscar a execução. */
  meta_description?: string
  content?: string
  tags?: string[]
}

export interface ReviewWaitingRun {
  run_id: number
  workflow: { id: number; name: string }
  step: { key: string; name: string }
  article: ReviewWaitingArticle
  last_review: ReviewLastReview | null
  waiting_since: string | null
  waiting_until: string | null
}

export interface ReviewArticle {
  id: number
  slug: string
  title: string
  excerpt: string
  /** `agent`/`ai`, `workflow` ou `human`. */
  origin: string
  agent: { id: number; name: string } | null
  workflow_run_id: number | null
  last_review: ReviewLastReview | null
  updated_at: string | null
}

export interface ReviewQueueCounts {
  waiting_runs: number
  review_articles: number
  /** Inclui as atualizações pendentes; opcional em backends antigos. */
  pending_refreshes?: number
  total: number
}

/** `PendingRefreshOut`: refresh concluído aguardando aplicar ou descartar. */
export interface ReviewPendingRefresh {
  run_id: number
  workflow: { id: number; name: string }
  target_article: { id: number; slug: string; title: string; status: string }
  reason: RefreshReason | null
  metrics: RefreshMetrics | null
  article: { title: string; excerpt: string; word_count: number }
  last_review: ReviewLastReview
  finished_at: string | null
}

export interface ReviewQueue {
  waiting_runs: ReviewWaitingRun[]
  review_articles: ReviewArticle[]
  pending_refreshes?: ReviewPendingRefresh[]
  counts: ReviewQueueCounts
}
