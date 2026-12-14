import type { ReviewQueueCounts } from '~~/shared/types/review'

/**
 * Contagem do badge "Para revisar": uma fonte compartilhada entre o menu e a
 * página da fila. Falhas são silenciosas para o menu não quebrar.
 */
export function useReviewQueueCount() {
  const counts = useState<ReviewQueueCounts | null>('reviewQueueCounts', () => null)
  const api = useAdminApi()
  let pending: Promise<void> | null = null

  async function refresh(): Promise<void> {
    if (pending) return pending
    pending = (async () => {
      try {
        counts.value = await api.get<ReviewQueueCounts>('/review-queue/count')
      } catch {
        // O badge é acessório; um erro no endpoint não pode derrubar o admin.
      } finally {
        pending = null
      }
    })()
    return pending
  }

  function set(next: ReviewQueueCounts) {
    counts.value = next
  }

  const total = computed(() => counts.value?.total ?? 0)

  return { counts, total, refresh, set }
}
