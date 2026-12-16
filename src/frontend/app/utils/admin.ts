// Utilitários puros do admin (sem auto-imports: testáveis em Node).
import type { IconName } from './icons'

/**
 * Valida o `?next=` do login contra open redirect. Só aceita caminho relativo
 * dentro de /admin; qualquer outra coisa (URL absoluta, `//host`, `\`,
 * `..`, esquemas como `javascript:`) vira `/admin`.
 */
export function safeNext(next: unknown): string {
  const fallback = '/admin'
  if (typeof next !== 'string' || next.length > 2000) return fallback
  // Precisa ser /admin exato ou /admin seguido de / ? #, o que também barra /admin-api e /administrador.
  if (!/^\/admin(?:[/?#]|$)/.test(next)) return fallback
  // eslint-disable-next-line no-control-regex
  if (/[\\\u0000-\u001f\u007f]/.test(next)) return fallback
  const path = next.split(/[?#]/)[0]!
  if (path.includes('//')) return fallback
  let decoded: string
  try {
    decoded = decodeURIComponent(path)
  } catch {
    return fallback
  }
  if (decoded.includes('//') || decoded.includes('\\') || decoded.split('/').some((s) => s === '..' || s === '.')) return fallback
  // Voltar para o login depois de entrar seria um laço.
  if (decoded === '/admin/login') return fallback
  return next
}

/** Destino do redirecionamento para o login, preservando onde o usuário queria ir. */
export function loginLocation(fullPath: string): string {
  const next = safeNext(fullPath)
  return next === '/admin' ? '/admin/login' : `/admin/login?next=${encodeURIComponent(next)}`
}

const dateTimeFormatter = new Intl.DateTimeFormat('pt-BR', {
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  timeZone: 'America/Sao_Paulo',
})

/** "11/12/2026 14:30" em horário de São Paulo; vazio sem data ou data inválida. */
export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return ''
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? '' : dateTimeFormatter.format(d).replace(',', '')
}

export interface AdminNavItem {
  label: string
  to: string
  icon: IconName
  superuserOnly?: boolean
}

/** Menu do admin. Outras telas entram aqui; a ordem é a do menu. */
export const ADMIN_NAV: AdminNavItem[] = [
  { label: 'Para revisar', to: '/admin/revisao', icon: 'inbox' },
  { label: 'Calendário', to: '/admin/calendario', icon: 'calendar' },
  { label: 'Painel', to: '/admin', icon: 'layout-dashboard' },
  { label: 'Artigos', to: '/admin/artigos', icon: 'file-text' },
  { label: 'Cases', to: '/admin/cases', icon: 'briefcase' },
  { label: 'Categorias', to: '/admin/categorias', icon: 'tag' },
  { label: 'Mídia', to: '/admin/midia', icon: 'image' },
  { label: 'Agentes de IA', to: '/admin/agentes', icon: 'bot' },
  { label: 'Personas', to: '/admin/personas', icon: 'user-check' },
  { label: 'Fontes', to: '/admin/fontes', icon: 'ban' },
  { label: 'Fluxos', to: '/admin/fluxos', icon: 'workflow' },
  { label: 'Execuções', to: '/admin/execucoes', icon: 'activity' },
  { label: 'Chaves de API', to: '/admin/chaves', icon: 'key-round' },
  { label: 'Administradores', to: '/admin/administradores', icon: 'key-round', superuserOnly: true },
]

/** Item ativo: o Painel só no caminho exato; os demais também em subpáginas (/admin/artigos/novo). */
export function isNavActive(item: AdminNavItem, path: string): boolean {
  return item.to === '/admin' ? path === '/admin' : path === item.to || path.startsWith(`${item.to}/`)
}
