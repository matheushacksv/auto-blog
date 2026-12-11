import { beforeEach, describe, expect, it } from 'vitest'
import { mountSuspended, registerEndpoint } from '@nuxt/test-utils/runtime'
import CategoryBar from '~/components/CategoryBar.vue'
import { categoryFactory } from '../fixtures'

registerEndpoint('/api/categories', () => [
  categoryFactory({ id: 1, name: 'Vendas', slug: 'vendas' }),
  categoryFactory({ id: 2, name: 'Gestão', slug: 'gestao' }),
])

beforeEach(() => clearNuxtData())

const current = (w: Awaited<ReturnType<typeof mountSuspended>>) =>
  w.findAll('[aria-current="page"]').map((a: { text(): string }) => a.text())

describe('CategoryBar', () => {
  it('lista "Todos os artigos" e cada categoria apontando para a listagem', async () => {
    const w = await mountSuspended(CategoryBar, { route: '/' })
    const links = w.findAll('a')
    expect(links.map((a) => a.text())).toEqual(['Todos os artigos', 'Vendas', 'Gestão'])
    expect(links.map((a) => a.attributes('href'))).toEqual(['/artigos', '/artigos?categoria=vendas', '/artigos?categoria=gestao'])
  })

  it('na home nada fica marcado', async () => {
    const w = await mountSuspended(CategoryBar, { route: '/' })
    expect(current(w)).toEqual([])
  })

  it('em /artigos marca "Todos os artigos"', async () => {
    const w = await mountSuspended(CategoryBar, { route: '/artigos' })
    expect(current(w)).toEqual(['Todos os artigos'])
  })

  it('em /artigos?categoria= marca a categoria', async () => {
    const w = await mountSuspended(CategoryBar, { route: '/artigos?categoria=gestao' })
    expect(current(w)).toEqual(['Gestão'])
  })
})
