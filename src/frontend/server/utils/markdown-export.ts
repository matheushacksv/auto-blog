import { joinBlogUrl } from '../../shared/utils/url'
import type { ArticleDetail, ArticleListItem, Category, Testimonial, TestimonialDetail } from '../../shared/types/api'

/** String YAML segura: JSON é um subconjunto válido de YAML (escapa aspas e quebras de linha). */
const yamlStr = (v: string) => JSON.stringify(v)

function frontMatter(fields: [string, string | string[] | null | undefined][]): string {
  const lines: string[] = []
  for (const [key, value] of fields) {
    if (Array.isArray(value)) {
      if (value.length) lines.push(`${key}:`, ...value.map((v) => `  - ${yamlStr(v)}`))
    } else if (value) {
      lines.push(`${key}: ${yamlStr(value)}`)
    }
  }
  return `---\n${lines.join('\n')}\n---\n`
}

const oneLine = (s: string | null | undefined) => (s ?? '').replace(/\s+/g, ' ').trim()

export const articleUrl = (blogUrl: string, slug: string) => joinBlogUrl(blogUrl, `/artigos/${slug}`)
export const caseUrl = (blogUrl: string, slug: string) => joinBlogUrl(blogUrl, `/clientes/${slug}`)
export const caseTitle = (t: Pick<Testimonial, 'title' | 'customer_name' | 'company'>) =>
  t.title || `${t.customer_name}${t.company ? ` · ${t.company}` : ''}`

const articleSources = (a: ArticleDetail) => (a.sources ?? []).filter((u) => /^https?:\/\//i.test(u))

function sourcesMarkdown(a: ArticleDetail): string {
  const sources = articleSources(a)
  return sources.length ? `## Fontes\n\n${sources.map((url) => `- ${url}`).join('\n')}` : ''
}

/** Artigo em Markdown puro para agentes: front matter + título + resumo + corpo + fontes. */
export function articleMarkdown(blogUrl: string, a: ArticleDetail): string {
  const body = [`# ${a.title}`, oneLine(a.excerpt) && `> ${oneLine(a.excerpt)}`, a.content.trim(), sourcesMarkdown(a)].filter(Boolean)
  return (
    frontMatter([
      ['title', a.title],
      ['url', articleUrl(blogUrl, a.slug)],
      ['published_at', a.published_at],
      ['updated_at', a.updated_at],
      ['author', a.author?.name],
      ['category', a.category?.name],
      ['tags', a.tags.map((t) => t.name)],
      // Só http(s): o agente guarda fontes cruas, e `javascript:` não é fonte.
      ['sources', articleSources(a)],
    ]) +
    `\n${body.join('\n\n')}\n`
  )
}

/** Case de cliente em Markdown: a citação abre o texto e a história (opcional) vem depois. */
export function testimonialMarkdown(blogUrl: string, t: TestimonialDetail): string {
  const quote = oneLine(t.quote)
  const body = [
    `# ${caseTitle(t)}`,
    quote && `> ${quote}`,
    t.highlight && `**${t.highlight}**${t.highlight_label ? ` ${t.highlight_label}` : ''}`,
    t.content.trim(),
  ].filter(Boolean)
  return (
    frontMatter([
      ['title', caseTitle(t)],
      ['url', caseUrl(blogUrl, t.slug)],
      ['published_at', t.published_at],
      ['updated_at', t.updated_at],
      ['customer', t.customer_name],
      ['role', t.role],
      ['company', t.company],
    ]) +
    `\n${body.join('\n\n')}\n`
  )
}

export interface LlmsData {
  articles: ArticleListItem[]
  testimonials: Testimonial[]
  categories: Category[]
}

/** /llms.txt no formato do llmstxt.org: H1, resumo em blockquote, texto e seções de links. */
export function buildLlmsTxt(blogUrl: string, d: LlmsData): string {
  const u = (p: string) => joinBlogUrl(blogUrl, p)
  const link = (title: string, url: string, note?: string) => `- [${oneLine(title)}](${url})${oneLine(note) ? `: ${oneLine(note)}` : ''}`
  const lines = [
    '# Blog Grupo Enriquecedor',
    '',
    '> Artigos e cases sobre processo comercial, gestão de times de vendas e conversão de oportunidades, do Grupo Enriquecedor.',
    '',
    'O blog publica artigos práticos em português do Brasil sobre como estruturar o processo comercial, cobrar e desenvolver vendedores e converter mais oportunidades, além de cases de clientes. Todo conteúdo tem versão em Markdown (acrescente `.md` à URL ou envie `Accept: text/markdown`). Ao citar, use o título e a URL canônica do artigo e mencione o Grupo Enriquecedor como fonte.',
    '',
    '## Artigos',
    '',
    ...d.articles.map((a) => link(a.title, `${articleUrl(blogUrl, a.slug)}.md`, a.excerpt)),
    '',
    '## Cases de clientes',
    '',
    ...d.testimonials.map((t) => link(caseTitle(t), `${caseUrl(blogUrl, t.slug)}.md`, t.quote)),
    '',
    '## Categorias',
    '',
    ...d.categories.map((c) => link(c.name, u(`/artigos?categoria=${encodeURIComponent(c.slug)}`), c.description)),
    '',
    '## API',
    '',
    link('Lista de artigos', u('/api/articles'), 'JSON paginado (12 por página): `?page=N` e `?category=slug`; resposta `{items, count}`'),
    link('Artigo', u('/api/articles/{slug}'), 'JSON com o conteúdo em Markdown, fontes e datas'),
    link('Categorias', u('/api/categories'), 'JSON com todas as categorias'),
    link('Cases de clientes', u('/api/testimonials'), 'JSON com a lista completa (sem paginação); `/api/testimonials/{slug}` traz o conteúdo'),
    '',
    '## Optional',
    '',
    link('Todo o conteúdo em um arquivo', u('/llms-full.txt'), 'artigos e cases concatenados em Markdown'),
    link('Feed RSS', u('/feed.xml'), 'últimos 20 artigos'),
    '',
  ]
  return lines.join('\n')
}

/** /llms-full.txt: cada item começa com título + URL canônica e é separado por `---`. */
export function buildLlmsFull(blogUrl: string, articles: ArticleDetail[], cases: TestimonialDetail[]): string {
  const blocks = [
    ...articles.map((a) =>
      [`# ${a.title}`, `URL: ${articleUrl(blogUrl, a.slug)}`, a.content.trim(), sourcesMarkdown(a)].filter(Boolean).join('\n\n'),
    ),
    ...cases.map((t) =>
      [`# ${caseTitle(t)}`, `URL: ${caseUrl(blogUrl, t.slug)}`, oneLine(t.quote) && `> ${oneLine(t.quote)}`, t.content.trim()]
        .filter(Boolean)
        .join('\n\n'),
    ),
  ]
  return `${blocks.join('\n\n---\n\n')}\n`
}
