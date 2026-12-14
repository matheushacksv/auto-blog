// Tipos de Search Console e busca semântica (espelham os endpoints staff do Django).

export interface SearchConsoleConfig {
  configured: boolean
  /** Strings vazias quando ausentes (nunca `null`). */
  property: string
  client_email: string
  last_sync_at: string | null
  last_error: string
  last_error_code: string
}

export interface SearchConsoleConfigInput {
  property: string
  service_account_json?: string | Record<string, unknown>
}

export interface EmbeddingStatus {
  enabled: boolean
  articles_indexed: number
  articles_total: number
  cases_indexed: number
  cases_total: number
}

export interface TopicOpportunity {
  query: string
  impressions: number
  clicks: number
  position: number
  path: string | null
}

export type RefreshReason = 'clicks_drop' | 'position_drop' | 'stale' | 'manual'

export interface RefreshMetrics {
  clicks_now: number
  clicks_prev: number
  position_now: number | null
  position_prev: number | null
}

export interface RefreshQuery {
  query: string
  clicks: number
  impressions: number
  position: number | null
}

/** `WorkflowRunOut.refresh`: o contexto de atualização gravado na execução. */
export interface RunRefresh {
  reason: RefreshReason
  metrics: RefreshMetrics | null
  queries: RefreshQuery[]
}

/** `WorkflowRunOut.previous_article`: snapshot do texto antes de aplicar a atualização. */
export interface PreviousArticle {
  title: string
  excerpt: string
  meta_description: string
  content: string
  tags: string[]
  updated_at: string
}

export interface RefreshCandidate {
  article_id: number
  slug: string
  title: string
  reason: RefreshReason
  metrics: RefreshMetrics | null
}

export interface SearchConsoleTotals {
  clicks: number
  impressions: number
  ctr: number
  position: number | null
  clicks_prev: number
  impressions_prev: number
  position_prev: number | null
}

export interface SearchConsolePage {
  path: string
  title: string | null
  clicks: number
  impressions: number
  position: number | null
}

export interface SearchConsoleQuery {
  query: string
  clicks: number
  impressions: number
  position: number | null
}

export interface SearchConsoleOverview {
  configured: boolean
  last_sync_at: string | null
  totals: SearchConsoleTotals
  top_pages: SearchConsolePage[]
  top_queries: SearchConsoleQuery[]
  opportunities: TopicOpportunity[]
  refresh_candidates: RefreshCandidate[]
}
