import type { AdminNotification, NotificationCount, NotificationList } from '~~/shared/types/notifications'

/**
 * Avisos do sino: contagem barata (`/notifications/unread-count`) para o selo e lista completa
 * só quando o painel abre. Falhas são silenciosas: o sino é acessório e não derruba o admin.
 */
export function useNotifications() {
  const items = useState<AdminNotification[]>('adminNotifications', () => [])
  const unread = useState<number>('adminNotificationsUnread', () => 0)
  const api = useAdminApi()

  async function refreshCount(): Promise<void> {
    try {
      unread.value = (await api.get<NotificationCount>('/notifications/unread-count')).unread_count
    } catch { /* silencioso */ }
  }

  async function load(): Promise<void> {
    try {
      const out = await api.get<NotificationList>('/notifications', { query: { limit: 30 } })
      items.value = out.items
      unread.value = out.unread_count
    } catch { /* silencioso */ }
  }

  async function markRead(n: AdminNotification): Promise<void> {
    if (n.read) return
    try {
      await api.post(`/notifications/${n.id}/read`)
      items.value = items.value.map((x) => (x.id === n.id ? { ...x, read: true } : x))
      unread.value = Math.max(0, unread.value - 1)
    } catch { /* o clique ainda navega */ }
  }

  async function markAllRead(): Promise<void> {
    try {
      await api.post('/notifications/read-all')
      items.value = items.value.map((x) => ({ ...x, read: true }))
      unread.value = 0
    } catch { /* silencioso */ }
  }

  return { items, unread, refreshCount, load, markRead, markAllRead }
}
