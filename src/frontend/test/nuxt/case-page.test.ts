import { beforeEach, describe, expect, it } from 'vitest'
import { mountSuspended, registerEndpoint } from '@nuxt/test-utils/runtime'
import { createError } from 'h3'
import CasePage from '~/pages/clientes/[slug].vue'
import { testimonialFactory } from '../fixtures'
import type { Testimonial, TestimonialDetail } from '../../shared/types/api'

const detail = (over: Partial<TestimonialDetail> = {}): TestimonialDetail => ({
  ...testimonialFactory({
    slug: 'acme',
    customer_name: 'Ana Souza',
    role: 'Diretora',
    company: 'Acme',
    quote: 'Mudou nossa rotina comercial.',
    ...over,
  }),
  content: '',
  created_at: '2026-12-10T12:00:00Z',
  updated_at: '2026-12-11T12:00:00Z',
  ...over,
})

let current: TestimonialDetail | null = null
let list: Testimonial[] = []
let detailStatus = 200
let failList = false

registerEndpoint('/api/testimonials/acme', () => {
  if (detailStatus !== 200) throw createError({ statusCode: detailStatus })
  if (!current) throw createError({ statusCode: 404, data: { detail: 'testimonial not found' } })
  return current
})
registerEndpoint('/api/testimonials', () => {
  if (failList) throw createError({ statusCode: 500 })
  return list
})

beforeEach(async () => {
  clearNuxtData()
  await clearError()
  current = detail()
  list = []
  detailStatus = 200
  failList = false
})

const mountCase = () => mountSuspended(CasePage, { route: '/clientes/acme' })

describe('/clientes/[slug]', () => {
  it('cabeçalho: trilha, rótulo, h1 com fallback, nome e cargo', async () => {
    const w = await mountCase()
    expect(w.findAll('.crumbs a').map((a) => [a.text(), a.attributes('href')])).toEqual([
      ['Blog', '/'],
      ['Clientes', '/#clientes'],
    ])
    expect(w.find('.label').text()).toBe('Case de cliente')
    expect(w.findAll('h1')).toHaveLength(1)
    expect(w.find('h1').text()).toBe('Ana Souza · Acme')
    expect(w.find('.author-name').text()).toBe('Ana Souza')
    expect(w.find('.author-role').text()).toBe('Diretora · Acme')
    expect(w.find('.initials').text()).toBe('AS')
    expect(w.findAll('.share')).toHaveLength(1)
  })

  it('com título, ele é o h1; sem empresa o fallback não deixa separador', async () => {
    current = detail({ title: 'Como a Acme dobrou as propostas' })
    expect((await mountCase()).find('h1').text()).toBe('Como a Acme dobrou as propostas')

    clearNuxtData()
    current = detail({ company: '' })
    expect((await mountCase()).find('h1').text()).toBe('Ana Souza')
  })

  it('com foto, mostra a imagem decorativa em vez das iniciais', async () => {
    current = detail({ photo_url: 'https://cdn.example.com/ana.jpg' })
    const w = await mountCase()
    expect(w.find('.byline img').attributes('src')).toBe('https://cdn.example.com/ana.jpg')
    expect(w.find('.initials').exists()).toBe(false)
  })

  it('destaque aparece com número e rótulo; sem destaque, some', async () => {
    current = detail({ highlight: '+38%', highlight_label: 'em conversão' })
    const w = await mountCase()
    expect(w.find('.stat-value').text()).toBe('+38%')
    expect(w.find('.stat-label').text()).toBe('em conversão')

    clearNuxtData()
    current = detail({ highlight: '' })
    expect((await mountCase()).find('.stat').exists()).toBe(false)
  })

  it('a citação vira pull-quote', async () => {
    const w = await mountCase()
    expect(w.find('.pull blockquote').text()).toBe('Mudou nossa rotina comercial.')
  })

  it('com história: corpo, sumário e CTA na lateral', async () => {
    current = detail({ has_story: true, content: 'Intro.\n\n## Antes\n\nTexto.\n\n## Depois\n\nMais.' })
    const w = await mountCase()
    expect(w.find('.layout .prose h2#antes').text()).toBe('Antes')
    expect(w.findAll('.toc a').map((a) => a.attributes('href'))).toEqual(['#antes', '#depois'])
    expect(w.find('.side .cta-card').exists()).toBe(true)
    expect(w.find('.quote-only-cta').exists()).toBe(false)
  })

  it('só citação: sem corpo nem sumário, CTA abaixo da citação', async () => {
    const w = await mountCase()
    expect(w.find('.layout').exists()).toBe(false)
    expect(w.find('.toc').exists()).toBe(false)
    expect(w.find('.quote-only-cta .cta-card').exists()).toBe(true)
  })

  it('capa só quando existe', async () => {
    expect((await mountCase()).find('.cover-wrap').exists()).toBe(false)

    clearNuxtData()
    current = detail({ cover_image_url: 'https://cdn.example.com/capa.webp' })
    const w = await mountCase()
    expect(w.find('.cover-wrap img').attributes('src')).toBe('https://cdn.example.com/capa.webp')
  })

  it('"Outros clientes": até 3, sem o atual', async () => {
    list = [
      testimonialFactory({ slug: 'acme', customer_name: 'Ana' }),
      ...['b', 'c', 'd', 'e'].map((s) => testimonialFactory({ slug: s, customer_name: s.toUpperCase() })),
    ]
    const w = await mountCase()
    expect(w.findAll('.others .testimonial-card .name').map((n) => n.text())).toEqual(['B', 'C', 'D'])
    expect(w.findAll('.others .testimonial-card a').map((a) => a.attributes('href'))).toEqual([
      '/clientes/b',
      '/clientes/c',
      '/clientes/d',
    ])
  })

  it('"Outros clientes" some quando só existe o atual ou a lista falha', async () => {
    list = [testimonialFactory({ slug: 'acme' })]
    expect((await mountCase()).find('.others').exists()).toBe(false)

    clearNuxtData()
    failList = true
    const w = await mountCase()
    expect(w.find('h1').exists()).toBe(true)
    expect(w.find('.others').exists()).toBe(false)
  })

  it('SEO: título, descrição truncada, Open Graph, canonical e JSON-LD Article', async () => {
    current = detail({ quote: 'x'.repeat(300), cover_image_url: 'https://cdn.example.com/capa.webp' })
    await mountCase()
    await new Promise((r) => setTimeout(r, 0))

    const meta = (sel: string) => document.head.querySelector(sel)?.getAttribute('content')
    expect(document.title).toBe('Ana Souza · Acme')
    expect(meta('meta[name="description"]')!.length).toBeLessThanOrEqual(155)
    expect(meta('meta[name="description"]')).toMatch(/…$/)
    expect(meta('meta[property="og:type"]')).toBe('article')
    expect(meta('meta[property="og:image"]')).toBe('https://cdn.example.com/capa.webp')
    expect(document.head.querySelector('link[rel="canonical"]')?.getAttribute('href')).toMatch(/\/clientes\/acme$/)

    const ld = JSON.parse(document.head.querySelector('script[type="application/ld+json"]')!.textContent!)
    expect(ld).toMatchObject({
      '@type': 'Article',
      headline: 'Ana Souza · Acme',
      about: { '@type': 'Organization', name: 'Acme' },
      author: { name: 'Grupo Enriquecedor' },
    })
    expect(ld).not.toHaveProperty('itemReviewed')
  })

  it('sem capa, og:image cai na imagem padrão absoluta, com dimensões e alt', async () => {
    await mountCase()
    await new Promise((r) => setTimeout(r, 0))
    const meta = (p: string) => document.head.querySelector(`meta[property="${p}"]`)?.getAttribute('content')
    expect(meta('og:image')).toBe('http://localhost:3000/og-default.jpg')
    expect(meta('og:image:width')).toBe('1200')
    expect(meta('og:image:height')).toBe('630')
    expect(meta('og:image:alt')).toBe('Blog Grupo Enriquecedor')
  })

  it('SEO: canonical/og:url usam blogUrl, breadcrumb e alternate markdown', async () => {
    await mountCase()
    await new Promise((r) => setTimeout(r, 0))
    const head = document.head
    expect(head.querySelector('link[rel="canonical"]')?.getAttribute('href')).toBe('http://localhost:3000/clientes/acme')
    expect(head.querySelector('meta[property="og:url"]')?.getAttribute('content')).toBe('http://localhost:3000/clientes/acme')
    const alt = head.querySelector('link[rel="alternate"][type="text/markdown"]')
    expect(alt?.getAttribute('href')).toBe('http://localhost:3000/clientes/acme.md')
    const lds = [...head.querySelectorAll('script[type="application/ld+json"]')].map((n) => JSON.parse(n.textContent!))
    const crumbs = lds.find((l) => l['@type'] === 'BreadcrumbList')
    expect(crumbs.itemListElement.map((i: { name: string }) => i.name)).toEqual(['Blog', 'Clientes', 'Ana Souza · Acme'])
  })

  it('inexistente vira 404', async () => {
    current = null
    const w = await mountCase().catch(() => null)
    expect(useError().value).toMatchObject({ statusCode: 404, statusMessage: 'Depoimento não encontrado', fatal: true })
    expect(w?.find('h1').exists() ?? false).toBe(false)
  })

  it('falha do backend vira erro com o status dele', async () => {
    detailStatus = 502
    await mountCase().catch(() => null)
    expect(useError().value).toMatchObject({ statusCode: 502, statusMessage: 'Não foi possível carregar o depoimento' })
  })
})
