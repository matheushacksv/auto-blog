import { beforeEach, describe, expect, it } from 'vitest'
import { mountSuspended, registerEndpoint } from '@nuxt/test-utils/runtime'
import { createError, getQuery } from 'h3'
import AuthorPage from '~/pages/autores/[slug].vue'
import ArticlePage from '~/pages/artigos/[slug].vue'
import ArticleView from '~/components/ArticleView.vue'
import { articleFactory, categoryFactory } from '../fixtures'
import type { ArticleDetail, ArticleListItem } from '../../shared/types/api'
import type { PublicAuthor } from '../../shared/types/personas'

const ana: PublicAuthor = {
  id: 7,
  name: 'Ana Paula',
  slug: 'ana-paula',
  role: 'Consultora de vendas',
  bio: 'Trabalha com processo comercial há dez anos.',
  avatar_url: 'https://cdn.test/ana.webp',
  avatar_focus: { x: 10, y: 60, zoom: 1.5 },
  linkedin_url: 'https://www.linkedin.com/in/ana',
}
let author: PublicAuthor | null = ana
let authorStatus = 404
let articles: ArticleListItem[] = []
let count = 0
const queries: Record<string, unknown>[] = []

registerEndpoint('/api/authors/ana-paula', () => {
  if (!author) throw createError({ statusCode: authorStatus })
  return author
})
registerEndpoint('/api/articles', (event) => {
  queries.push(getQuery(event))
  return { items: articles, count }
})

const personaAuthor = { id: 7, name: 'Ana Paula', slug: 'ana-paula', role: 'Consultora de vendas', avatar_url: 'https://cdn.test/ana.webp', avatar_focus: { x: 30, y: 20, zoom: 2 }, bio: '', kind: 'persona' as const }
const detail = (over: Partial<ArticleDetail> = {}): ArticleDetail => ({
  ...articleFactory({ slug: 'follow-up', title: 'Follow-up', category: categoryFactory({ name: 'Vendas', slug: 'vendas' }) }),
  content: 'Texto.',
  meta_description: 'Descrição.',
  sources: [],
  created_at: '2026-12-10T12:00:00Z',
  updated_at: '2026-12-11T12:00:00Z',
  ...over,
})
const headJsonLd = () => [...document.head.querySelectorAll('script[type="application/ld+json"]')].map((n) => JSON.parse(n.textContent!))

beforeEach(async () => {
  clearNuxtData()
  await clearError()
  author = ana
  authorStatus = 404
  articles = [articleFactory({ title: 'Primeiro' }), articleFactory({ title: 'Segundo' })]
  count = 2
  queries.length = 0
})

describe('byline do artigo', () => {
  const mountView = (article: ArticleDetail) =>
    mountSuspended(ArticleView, { props: { article, pageUrl: 'https://blog.test/artigos/follow-up' }, route: '/artigos/follow-up' })

  it('persona: foto circular, nome com link para a página do autor e cargo', async () => {
    const w = await mountView(detail({ author: personaAuthor }))
    const img = w.find('.byline .author-avatar img')
    expect(img.attributes('src')).toBe('https://cdn.test/ana.webp')
    expect(img.attributes('alt')).toBe('')
    const style = img.attributes('style')!
    expect(style).toContain('object-position: 30% 20%')
    expect(style).toContain('scale(2)')
    expect(style).toContain('transform-origin: 30% 20%')
    const link = w.find('.author-name a')
    expect(link.text()).toBe('Ana Paula')
    expect(link.attributes('href')).toBe('/autores/ana-paula')
    expect(w.find('.author-name').text()).toBe('Por Ana Paula, Consultora de vendas')
  })

  it('usuário (ou backend antigo): iniciais, sem link e sem cargo', async () => {
    for (const a of [{ id: 1, name: 'Equipe GE', kind: 'user' as const, slug: null, role: '', avatar_url: null, bio: '' }, { id: 1, name: 'Equipe GE' }]) {
      const w = await mountView(detail({ author: a }))
      expect(w.find('.byline img').exists()).toBe(false)
      expect(w.find('.author-avatar').text()).toBe('EG')
      expect(w.find('.author-name a').exists()).toBe(false)
      expect(w.find('.author-name').text()).toBe('Por Equipe GE')
    }
  })

  it('foto que falha ao carregar volta para as iniciais', async () => {
    const w = await mountView(detail({ author: personaAuthor }))
    await w.find('.author-avatar img').trigger('error')
    expect(w.find('.author-avatar img').exists()).toBe(false)
    expect(w.find('.author-avatar').text()).toBe('AP')
  })
})

describe('JSON-LD do artigo', () => {
  registerEndpoint('/api/articles/follow-up', () => detail({ author: personaAuthor }))
  registerEndpoint('/api/articles/follow-up/related', () => [])

  it('author vira Person com url da página do autor e image', async () => {
    await mountSuspended(ArticlePage, { route: '/artigos/follow-up' })
    await new Promise((r) => setTimeout(r, 0))
    const post = headJsonLd().find((d) => d['@type'] === 'BlogPosting')!
    expect(post.author).toEqual({
      '@type': 'Person',
      name: 'Ana Paula',
      url: 'http://localhost:3000/autores/ana-paula',
      image: 'https://cdn.test/ana.webp',
      jobTitle: 'Consultora de vendas',
    })
  })
})

describe('/autores/[slug]', () => {
  it('mostra avatar grande, nome, cargo, bio e LinkedIn', async () => {
    const w = await mountSuspended(AuthorPage, { route: '/autores/ana-paula' })
    expect(w.find('h1').text()).toBe('Ana Paula')
    expect(w.find('.role').text()).toBe('Consultora de vendas')
    expect(w.find('.bio').text()).toContain('dez anos')
    const img = w.find('.author-avatar img')
    expect(img.attributes('src')).toBe('https://cdn.test/ana.webp')
    expect(img.attributes('style')).toContain('object-position: 10% 60%')
    expect(img.attributes('style')).toContain('scale(1.5)')
    const li = w.find('a.linkedin')
    expect(li.attributes('href')).toBe('https://www.linkedin.com/in/ana')
    expect(li.attributes('rel')).toContain('noopener')
  })

  it('lista os artigos do autor (filtro author) com ArticleCard', async () => {
    const w = await mountSuspended(AuthorPage, { route: '/autores/ana-paula' })
    expect(queries.at(-1)).toMatchObject({ author: 'ana-paula' })
    expect(w.findAll('.article-card').map((c) => c.find('.title').text())).toEqual(['Primeiro', 'Segundo'])
  })

  it('sem LinkedIn, bio ou cargo não mostra esses blocos', async () => {
    author = { ...ana, linkedin_url: null, bio: '', role: '' }
    const w = await mountSuspended(AuthorPage, { route: '/autores/ana-paula' })
    expect(w.find('a.linkedin').exists()).toBe(false)
    expect(w.find('.bio').exists()).toBe(false)
    expect(w.find('.role').exists()).toBe(false)
  })

  it('sem artigos mostra o estado vazio', async () => {
    articles = []
    count = 0
    const w = await mountSuspended(AuthorPage, { route: '/autores/ana-paula' })
    expect(w.text()).toContain('Ainda não há artigos publicados por este autor.')
  })

  it('pagina com ?pagina= e links que preservam o caminho do autor', async () => {
    count = 30
    const w = await mountSuspended(AuthorPage, { route: '/autores/ana-paula?pagina=2' })
    expect(queries.at(-1)).toMatchObject({ author: 'ana-paula', page: '2' })
    expect(w.find('a[rel="prev"]').attributes('href')).toBe('/autores/ana-paula')
    expect(w.find('a[rel="next"]').attributes('href')).toBe('/autores/ana-paula?pagina=3')
  })

  it('SEO: título, descrição, canonical e ProfilePage com Person', async () => {
    await mountSuspended(AuthorPage, { route: '/autores/ana-paula' })
    await new Promise((r) => setTimeout(r, 0))
    expect(document.title).toContain('Ana Paula, Consultora de vendas')
    expect(document.head.querySelector('meta[name="description"]')!.getAttribute('content')).toBe(ana.bio)
    expect(document.head.querySelector('link[rel="canonical"]')!.getAttribute('href')).toBe('http://localhost:3000/autores/ana-paula')
    const profile = headJsonLd().find((d) => d['@type'] === 'ProfilePage')!
    expect(profile.mainEntity).toMatchObject({
      '@type': 'Person',
      name: 'Ana Paula',
      jobTitle: 'Consultora de vendas',
      image: 'https://cdn.test/ana.webp',
      sameAs: ['https://www.linkedin.com/in/ana'],
    })
  })

  it('persona inativa ou inexistente (404) vira erro 404', async () => {
    author = null
    const w = await mountSuspended(AuthorPage, { route: '/autores/ana-paula' }).catch(() => null)
    expect(useError().value).toMatchObject({ statusCode: 404, statusMessage: 'Autor não encontrado', fatal: true })
    expect(w?.find('h1').exists() ?? false).toBe(false)
  })
})
