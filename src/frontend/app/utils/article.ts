import type { ArticleListItem } from '~~/shared/types/api'

export interface SourceLink {
  url: string
  host: string
}

/** Fontes do agente como links seguros: só http(s), sem repetir, com o domínio legível. */
export function sourceLinks(sources: unknown): SourceLink[] {
  if (!Array.isArray(sources)) return []
  const seen = new Set<string>()
  const links: SourceLink[] = []
  for (const raw of sources) {
    if (typeof raw !== 'string') continue
    let url: URL
    try {
      url = new URL(raw.trim())
    } catch {
      continue
    }
    if (url.protocol !== 'http:' && url.protocol !== 'https:') continue
    if (seen.has(url.href)) continue
    seen.add(url.href)
    links.push({ url: url.href, host: url.hostname.replace(/^www\./, '') })
  }
  return links
}

/**
 * "Leia também": primeiro os relacionados por similaridade (embeddings);
 * enquanto eles não existem, completa com os da mesma categoria. Nunca o
 * próprio artigo, nunca repetido.
 */
export function pickRelated(
  slug: string,
  related: ArticleListItem[],
  fallback: ArticleListItem[],
  limit = 3,
): ArticleListItem[] {
  const seen = new Set([slug])
  const picked: ArticleListItem[] = []
  for (const a of [...related, ...fallback]) {
    if (picked.length >= limit) break
    if (seen.has(a.slug)) continue
    seen.add(a.slug)
    picked.push(a)
  }
  return picked
}

/** JSON para <script type="application/ld+json">: `<` escapado para o texto não fechar a tag. */
export function jsonLd(data: unknown): string {
  return JSON.stringify(data).replace(/</g, '\\u003c')
}

/** "Equipe Grupo Enriquecedor" -> "EG"; para o avatar do autor. */
export function initials(name: string | null | undefined): string {
  const parts = (name ?? '').trim().split(/\s+/).filter(Boolean)
  if (!parts.length) return '?'
  const first = parts[0]![0]!
  const second = parts.length > 1 ? parts[1]![0]! : ''
  return (first + second).toUpperCase()
}

const normalize = (s: string) =>
  s
    .replace(/[#>*_`[\]()|-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase()

/**
 * Linha fina abaixo do título. `meta_description` é escrita para isso; o
 * `excerpt` automático é só o começo do texto, e repeti-lo logo acima do
 * primeiro parágrafo faz a pessoa ler a mesma coisa duas vezes.
 */
export function articleLead(article: { meta_description?: string | null; excerpt?: string | null; content?: string | null }): string {
  const meta = article.meta_description?.trim()
  if (meta) return meta
  const excerpt = article.excerpt?.trim() ?? ''
  if (!excerpt) return ''
  const probe = normalize(excerpt.replace(/…$/, '')).slice(0, 80)
  return normalize(article.content ?? '').startsWith(probe) ? '' : excerpt
}
