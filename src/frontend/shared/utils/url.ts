/**
 * URL absoluta a partir da base canônica do blog (NUXT_PUBLIC_BLOG_URL).
 * Vem da config, nunca do request: atrás de proxy/CDN o Host recebido pode
 * ser o interno (http://web:3000) e canonical/sitemap apontariam para lá.
 */
export function joinBlogUrl(base: string, path = '/'): string {
  const root = String(base).trim().replace(/\/+$/, '')
  if (/^https?:\/\//i.test(path)) return path
  return `${root}${path.startsWith('/') ? '' : '/'}${path}`
}

/** Caminho público da página de uma persona. */
export const authorPath = (slug: string) => `/autores/${encodeURIComponent(slug)}`
