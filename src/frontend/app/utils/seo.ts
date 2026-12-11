export interface Crumb {
  name: string
  url: string
}

/** BreadcrumbList do schema.org; `url` já absoluta. */
export function breadcrumbList(crumbs: Crumb[]) {
  return {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: crumbs.map((c, i) => ({ '@type': 'ListItem', position: i + 1, name: c.name, item: c.url })),
  }
}

/** Palavras do texto em Markdown, sem a pontuação da sintaxe (para `wordCount`). */
export function wordCount(markdown: string | null | undefined): number {
  const text = (markdown ?? '').replace(/[#>*_`|~[\]()!-]+/g, ' ')
  return text.split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length
}

/** Query do canonical da listagem: página 1 não leva `pagina` (é a mesma página de /artigos). */
export function listingPath(category?: string, page = 1): string {
  const q = new URLSearchParams()
  if (category) q.set('categoria', category)
  if (page > 1) q.set('pagina', String(page))
  const s = q.toString()
  return s ? `/artigos?${s}` : '/artigos'
}
