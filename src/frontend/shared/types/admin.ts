// Tipos do admin (espelham /api/me do Django).

export interface AdminUser {
  id: number
  email: string
  name: string | null
  is_staff?: boolean
  is_active?: boolean
  is_superuser?: boolean
  must_change_password?: boolean
}

export interface Administrator extends AdminUser {
  is_staff: true
  is_active: boolean
  is_superuser: boolean
  joined_at: string
}

/** Resposta paginada do Django Ninja (PageNumberPagination). */
export interface AdminPage<T> {
  items: T[]
  count: number
}

export type JobStatus = 'pending' | 'running' | 'waiting' | 'succeeded' | 'failed' | 'cancelled'

/** Quem criou o registro (informativo: agentes, chaves e execuções são compartilhados). */
export interface CreatedBy {
  id: number
  name: string
}

/** `GET /admin-api/admin/summary` (painel). */
export interface AdminSummary {
  articles: { draft: number; review: number; published: number; archived: number; scheduled: number }
  testimonials: { draft: number; published: number }
  agents: { total: number; active: number; scheduled: number }
  jobs: { pending: number; running: number; failed_last_7d: number; succeeded_last_7d: number }
  next_runs: { agent_id: number; agent_name: string; next_run_at: string }[]
  recent_jobs: {
    id: number
    agent_id: number
    agent_name: string
    status: JobStatus
    topic: string
    article: { slug: string; title: string } | null
    error: string | null
    created_at: string
    finished_at: string | null
  }[]
  credentials: { provider: string; configured: boolean }[]
}
