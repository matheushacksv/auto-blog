import { joinBlogUrl } from '../../shared/utils/url'
import { w3cDate, xmlEscape } from './xml'

export interface SitemapEntry {
  path: string
  lastmod?: string | null
}

/** sitemap.xml; `path` relativo ao blog, que vira absoluto com a base da config. */
export function buildSitemap(blogUrl: string, entries: SitemapEntry[]): string {
  const urls = entries.map((e) => {
    const lastmod = w3cDate(e.lastmod)
    return `  <url>\n    <loc>${xmlEscape(joinBlogUrl(blogUrl, e.path))}</loc>${lastmod ? `\n    <lastmod>${lastmod}</lastmod>` : ''}\n  </url>`
  })
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.join('\n')}\n</urlset>\n`
}
