import { describe, expect, it } from 'vitest'
import { buildHome, listingLink, RECENT_COUNT, SECTION_HIGHLIGHTS, SECTION_MORE } from '../../app/utils/home'
import { articleFactory, categoryFactory } from '../fixtures'

const vendas = categoryFactory({ id: 1, name: 'Vendas', slug: 'vendas' })
const gestao = categoryFactory({ id: 2, name: 'Gestão', slug: 'gestao' })

const many = (n: number, category = vendas, prefix = 'v') =>
  Array.from({ length: n }, (_, i) => articleFactory({ slug: `${prefix}${i}`, category }))

describe('buildHome', () => {
  it('sem artigos: tudo vazio', () => {
    expect(buildHome([], [])).toEqual({ featured: null, recent: [], sections: [] })
  })

  it('primeiro é destaque, os dois seguintes são recentes', () => {
    const latest = many(5)
    const home = buildHome(latest, [])
    expect(home.featured?.slug).toBe('v0')
    expect(home.recent.map((a) => a.slug)).toEqual(['v1', 'v2'])
    expect(home.recent).toHaveLength(RECENT_COUNT)
  })

  it('não repete na seção o que já está no topo', () => {
    const latest = many(3)
    const feed = { category: vendas, items: many(6), count: 6 }
    const [section] = buildHome(latest, [feed]).sections
    const slugs = [...section!.highlights, ...section!.more].map((a) => a.slug)
    expect(slugs).toEqual(['v3', 'v4', 'v5'])
    expect(section!.highlights.map((a) => a.slug)).toEqual(['v3', 'v4'])
    expect(section!.more.map((a) => a.slug)).toEqual(['v5'])
    expect(section!.count).toBe(6)
  })

  it('limita cada seção a destaques + lista compacta', () => {
    const feed = { category: gestao, items: many(20, gestao, 'g'), count: 20 }
    const [section] = buildHome([], [feed]).sections
    expect(section!.highlights).toHaveLength(SECTION_HIGHLIGHTS)
    expect(section!.more).toHaveLength(SECTION_MORE)
  })

  it('remove a seção quando todos os artigos dela já subiram para o topo', () => {
    const latest = many(3)
    const feeds = [
      { category: vendas, items: latest, count: 3 },
      { category: gestao, items: many(1, gestao, 'g'), count: 1 },
    ]
    expect(buildHome(latest, feeds).sections.map((s) => s.category.slug)).toEqual(['gestao'])
  })

  it('um artigo nunca aparece em duas seções', () => {
    const shared = articleFactory({ slug: 'dupla' })
    const feeds = [
      { category: vendas, items: [shared], count: 1 },
      { category: gestao, items: [shared, articleFactory({ slug: 'g1' })], count: 2 },
    ]
    const home = buildHome([], feeds)
    expect(home.sections[0]!.highlights.map((a) => a.slug)).toEqual(['dupla'])
    expect(home.sections[1]!.highlights.map((a) => a.slug)).toEqual(['g1'])
  })
})

describe('listingLink', () => {
  it.each([
    [undefined, 1, { path: '/artigos', query: {} }],
    ['vendas', 1, { path: '/artigos', query: { categoria: 'vendas' } }],
    [undefined, 3, { path: '/artigos', query: { pagina: '3' } }],
    ['vendas', 2, { path: '/artigos', query: { categoria: 'vendas', pagina: '2' } }],
  ])('%s, página %s', (category, page, expected) => {
    expect(listingLink(category, page)).toEqual(expected)
  })
})
