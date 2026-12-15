import type { H3Event } from 'h3'
import type { AuthorSitemapItem } from '../../shared/types/personas'
import type {
  ArticleDetail,
  ArticleListItem,
  Category,
  Paginated,
  Testimonial,
  TestimonialDetail,
} from '../../shared/types/api'
import { upstreamUrl } from './upstream'

// Teto defensivo: backend com contagem absurda não deve prender o handler em loop.
const MAX_PAGES = 100
const DETAIL_CONCURRENCY = 8

/** Leitura da API pública do Django direto (sem passar pelo proxy HTTP do próprio Nitro). */
export function backend(event: H3Event) {
  const { apiBase, public: pub } = useRuntimeConfig(event)
  const get = <T>(path: string, query?: Record<string, string | number>) =>
    $fetch<T>(upstreamUrl(apiBase, path), { query })

  async function allArticles(): Promise<ArticleListItem[]> {
    const items: ArticleListItem[] = []
    for (let page = 1; page <= MAX_PAGES; page++) {
      const r = await get<Paginated<ArticleListItem>>('/api/articles', { page })
      items.push(...r.items)
      if (!r.items.length || items.length >= r.count) break
    }
    return items
  }

  /** `null` quando o item some entre a listagem e o detalhe (despublicado): o chamador pula. */
  async function mapLimited<T, R>(list: T[], fn: (x: T) => Promise<R | null>): Promise<R[]> {
    const out: R[] = []
    for (let i = 0; i < list.length; i += DETAIL_CONCURRENCY) {
      const chunk = await Promise.all(list.slice(i, i + DETAIL_CONCURRENCY).map((x) => fn(x).catch(() => null)))
      out.push(...chunk.filter((x): x is Awaited<R> => x !== null))
    }
    return out
  }

  return {
    blogUrl: String(pub.blogUrl),
    get,
    allArticles,
    categories: () => get<Category[]>('/api/categories'),
    /** Personas com artigo publicado; backend sem o endpoint (404) = sem autores. */
    authors: () => get<AuthorSitemapItem[]>('/api/authors').catch(() => [] as AuthorSitemapItem[]),
    testimonials: () => get<Testimonial[]>('/api/testimonials'),
    article: (slug: string) => get<ArticleDetail>(`/api/articles/${encodeURIComponent(slug)}`),
    testimonial: (slug: string) => get<TestimonialDetail>(`/api/testimonials/${encodeURIComponent(slug)}`),
    articleDetails: (list: ArticleListItem[]) =>
      mapLimited(list, (a) => get<ArticleDetail>(`/api/articles/${encodeURIComponent(a.slug)}`)),
    testimonialDetails: (list: Testimonial[]) =>
      mapLimited(list, (t) => get<TestimonialDetail>(`/api/testimonials/${encodeURIComponent(t.slug)}`)),
  }
}

/** Falha de rede/5xx do Django vira 502 limpo; o cache do Nitro não guarda respostas de erro. */
export function upstreamFailure(e: unknown) {
  if (e && typeof e === 'object' && 'statusCode' in e && (e as { statusCode: number }).statusCode === 404) {
    return createError({ statusCode: 404, statusMessage: 'Not Found' })
  }
  return createError({ statusCode: 502, statusMessage: 'Backend indisponível' })
}
