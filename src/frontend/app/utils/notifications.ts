import type { IconName } from './icons'
import type { NotificationLevel } from '~~/shared/types/notifications'

export const LEVEL_ICON: Record<NotificationLevel, IconName> = {
  info: 'info',
  warning: 'triangle-alert',
  error: 'circle-x',
}

/** "agora", "há 5 min", "há 3 h", "há 2 d". `now` injetável para testes. */
export function timeAgo(iso: string, now: number = Date.now()): string {
  const t = new Date(iso).getTime()
  if (Number.isNaN(t)) return ''
  const min = Math.max(0, Math.floor((now - t) / 60_000))
  if (min < 1) return 'agora'
  if (min < 60) return `há ${min} min`
  const h = Math.floor(min / 60)
  if (h < 24) return `há ${h} h`
  return `há ${Math.floor(h / 24)} d`
}
