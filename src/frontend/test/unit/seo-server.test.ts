import { describe, expect, it } from 'vitest'
import { rfc822, w3cDate, xmlEscape } from '../../server/utils/xml'
import { buildSitemap } from '../../server/utils/sitemap'
import { buildRss } from '../../server/utils/rss'
import { prefersMarkdown } from '../../server/utils/accept'
import { AI_CRAWLERS, buildRobots } from '../../server/utils/robots'
import {
  articleMarkdown,
  buildLlmsFull,
  buildLlmsTxt,
  testimonialMarkdown,
} from '../../server/utils/markdown-export'
import { joinBlogUrl } from '../../shared/utils/url'
import { articleFactory, categoryFactory, testimonialFactory } from '../fixtures'
import type { ArticleDetail, TestimonialDetail } from '../../shared/types/api'

const BASE = 'https://blog.example.com'

const detail = (over: Partial<ArticleDetail> = {}): ArticleDetail => ({
  ...articleFactory({ slug: 'meu-artigo', title: 'Meu "artigo" & cia', excerpt: 'Resumo.' }),
  content: '## Seção\n\nTexto.',
  meta_description: '',
  sources: ['https://fonte.example.com/a', 'javascript:alert(1)'],
  created_at: '2026-12-10T10:00:00Z',
  updated_at: '2026-12-11T10:00:00Z',
  ...over,
})

describe('joinBlogUrl', () => {
  it('une base e caminho sem barras duplicadas', () => {
    expect(joinBlogUrl('http://x.com/', '/a')).toBe('http://x.com/a')
    expect(joinBlogUrl('http://x.com', 'a')).toBe('http://x.com/a')
    expect(joinBlogUrl('http://x.com//', '/')).toBe('http://x.com/')
    expect(joinBlogUrl('http://x.com', 'https://outra.com/i.jpg')).toBe('https://outra.com/i.jpg')
  })
})

describe('xml', () => {
  it('escapa & < > " \' e remove controle', () => {
    expect(xmlEscape(`a & b < c > d "e" 'f'\u0001`)).toBe('a &amp; b &lt; c &gt; d &quot;e&quot; &apos;f&apos;')
    expect(xmlEscape(null)).toBe('')
  })
  it('datas', () => {
    expect(rfc822('2026-12-11T15:00:00Z')).toBe('Fri, 11 Dec 2026 15:00:00 GMT')
    expect(rfc822(null)).toBe('')
    expect(rfc822('lixo')).toBe('')
    expect(w3cDate('2026-12-11T15:00:00Z')).toBe('2026-12-11T15:00:00.000Z')
    expect(w3cDate('lixo')).toBe('')
  })
})

describe('sitemap', () => {
  it('urls absolutas, lastmod opcional e escape', () => {
    const xml = buildSitemap(`${BASE}/`, [
      { path: '/' },
      { path: '/artigos?categoria=a&b' },
      { path: '/artigos/x', lastmod: '2026-12-11T15:00:00Z' },
      { path: '/artigos/y', lastmod: null },
    ])
    expect(xml).toContain(`<loc>${BASE}/</loc>`)
    expect(xml).toContain('<loc>https://blog.example.com/artigos?categoria=a&amp;b</loc>')
    expect(xml).toContain('<lastmod>2026-12-11T15:00:00.000Z</lastmod>')
    expect(xml.match(/<lastmod>/g)).toHaveLength(1)
    expect(xml.startsWith('<?xml')).toBe(true)
  })
})

describe('rss', () => {
  it('campos do item, self link e escape (inclusive ]]>)', () => {
    const xml = buildRss(BASE, [
      articleFactory({ slug: 'a', title: 'A <b> ]]> & "x"', excerpt: "it's", published_at: '2026-12-11T15:00:00Z' }),
    ])
    expect(xml).toContain('<title>A &lt;b&gt; ]]&gt; &amp; &quot;x&quot;</title>')
    expect(xml).toContain(`<link>${BASE}/artigos/a</link>`)
    expect(xml).toContain(`<guid isPermaLink="true">${BASE}/artigos/a</guid>`)
    expect(xml).toContain('<pubDate>Fri, 11 Dec 2026 15:00:00 GMT</pubDate>')
    expect(xml).toContain('<description>it&apos;s</description>')
    expect(xml).toContain('<category>Processo comercial</category>')
    expect(xml).toContain(`<atom:link href="${BASE}/feed.xml" rel="self"`)
    expect(xml).not.toContain('CDATA')
  })
  it('sem data, resumo e categoria omite os campos', () => {
    const xml = buildRss(BASE, [articleFactory({ published_at: null, excerpt: '', category: null })])
    expect(xml).not.toMatch(/<pubDate>|<description>Resumo|<category>|<lastBuildDate>/)
    expect(xml).toContain('<item>')
  })
})

describe('Accept', () => {
  it.each([
    ['text/markdown', true],
    ['text/markdown, text/html', true],
    ['text/html, text/markdown', false],
    ['text/markdown;q=0.9, text/html', false],
    ['text/markdown, text/html;q=0.5', true],
    ['text/markdown;q=0', false],
    ['*/*', false],
    ['text/*', false],
    ['text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8', false],
    ['text/markdown, */*;q=0.1', true],
    ['TEXT/Markdown', true],
    ['', false],
    [undefined, false],
    ['text/markdown;q=abc', false],
  ])('%s -> markdown=%s', (accept, expected) => {
    expect(prefersMarkdown(accept)).toBe(expected)
  })
})

describe('robots', () => {
  it('bloqueia /api/, lista os robôs de IA e aponta o sitemap', () => {
    const txt = buildRobots(BASE)
    expect(txt).toMatch(/User-agent: \*\nDisallow: \/api\/\nDisallow: \/admin\/\nDisallow: \/admin-api\/\n/)
    for (const c of AI_CRAWLERS) expect(txt).toContain(`User-agent: ${c.agent}\nAllow: /\nDisallow: /api/\nDisallow: /admin/\nDisallow: /admin-api/`)
    expect(txt.trimEnd().endsWith(`Sitemap: ${BASE}/sitemap.xml`)).toBe(true)
  })
  it('allow=false vira Disallow: /', () => {
    expect(buildRobots(BASE, [{ agent: 'GPTBot', purpose: 'training', allow: false }])).toContain('User-agent: GPTBot\nDisallow: /\n')
  })
})

describe('markdown export', () => {
  it('artigo: front matter com strings escapadas, título, resumo e corpo', () => {
    const md = articleMarkdown(BASE, detail({ tags: [{ id: 1, name: 'Vendas', slug: 'vendas' }] }))
    expect(md.startsWith('---\n')).toBe(true)
    expect(md).toContain('title: "Meu \\"artigo\\" & cia"')
    expect(md).toContain(`url: "${BASE}/artigos/meu-artigo"`)
    expect(md).toContain('published_at: "2026-12-11T15:00:00Z"')
    expect(md).toContain('updated_at: "2026-12-11T10:00:00Z"')
    expect(md).toContain('author: "Equipe"')
    expect(md).toContain('category: "Processo comercial"')
    expect(md).toContain('tags:\n  - "Vendas"')
    expect(md).toContain('sources:\n  - "https://fonte.example.com/a"')
    expect(md).not.toContain('javascript:')
    expect(md).toContain('---\n\n# Meu "artigo" & cia\n\n> Resumo.\n\n## Seção')
    expect(md.trimEnd().endsWith('## Fontes\n\n- https://fonte.example.com/a')).toBe(true)
  })
  it('artigo sem categoria, tags, fontes e resumo omite os campos', () => {
    const md = articleMarkdown(BASE, detail({ category: null, tags: [], sources: [], excerpt: '', published_at: null }))
    expect(md).not.toMatch(/category:|tags:|sources:|published_at:|> |## Fontes/)
  })
  it('case: título com fallback, citação, destaque e história', () => {
    const t: TestimonialDetail = {
      ...testimonialFactory({ slug: 'acme', customer_name: 'Ana', company: 'Acme', quote: 'Linha 1\nlinha 2', highlight: '+38%', highlight_label: 'em conversão' }),
      content: '## Antes\n\nTexto.',
      created_at: '2026-12-10T10:00:00Z',
      updated_at: '2026-12-11T10:00:00Z',
    }
    const md = testimonialMarkdown(BASE, t)
    expect(md).toContain(`url: "${BASE}/clientes/acme"`)
    expect(md).toContain('# Ana · Acme\n\n> Linha 1 linha 2\n\n**+38%** em conversão\n\n## Antes')
    expect(testimonialMarkdown(BASE, { ...t, content: '', highlight: '' }).trimEnd().endsWith('> Linha 1 linha 2')).toBe(true)
  })
})

describe('llms.txt', () => {
  const txt = buildLlmsTxt(BASE, {
    articles: [articleFactory({ slug: 'a', title: 'A', excerpt: 'Resumo\nem duas linhas' })],
    testimonials: [testimonialFactory({ slug: 'acme', title: 'Case Acme', quote: 'Boa.' })],
    categories: [categoryFactory({ name: 'Gestão', slug: 'gestao de equipe', description: '' })],
  })
  it('segue o formato llmstxt.org', () => {
    const lines = txt.split('\n')
    expect(lines[0]).toBe('# Blog Grupo Enriquecedor')
    expect(lines[2]).toMatch(/^> /)
    expect(lines.filter((l) => l.startsWith('## '))).toEqual(['## Artigos', '## Cases de clientes', '## Categorias', '## API', '## Optional'])
  })
  it('bullets com .md, resumo numa linha, categorias e API', () => {
    expect(txt).toContain(`- [A](${BASE}/artigos/a.md): Resumo em duas linhas`)
    expect(txt).toContain(`- [Case Acme](${BASE}/clientes/acme.md): Boa.`)
    expect(txt).toContain(`- [Gestão](${BASE}/artigos?categoria=gestao%20de%20equipe)\n`)
    expect(txt).toContain(`${BASE}/api/articles/{slug}`)
    expect(txt).toContain(`${BASE}/llms-full.txt`)
    expect(txt).toContain(`${BASE}/feed.xml`)
  })
  it('llms-full: título + URL, fontes ao final e separador ---', () => {
    const full = buildLlmsFull(BASE, [detail(), detail({ slug: 'dois', title: 'Dois' })], [])
    expect(full).toContain(`# Meu "artigo" & cia\n\nURL: ${BASE}/artigos/meu-artigo\n\n## Seção`)
    const blocks = full.trimEnd().split('\n\n---\n\n')
    expect(blocks).toHaveLength(2)
    for (const block of blocks) expect(block.endsWith('## Fontes\n\n- https://fonte.example.com/a')).toBe(true)
    expect(buildLlmsFull(BASE, [detail({ sources: [] })], [])).not.toContain('## Fontes')
  })
})
