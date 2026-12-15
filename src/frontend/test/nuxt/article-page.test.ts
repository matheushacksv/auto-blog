import { beforeEach, describe, expect, it } from 'vitest'
import { mountSuspended, registerEndpoint } from '@nuxt/test-utils/runtime'
import { createError, getQuery } from 'h3'
import ArticlePage from '~/pages/artigos/[slug].vue'
import ErrorPage from '~/error.vue'
import { articleFactory, categoryFactory } from '../fixtures'
import type { ArticleDetail, ArticleListItem } from '../../shared/types/api'

const vendas = categoryFactory({ name: 'Vendas', slug: 'vendas' })

const detail = (over: Partial<ArticleDetail> = {}): ArticleDetail => ({
  ...articleFactory({ slug: 'follow-up', title: 'Follow-up que funciona', category: vendas }),
  content: 'Primeiro parágrafo do texto.\n\n## Quando fazer\n\nTexto.\n\n## Quantas vezes\n\nMais texto.',
  meta_description: 'Quantas tentativas fazer antes de desistir de um lead.',
  sources: ['https://www.example.com/estudo', 'javascript:alert(1)'],
  created_at: '2026-12-10T12:00:00Z',
  updated_at: '2026-12-11T12:00:00Z',
  tags: [{ id: 1, name: 'Follow-up', slug: 'follow-up' }],
  ...over,
})

let articles: Record<string, ArticleDetail> = {}
let similar: ArticleListItem[] = []
let byCategory: ArticleListItem[] = []
let latest: ArticleListItem[] = []
let detailStatus = 200

registerEndpoint('/api/categories', () => [vendas])
// registerEndpoint só casa caminho exato (sem :slug).
registerEndpoint('/api/articles/follow-up', () => {
  if (detailStatus !== 200) throw createError({ statusCode: detailStatus })
  const a = articles['follow-up']
  if (!a) throw createError({ statusCode: 404, data: { detail: 'article not found' } })
  return a
})
registerEndpoint('/api/articles/follow-up/related', () => similar)
registerEndpoint('/api/articles', (event) => {
  const { category } = getQuery(event)
  const items = category ? byCategory : latest
  return { items, count: items.length }
})

beforeEach(async () => {
  clearNuxtData()
  await clearError()
  articles = { 'follow-up': detail() }
  similar = []
  byCategory = []
  latest = []
  detailStatus = 200
})

const mountArticle = () => mountSuspended(ArticlePage, { route: '/artigos/follow-up' })
const headJsonLd = () =>
  [...document.head.querySelectorAll('script[type="application/ld+json"]')].map((node) => JSON.parse(node.textContent!))

describe('/artigos/[slug]', () => {
  it('cabeçalho: trilha, título, linha fina, autor, meta e compartilhar', async () => {
    const w = await mountArticle()
    const crumbs = w.findAll('.crumbs a')
    expect(crumbs.map((a) => [a.text(), a.attributes('href')])).toEqual([
      ['Blog', '/'],
      ['Vendas', '/artigos?categoria=vendas'],
    ])
    expect(w.findAll('h1')).toHaveLength(1)
    expect(w.find('h1').text()).toBe('Follow-up que funciona')
    expect(w.find('.lead').text()).toBe('Quantas tentativas fazer antes de desistir de um lead.')
    expect(w.find('.author-name').text()).toBe('Por Equipe')
    expect(w.find('.author-avatar').text()).toBe('E')
    expect(w.find('.byline').text()).toContain('4 min de leitura')
    expect(w.findAll('.share')).toHaveLength(2)
  })

  it('capa: imagem real com prioridade ou ilustração', async () => {
    articles['follow-up'] = detail({ cover_image_url: 'https://cdn.example.com/capa.webp' })
    const w = await mountArticle()
    const img = w.find('.cover-wrap img')
    expect(img.attributes('src')).toBe('https://cdn.example.com/capa.webp')
    expect(img.attributes('fetchpriority')).toBe('high')

    clearNuxtData()
    articles['follow-up'] = detail({ cover_image_url: null })
    const sem = await mountArticle()
    expect(sem.find('.cover-wrap svg.art').exists()).toBe(true)
  })

  it('corpo renderizado com sumário dos h2', async () => {
    const w = await mountArticle()
    expect(w.find('.prose h2#quando-fazer').text()).toBe('Quando fazer')
    expect(w.findAll('.toc a').map((a) => a.attributes('href'))).toEqual(['#quando-fazer', '#quantas-vezes'])
  })

  it('tags e fontes (só as seguras)', async () => {
    const w = await mountArticle()
    expect(w.findAll('.tags li').map((l) => l.text())).toEqual(['Follow-up'])
    expect(w.findAll('.sources a').map((a) => a.attributes('href'))).toEqual(['https://www.example.com/estudo'])
  })

  it('sem tags e sem fontes, os blocos somem', async () => {
    articles['follow-up'] = detail({ tags: [], sources: [] })
    const w = await mountArticle()
    expect(w.find('.tags').exists()).toBe(false)
    expect(w.find('.sources').exists()).toBe(false)
  })

  it('sem meta_description, não repete o começo do texto como linha fina', async () => {
    articles['follow-up'] = detail({ meta_description: '', excerpt: 'Primeiro parágrafo do texto.' })
    const w = await mountArticle()
    expect(w.find('.lead').exists()).toBe(false)
  })

  it('"Leia também": similares primeiro, completa com a categoria, sem o próprio artigo', async () => {
    similar = [articleFactory({ slug: 'sim-1', title: 'Similar' })]
    byCategory = [
      articleFactory({ slug: 'follow-up' }),
      articleFactory({ slug: 'cat-1', title: 'Da categoria 1' }),
      articleFactory({ slug: 'cat-2', title: 'Da categoria 2' }),
    ]
    const w = await mountArticle()
    expect(w.findAll('.related .title').map((t) => t.text())).toEqual(['Similar', 'Da categoria 1', 'Da categoria 2'])
  })

  it('"Leia também": categoria curta completa com os mais recentes', async () => {
    byCategory = [articleFactory({ slug: 'cat-1', title: 'Cat' })]
    latest = [articleFactory({ slug: 'follow-up' }), articleFactory({ slug: 'novo', title: 'Novo' }), articleFactory({ slug: 'cat-1' })]
    const w = await mountArticle()
    expect(w.findAll('.related .title').map((t) => t.text())).toEqual(['Cat', 'Novo'])
  })

  it('sem nenhum relacionado, a seção some', async () => {
    const w = await mountArticle()
    expect(w.find('.related').exists()).toBe(false)
  })

  it('SEO: título, descrição, Open Graph, canonical e JSON-LD', async () => {
    articles['follow-up'] = detail({ cover_image_url: 'https://cdn.example.com/capa.webp' })
    await mountArticle()
    await new Promise((r) => setTimeout(r, 0))

    const meta = (sel: string) => document.head.querySelector(sel)?.getAttribute('content')
    // O sufixo " · Blog Grupo Enriquecedor" vem do titleTemplate do app.vue, fora deste teste.
    expect(document.title).toBe('Follow-up que funciona')
    expect(meta('meta[name="description"]')).toBe('Quantas tentativas fazer antes de desistir de um lead.')
    expect(meta('meta[property="og:type"]')).toBe('article')
    expect(meta('meta[property="og:image"]')).toBe('https://cdn.example.com/capa.webp')
    expect(meta('meta[name="twitter:card"]')).toBe('summary_large_image')
    expect(meta('meta[property="article:section"]')).toBe('Vendas')
    expect(document.head.querySelector('link[rel="canonical"]')?.getAttribute('href')).toMatch(/\/artigos\/follow-up$/)

    const ld = JSON.parse(document.head.querySelector('script[type="application/ld+json"]')!.textContent!)
    expect(ld).toMatchObject({
      '@type': 'BlogPosting',
      headline: 'Follow-up que funciona',
      image: 'https://cdn.example.com/capa.webp',
      articleSection: 'Vendas',
      keywords: 'Follow-up',
    })
  })

  it('SEO: canonical e og:url do blogUrl, BlogPosting completo, breadcrumb e alternate markdown', async () => {
    articles['follow-up'] = detail({ sources: ['https://www.example.com/estudo', 'https://ibge.gov.br/pesquisa'] })
    await mountArticle()
    await new Promise((r) => setTimeout(r, 0))
    const head = document.head
    expect(head.querySelector('link[rel="canonical"]')?.getAttribute('href')).toBe('http://localhost:3000/artigos/follow-up')
    expect(head.querySelector('meta[property="og:url"]')?.getAttribute('content')).toBe('http://localhost:3000/artigos/follow-up')
    expect(head.querySelector('meta[property="og:image"]')?.getAttribute('content')).toBe('http://localhost:3000/og-default.jpg')
    expect(head.querySelector('link[rel="alternate"][type="text/markdown"]')?.getAttribute('href')).toBe(
      'http://localhost:3000/artigos/follow-up.md',
    )

    const lds = [...head.querySelectorAll('script[type="application/ld+json"]')].map((n) => JSON.parse(n.textContent!))
    const post = lds.find((l) => l['@type'] === 'BlogPosting')
    expect(post).toMatchObject({
      url: 'http://localhost:3000/artigos/follow-up',
      inLanguage: 'pt-BR',
      publisher: { logo: { '@type': 'ImageObject', url: 'http://localhost:3000/logo-completo.webp' } },
      citation: ['https://www.example.com/estudo', 'https://ibge.gov.br/pesquisa'],
      isAccessibleForFree: true,
    })
    expect(post.wordCount).toBeGreaterThan(5)
    const crumbs = lds.find((l) => l['@type'] === 'BreadcrumbList')
    expect(crumbs.itemListElement.map((i: { name: string; item: string }) => [i.name, i.item])).toEqual([
      ['Blog', 'http://localhost:3000/'],
      ['Vendas', 'http://localhost:3000/artigos?categoria=vendas'],
      ['Follow-up que funciona', 'http://localhost:3000/artigos/follow-up'],
    ])
  })

  it('exibe Atualizado em e usa refreshed_at no dateModified', async () => {
    articles['follow-up'] = detail({ refreshed_at: '2026-12-14T15:00:00Z', updated_at: '2026-12-11T12:00:00Z' })
    const w = await mountArticle()
    await new Promise((resolve) => setTimeout(resolve, 0))

    expect(w.find('.byline').text()).toContain('Atualizado em 14 de dez. de 2026')
    expect(w.find('[data-testid="refreshed-at"]').attributes('datetime')).toBe('2026-12-14T15:00:00Z')
    const post = headJsonLd().find((ld) => ld['@type'] === 'BlogPosting')
    expect(post.datePublished).toBe('2026-12-11T15:00:00Z')
    expect(post.dateModified).toBe('2026-12-14T15:00:00Z')
    expect(document.head.querySelector('meta[property="article:modified_time"]')?.getAttribute('content')).toBe('2026-12-14T15:00:00Z')
  })

  it.each([
    ['Equipe', 'Person'],
    ['Grupo Enriquecedor', 'Organization'],
  ])('SEO: autor %s usa @type %s', async (name, type) => {
    articles['follow-up'] = detail({ author: { id: 1, name } })
    await mountArticle()
    await new Promise((r) => setTimeout(r, 0))

    const post = headJsonLd().find((ld) => ld['@type'] === 'BlogPosting')
    expect(post.author).toEqual({ '@type': type, name })
  })

  it('SEO: renderiza ld-faq somente quando há perguntas respondidas', async () => {
    await mountArticle()
    await new Promise((r) => setTimeout(r, 0))
    expect(headJsonLd().find((ld) => ld['@type'] === 'FAQPage')).toBeUndefined()

    clearNuxtData()
    articles['follow-up'] = detail({
      content: [
        'Texto do artigo.',
        '## Perguntas Frequentes',
        '### Como funciona?',
        'Resposta **curta** com [fonte](https://example.com).',
        '### Sem resposta?',
      ].join('\n\n'),
    })
    await mountArticle()
    await new Promise((r) => setTimeout(r, 0))

    const faq = headJsonLd().find((ld) => ld['@type'] === 'FAQPage')
    expect(faq).toEqual({
      '@context': 'https://schema.org',
      '@type': 'FAQPage',
      mainEntity: [
        {
          '@type': 'Question',
          name: 'Como funciona?',
          acceptedAnswer: { '@type': 'Answer', text: 'Resposta curta com fonte.' },
        },
      ],
    })
  })

  // O erro do setup vai para o estado global do Nuxt, que é o que troca a tela pela error.vue.
  it('artigo inexistente vira 404', async () => {
    articles = {}
    const w = await mountArticle().catch(() => null)
    expect(useError().value).toMatchObject({ statusCode: 404, statusMessage: 'Artigo não encontrado', fatal: true })
    expect(w?.find('h1').exists() ?? false).toBe(false)
  })

  it('falha do backend vira erro com o status dele', async () => {
    detailStatus = 502
    await mountArticle().catch(() => null)
    expect(useError().value).toMatchObject({ statusCode: 502, statusMessage: 'Não foi possível carregar o artigo' })
  })
})

describe('página de erro', () => {
  it('404 explica e oferece saídas', async () => {
    const w = await mountSuspended(ErrorPage, { props: { error: createError({ statusCode: 404 }) as never } })
    expect(w.find('.label').text()).toBe('Erro 404')
    expect(w.find('h1').text()).toBe('Esse conteúdo não está aqui.')
    expect(w.find('.actions a').attributes('href')).toBe('/artigos')
  })

  it('outros erros', async () => {
    const w = await mountSuspended(ErrorPage, { props: { error: createError({ statusCode: 500 }) as never } })
    expect(w.find('.label').text()).toBe('Erro 500')
    expect(w.find('h1').text()).toBe('Algo deu errado do nosso lado.')
  })
})
