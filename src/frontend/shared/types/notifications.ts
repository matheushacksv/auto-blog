// Avisos dentro da plataforma (espelham /api/notifications). Contrato: docs/disjuntor-e-versoes.md.

export type NotificationKind = 'breaker_tripped' | 'approval_waiting' | 'refresh_pending' | 'run_failed'
export type NotificationLevel = 'info' | 'warning' | 'error'

export interface AdminNotification {
  id: number
  kind: NotificationKind
  level: NotificationLevel
  title: string
  body: string
  /** Caminho do admin, ex.: `/admin/fluxos/3`. */
  link: string
  created_at: string
  /** Nulo enquanto o aviso está ativo. */
  resolved_at: string | null
  read: boolean
}

export interface NotificationList {
  items: AdminNotification[]
  unread_count: number
}

export interface NotificationCount {
  unread_count: number
}
