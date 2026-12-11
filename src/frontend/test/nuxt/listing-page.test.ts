import { beforeEach, describe, expect, it, vi } from 'vitest'
import { mountSuspended, registerEndpoint } from '@nuxt/test-utils/runtime'
import { createError, getQuery } from 'h3'
import ListingPage from '~/pages/artigos/index.vue'
import { articleFactory, categoryFactory } from '../fixtures'
import type { ArticleListItem } from '../../shared/types/api'

const gestao = categoryFactory({ id: 2, name: 'Gestão de equipe', slug: 'gestao-de-equipe', description: 'Como cobrar e desenvolver vendedores.' })
const processo = categoryFactory()

let published: ArticleListItem[] = []
let fail = false
const calls: Record<string, unknown>[] = []

registerEndpoint('/api/categories', () => [gestao, processo])
registerEndpoint('/api/articles', (event) => {
  const query = getQuery(event)
  calls.push(query)
  if (fail) throw createError({ statusCode: 502 })
  const page = Number(query.page ?? 1)
  const filtered = query.category ? published.filter((a) => a.category?.slug === query.category) : published
  return { items: filtered.slice((page - 1) * 12, page * 12), count: filtered.length }
})

type Wrapper = Awaited<ReturnType<typeof mountSuspended>>
const titles = (w: Wrapper): string[] => w.findAll('.grid .title').map((h: { text(): string }) => h.text())

beforeEach(async () => {
  clearNuxtData()
  await clearError()
  published = []
  fail = false
  calls.length = 0
})

describe('/artigos', () => {
  it('lista todos com imagem, categoria e contagem', async () => {
    published = [articleFactory({ title: 'A' }), articleFactory({ title: 'B', category: gestao })]
    const w = await mountSuspended(ListingPage, { route: '/artigos' })

    expect(w.find('h1').text()).toBe('Todos os artigos')
    expect(w.find('.count').text()).toBe('2 artigos')
    expect(titles(w)).toEqual(['A', 'B'])
    expect(w.findAll('.grid h2.title')).toHaveLength(2)
    expect(w.findAll('.grid .label').map((l) => l.text())).toEqual(['Processo comercial', 'Gestão de equipe'])
    expect(w.findAll('.grid .cover')).toHaveLength(2)
  })

  it('filtra por ?categoria e esconde o rótulo repetido', async () => {
    published = [articleFactory({ title: 'Fora' }), articleFactory({ title: 'G1', category: gestao })]
    const w = await mountSuspended(ListingPage, { route: '/artigos?categoria=gestao-de-equipe' })

    expect(calls).toContainEqual(expect.objectContaining({ category: 'gestao-de-equipe', page: '1' }))
    expect(w.find('h1').text()).toBe('Gestão de equipe')
    expect(w.find('.lead').text()).toBe('Como cobrar e desenvolver vendedores.')
    expect(w.find('.count').text()).toBe('1 artigo')
    expect(titles(w)).toEqual(['G1'])
    expect(w.findAll('.grid .label')).toHaveLength(0)
  })

  it('pagina via ?pagina', async () => {
    published = Array.from({ length: 14 }, (_, i) => articleFactory({ title: `A${i}` }))
    const w = await mountSuspended(ListingPage, { route: '/artigos?pagina=2' })
    expect(calls).toContainEqual(expect.objectContaining({ page: '2' }))
    expect(titles(w)).toEqual(['A12', 'A13'])
    expect(w.find('.pagination').text()).toContain('Página 2 de 2')
    expect(w.find('[rel="prev"]').attributes('href')).toBe('/artigos')
  })

  it('SEO: canonical próprio na página 2, título com "Página 2" e breadcrumb com categoria', async () => {
    published = Array.from({ length: 14 }, (_, i) => articleFactory({ title: `A${i}`, category: gestao }))
    await mountSuspended(ListingPage, { route: '/artigos?categoria=gestao-de-equipe&pagina=2' })
    await new Promise((r) => setTimeout(r, 0))
    const head = document.head
    expect(head.querySelector('link[rel="canonical"]')?.getAttribute('href')).toBe(
      'http://localhost:3000/artigos?categoria=gestao-de-equipe&pagina=2',
    )
    expect(document.title).toBe('Gestão de equipe · Página 2')
    expect(head.querySelector('meta[name="description"]')?.getAttribute('content')).toMatch(/ Página 2\.$/)
    const ld = JSON.parse(head.querySelector('script[type="application/ld+json"]')!.textContent!)
    expect(ld['@type']).toBe('BreadcrumbList')
    expect(ld.itemListElement.map((i: { name: string }) => i.name)).toEqual(['Blog', 'Artigos', 'Gestão de equipe'])
  })

  it('SEO: página 1 sem query tem canonical /artigos', async () => {
    await mountSuspended(ListingPage, { route: '/artigos?pagina=1' })
    await new Promise((r) => setTimeout(r, 0))
    expect(document.head.querySelector('link[rel="canonical"]')?.getAttribute('href')).toBe('http://localhost:3000/artigos')
  })

  it('categoria desconhecida vira 404', async () => {
    await mountSuspended(ListingPage, { route: '/artigos?categoria=nao-existe' }).catch(() => null)
    expect(useError().value).toMatchObject({ statusCode: 404, statusMessage: 'Categoria não encontrada', fatal: true })
  })

  it('?pagina inválida cai na 1', async () => {
    await mountSuspended(ListingPage, { route: '/artigos?pagina=abc' })
    expect(calls).toContainEqual(expect.objectContaining({ page: '1' }))
  })

  it('categoria vazia oferece voltar para todos', async () => {
    published = [articleFactory()]
    const w = await mountSuspended(ListingPage, { route: '/artigos?categoria=gestao-de-equipe' })
    expect(w.find('.state').text()).toContain('Ainda não há artigos nesta categoria.')
    expect(w.find('.state a').attributes('href')).toBe('/artigos')
  })

  it('sem artigos', async () => {
    const w = await mountSuspended(ListingPage, { route: '/artigos' })
    expect(w.find('.state').text()).toContain('Ainda não há artigos publicados.')
  })

  it('erro com tentar de novo', async () => {
    fail = true
    const w = await mountSuspended(ListingPage, { route: '/artigos' })
    const alert = w.find('.state[role="alert"]')
    expect(alert.text()).toContain('Não foi possível carregar os artigos agora.')

    fail = false
    published = [articleFactory({ title: 'Voltou' })]
    await alert.find('button').trigger('click')
    await vi.waitFor(() => expect(titles(w)).toEqual(['Voltou']))
  })

  it('termina com a faixa de CTA', async () => {
    const w = await mountSuspended(ListingPage, { route: '/artigos' })
    expect(w.find('section#analise').exists()).toBe(true)
  })
})
