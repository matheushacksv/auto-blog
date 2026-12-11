import type { ArticleListItem, Paginated } from '../../shared/types/api'

const FEED_SIZE = 20

export default defineCachedEventHandler(
  async (event) => {
    const api = backend(event)
    // A API pagina de 12 em 12 (já do mais recente ao mais antigo): busca
    // páginas até completar o feed ou acabarem os artigos.
    const items: ArticleListItem[] = []
    try {
      for (let page = 1; items.length < FEED_SIZE; page++) {
        const r = await api.get<Paginated<ArticleListItem>>('/api/articles', { page })
        items.push(...r.items)
        if (!r.items.length || items.length >= r.count) break
      }
    } catch (e) {
      throw upstreamFailure(e)
    }
    setResponseHeader(event, 'content-type', 'application/rss+xml; charset=utf-8')
    return buildRss(api.blogUrl, items.slice(0, FEED_SIZE))
  },
  { maxAge: 3600 },
)
