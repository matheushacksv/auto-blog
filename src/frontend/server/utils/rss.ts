import { joinBlogUrl } from '../../shared/utils/url'
import type { ArticleListItem } from '../../shared/types/api'
import { rfc822, xmlEscape } from './xml'

export const FEED_TITLE = 'Blog Grupo Enriquecedor'
export const FEED_DESCRIPTION =
  'Artigos práticos sobre processo comercial, gestão de times de vendas e conversão de oportunidades.'

/**
 * RSS 2.0 com atom:self. Só escape de entidades, sem CDATA: `]]>` num texto
 * não tem como quebrar o documento.
 */
export function buildRss(blogUrl: string, articles: ArticleListItem[]): string {
  const items = articles.map((a) => {
    const link = joinBlogUrl(blogUrl, `/artigos/${a.slug}`)
    const pub = rfc822(a.published_at)
    return [
      '    <item>',
      `      <title>${xmlEscape(a.title)}</title>`,
      `      <link>${xmlEscape(link)}</link>`,
      `      <guid isPermaLink="true">${xmlEscape(link)}</guid>`,
      pub && `      <pubDate>${pub}</pubDate>`,
      a.excerpt && `      <description>${xmlEscape(a.excerpt)}</description>`,
      a.category && `      <category>${xmlEscape(a.category.name)}</category>`,
      '    </item>',
    ]
      .filter(Boolean)
      .join('\n')
  })
  const newest = rfc822(articles.find((a) => a.published_at)?.published_at)
  const lines = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">',
    '  <channel>',
    `    <title>${xmlEscape(FEED_TITLE)}</title>`,
    `    <link>${xmlEscape(joinBlogUrl(blogUrl, '/'))}</link>`,
    `    <description>${xmlEscape(FEED_DESCRIPTION)}</description>`,
    '    <language>pt-BR</language>',
    newest && `    <lastBuildDate>${newest}</lastBuildDate>`,
    `    <atom:link href="${xmlEscape(joinBlogUrl(blogUrl, '/feed.xml'))}" rel="self" type="application/rss+xml" />`,
    ...items,
    '  </channel>',
    '</rss>',
  ]
  return `${lines.filter(Boolean).join('\n')}\n`
}
