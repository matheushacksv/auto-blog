import type { ArticleListItem, Category } from '~~/shared/types/api'

export interface CategoryFeed {
  category: Category
  items: ArticleListItem[]
  count: number
}

export interface HomeSection {
  category: Category
  /** Os dois primeiros, em card grande. */
  highlights: ArticleListItem[]
  /** O resto, em lista compacta com miniatura. */
  more: ArticleListItem[]
  count: number
}

export interface HomeLayout {
  featured: ArticleListItem | null
  recent: ArticleListItem[]
  sections: HomeSection[]
}

export const RECENT_COUNT = 2
export const SECTION_HIGHLIGHTS = 2
export const SECTION_MORE = 4

/**
 * Monta a home no estilo revista: destaque, recentes e uma seção por
 * categoria. Um artigo aparece uma vez só na página. Se a categoria só tinha
 * artigos que já subiram para o topo, a seção some.
 */
export function buildHome(latest: ArticleListItem[], feeds: CategoryFeed[]): HomeLayout {
  const [featured = null, ...rest] = latest
  const recent = rest.slice(0, RECENT_COUNT)
  const shown = new Set([featured, ...recent].filter(Boolean).map((a) => a!.slug))

  const sections: HomeSection[] = []
  for (const feed of feeds) {
    const fresh = feed.items.filter((a) => !shown.has(a.slug)).slice(0, SECTION_HIGHLIGHTS + SECTION_MORE)
    if (!fresh.length) continue
    for (const a of fresh) shown.add(a.slug)
    sections.push({
      category: feed.category,
      highlights: fresh.slice(0, SECTION_HIGHLIGHTS),
      more: fresh.slice(SECTION_HIGHLIGHTS),
      count: feed.count,
    })
  }
  return { featured, recent, sections }
}

/** Link para a listagem, com ou sem categoria. */
export function listingLink(category?: string, page = 1) {
  const query: Record<string, string> = {}
  if (category) query.categoria = category
  if (page > 1) query.pagina = String(page)
  return { path: '/artigos', query }
}
