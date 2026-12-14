import type { AnalyzeInput, ArticleAnalysis } from '~~/shared/types/editor'

export const ANALYSIS_DELAY = 800

/**
 * Análise ao vivo: chama `POST /articles/analyze` `ANALYSIS_DELAY` ms depois da última
 * digitação e cancela a requisição anterior ainda em voo. Só roda com `enabled` ligado e
 * texto para analisar; ao ligar de novo roda na hora.
 */
export function useArticleAnalysis(input: () => AnalyzeInput, enabled: () => boolean, delay = ANALYSIS_DELAY) {
  const api = useAdminApi()
  const analysis = ref<ArticleAnalysis | null>(null)
  const loading = ref(false)
  const error = ref('')
  let timer: ReturnType<typeof setTimeout> | undefined
  let controller: AbortController | undefined

  async function run() {
    const body = input()
    controller?.abort()
    if (!body.title.trim() && !body.content.trim()) {
      analysis.value = null
      loading.value = false
      return
    }
    const mine = (controller = new AbortController())
    loading.value = true
    error.value = ''
    try {
      const out = await api.request<ArticleAnalysis>('POST', '/articles/analyze', { body, signal: mine.signal })
      if (mine.signal.aborted) return
      analysis.value = out
    } catch (e) {
      if (mine.signal.aborted) return
      error.value = e instanceof Error ? e.message : 'Não foi possível analisar o texto.'
    } finally {
      if (controller === mine) loading.value = false
    }
  }

  function schedule(wait: number) {
    clearTimeout(timer)
    timer = setTimeout(run, wait)
  }

  watch(() => JSON.stringify(input()), () => {
    if (enabled()) schedule(delay)
  })
  watch(enabled, (on) => {
    if (on) schedule(0)
    else {
      clearTimeout(timer)
      controller?.abort()
      loading.value = false
    }
  }, { immediate: true })
  onBeforeUnmount(() => {
    clearTimeout(timer)
    controller?.abort()
  })

  return { analysis, loading, error, retry: run }
}
