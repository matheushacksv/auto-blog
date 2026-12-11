import { beforeEach, describe, expect, it, vi } from 'vitest'
import { mountSuspended, registerEndpoint } from '@nuxt/test-utils/runtime'
import { createError, getQuery } from 'h3'
import HomePage from '~/pages/index.vue'
import { articleFactory, categoryFactory, testimonialFactory } from '../fixtures'
import type { ArticleListItem, Category, Testimonial } from '../../shared/types/api'

const vendas = categoryFactory({ id: 1, name: 'Vendas', slug: 'vendas' })
const gestao = categoryFactory({ id: 2, name: 'Gestão', slug: 'gestao' })

let categories: Category[] = []
let published: ArticleListItem[] = []
let failLatest = false
let failCategory: string | null = null
let testimonials: Testimonial[] = []
let failTestimonials = false

registerEndpoint('/api/categories', () => categories)
registerEndpoint('/api/testimonials', () => {
  if (failTestimonials) throw createError({ statusCode: 500 })
  return testimonials
})
registerEndpoint('/api/articles', (event) => {
  const { category } = getQuery(event)
  if (!category && failLatest) throw createError({ statusCode: 502 })
  if (category && category === failCategory) throw createError({ statusCode: 500 })
  const items = category ? published.filter((a) => a.category?.slug === category) : published
  return { items: items.slice(0, 12), count: items.length }
})

type Wrapper = Awaited<ReturnType<typeof mountSuspended>>
const text = (w: Wrapper, sel: string): string[] => w.findAll(sel).map((e: { text(): string }) => e.text())

beforeEach(() => {
  clearNuxtData()
  categories = [vendas, gestao]
  published = []
  failLatest = false
  failCategory = null
  testimonials = []
  failTestimonials = false
})

const seed = () => {
  published = [
    articleFactory({ title: 'Destaque', slug: 'destaque', category: vendas }),
    articleFactory({ title: 'Recente 1', slug: 'r1', category: gestao }),
    articleFactory({ title: 'Recente 2', slug: 'r2', category: vendas }),
    ...Array.from({ length: 4 }, (_, i) => articleFactory({ title: `Vendas ${i}`, slug: `v${i}`, category: vendas })),
    articleFactory({ title: 'Gestão 0', slug: 'g0', category: gestao }),
  ]
}

describe('home', () => {
  it('destaque, recentes com CTA e uma seção por categoria, sem repetir artigo', async () => {
    seed()
    const w = await mountSuspended(HomePage, { route: '/' })

    expect(w.find('h1.sr-only').text()).toBe('Blog do Grupo Enriquecedor')
    expect(w.find('.featured h2').text()).toBe('Destaque')
    expect(text(w, '.recent .article-card .title')).toEqual(['Recente 1', 'Recente 2'])
    expect(w.find('.recent aside#analise').exists()).toBe(true)

    expect(text(w, '.category-section > .head h2')).toEqual(['Vendas', 'Gestão'])
    const [secVendas, secGestao] = w.findAll('.category-section')
    expect(secVendas!.findAll('.article-card .title').map((e) => e.text())).toEqual(['Vendas 0', 'Vendas 1'])
    expect(secVendas!.findAll('.compact h3').map((e) => e.text())).toEqual(['Vendas 2', 'Vendas 3'])
    expect(secGestao!.findAll('.article-card .title').map((e) => e.text())).toEqual(['Gestão 0'])

    const allTitles = [...text(w, '.featured h2'), ...text(w, '.article-card .title'), ...text(w, '.compact h3')]
    expect(new Set(allTitles).size).toBe(allTitles.length)
    expect(w.find('.all a').attributes('href')).toBe('/artigos')
  })

  it('todo artigo tem imagem: capa real ou ilustração', async () => {
    seed()
    published[0] = { ...published[0]!, cover_image_url: 'https://cdn.example.com/destaque.webp' }
    const w = await mountSuspended(HomePage, { route: '/' })

    expect(w.find('.featured .cover img').attributes('src')).toBe('https://cdn.example.com/destaque.webp')
    const cards = w.findAll('.article-card, .compact')
    expect(cards.length).toBeGreaterThan(0)
    for (const card of cards) expect(card.find('.cover img, .cover svg.art').exists()).toBe(true)
  })

  it('categoria sem artigo inédito não vira seção', async () => {
    published = [
      articleFactory({ slug: 'a', category: vendas }),
      articleFactory({ slug: 'b', category: gestao }),
      articleFactory({ slug: 'c', category: vendas }),
    ]
    const w = await mountSuspended(HomePage, { route: '/' })
    expect(w.findAll('.category-section')).toHaveLength(0)
  })

  it('uma categoria falhando some sem derrubar a home', async () => {
    seed()
    failCategory = 'vendas'
    const w = await mountSuspended(HomePage, { route: '/' })
    expect(w.find('.featured').exists()).toBe(true)
    expect(text(w, '.category-section > .head h2')).toEqual(['Gestão'])
  })

  it('sem artigos publicados', async () => {
    const w = await mountSuspended(HomePage, { route: '/' })
    expect(w.find('.featured').exists()).toBe(false)
    expect(w.find('.state').text()).toContain('Ainda não há artigos publicados.')
  })

  it('erro nos recentes mostra aviso e tenta de novo', async () => {
    seed()
    failLatest = true
    const w = await mountSuspended(HomePage, { route: '/' })
    const alert = w.find('.state[role="alert"]')
    expect(alert.text()).toContain('Não foi possível carregar os artigos agora.')

    failLatest = false
    await alert.find('button').trigger('click')
    await vi.waitFor(() => expect(w.find('.featured h2').exists()).toBe(true))
    expect(w.find('[role="alert"]').exists()).toBe(false)
    expect(w.find('.featured h2').text()).toBe('Destaque')
  })

  describe('depoimentos', () => {
    it('aparecem depois dos recentes e antes das categorias', async () => {
      seed()
      testimonials = [testimonialFactory({ customer_name: 'Ana' }), testimonialFactory({ customer_name: 'Bruno' })]
      const w = await mountSuspended(HomePage, { route: '/' })

      expect(text(w, '.testimonial-card .name')).toEqual(['Ana', 'Bruno'])
      const order = w
        .findAll('.recent, .proofs, .category-section')
        .map((e) => (e.classes().includes('recent') ? 'recent' : e.classes().includes('proofs') ? 'proofs' : 'category'))
      expect(order).toEqual(['recent', 'proofs', 'category', 'category'])
    })

    it('lista vazia: a seção não é renderizada', async () => {
      seed()
      const w = await mountSuspended(HomePage, { route: '/' })
      expect(w.find('.proofs').exists()).toBe(false)
      expect(w.text()).not.toContain('Clientes')
      expect(w.find('.featured').exists()).toBe(true)
    })

    it('endpoint com erro: sem seção e a home segue de pé', async () => {
      seed()
      testimonials = [testimonialFactory()]
      failTestimonials = true
      const w = await mountSuspended(HomePage, { route: '/' })
      expect(w.find('.proofs').exists()).toBe(false)
      expect(w.find('[role="alert"]').exists()).toBe(false)
      expect(w.find('.featured h2').text()).toBe('Destaque')
      expect(text(w, '.category-section > .head h2')).toEqual(['Vendas', 'Gestão'])
    })
  })

  it('SEO: canonical do blogUrl e JSON-LD WebSite + Organization', async () => {
    await mountSuspended(HomePage, { route: '/' })
    await new Promise((r) => setTimeout(r, 0))
    expect(document.head.querySelector('link[rel="canonical"]')?.getAttribute('href')).toBe('http://localhost:3000/')
    const ld = JSON.parse(document.head.querySelector('script[type="application/ld+json"]')!.textContent!)
    const site = ld.find((l: { '@type': string }) => l['@type'] === 'WebSite')
    const org = ld.find((l: { '@type': string }) => l['@type'] === 'Organization')
    expect(site).toMatchObject({ url: 'http://localhost:3000/', inLanguage: 'pt-BR' })
    expect(org).toMatchObject({
      name: 'Grupo Enriquecedor',
      logo: 'http://localhost:3000/logo-completo.webp',
      sameAs: ['https://www.instagram.com/ohenriquecedor/'],
    })
  })
})
