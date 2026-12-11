import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { mountSuspended, registerEndpoint } from '@nuxt/test-utils/runtime'
import { flushPromises } from '@vue/test-utils'
import { readBody, setResponseStatus } from 'h3'
import CategoriesPage from '~/pages/admin/categorias.vue'
import MediaPage from '~/pages/admin/midia.vue'
import type { Media } from '~~/shared/types/content'
import { apiError, byLabel, FakeXHR, installFakeXHR, pickFile } from './_admin'

// ---------- categorias ----------
let cats = [
  { id: 1, name: 'Vendas', slug: 'vendas', description: 'Tudo de vendas', article_count: 3 },
  { id: 2, name: 'Marketing', slug: 'marketing', description: '', article_count: 0 },
]
const catCalls: { method: string; path: string; body?: unknown }[] = []
let catError: ReturnType<typeof apiError> | null = null
registerEndpoint('/admin-api/categories', {
  handler: async (event) => {
    if (event.method === 'POST') {
      const body = await readBody(event)
      catCalls.push({ method: 'POST', path: '/categories', body })
      if (catError) throw catError
      cats = [...cats, { id: 9, name: body.name, slug: 'nova', description: body.description, article_count: 0 }]
      setResponseStatus(event, 201)
      return cats.at(-1)
    }
    return cats
  },
})
registerEndpoint('/admin-api/categories/vendas', {
  handler: async (event) => {
    if (event.method === 'PATCH') {
      catCalls.push({ method: 'PATCH', path: '/categories/vendas', body: await readBody(event) })
      if (catError) throw catError
      return cats[0]
    }
    catCalls.push({ method: 'DELETE', path: '/categories/vendas' })
    cats = cats.filter((c) => c.slug !== 'vendas')
    setResponseStatus(event, 204)
    return null
  },
})

// ---------- mídia ----------
const media = (id: number): Media => ({ id, url: `https://cdn.test/${id}.webp`, width: 800, height: 600, size: 204800, content_type: 'image/webp', original_name: `foto-${id}.png`, created_at: '2026-12-10T15:00:00Z' })
let mediaItems: Media[] = [media(1), media(2)]
let mediaCount = 2
const mediaDeleted: string[] = []
registerEndpoint('/admin-api/media', () => {
  // GET só: o POST do upload passa pelo XHR falso.
  return { items: mediaItems, count: mediaCount }
})
registerEndpoint('/admin-api/media/1', {
  handler: (event) => {
    mediaDeleted.push(event.method)
    mediaItems = mediaItems.filter((m) => m.id !== 1)
    setResponseStatus(event, 204)
    return null
  },
})
registerEndpoint('/admin-api/media/2', () => { throw apiError(404, { detail: 'media not found' }) })

const path = () => useRouter().currentRoute.value.fullPath
const mounted: { unmount: () => void }[] = []
async function mnt(...[component, options]: Parameters<typeof mountSuspended>) {
  const w = await mountSuspended(component, { ...options, attachTo: document.body } as never)
  mounted.push(w)
  return w
}
afterEach(() => mounted.splice(0).forEach((w) => w.unmount()))
const toasts = () => (useState('adminToasts').value as { kind: string; message: string }[]).map((t) => t.message)
beforeAll(() => {
  useRouter().addRoute({ path: '/admin/:rest(.*)*', component: { render: () => null } })
})
beforeEach(() => {
  clearNuxtData()
  useState('adminUser').value = { id: 1, email: 'a@b.c', name: 'Ana', is_staff: true }
  useState('adminToasts').value = []
  catCalls.length = 0
  catError = null
  cats = [
    { id: 1, name: 'Vendas', slug: 'vendas', description: 'Tudo de vendas', article_count: 3 },
    { id: 2, name: 'Marketing', slug: 'marketing', description: '', article_count: 0 },
  ]
  mediaItems = [media(1), media(2)]
  mediaCount = 2
  mediaDeleted.length = 0
  installFakeXHR()
})

describe('categorias', () => {
  it('lista nome, slug, descrição e contagem de artigos', async () => {
    const w = await mnt(CategoriesPage, { route: '/admin/categorias' })
    await flushPromises()
    const rows = w.findAll('tbody tr')
    expect(rows).toHaveLength(2)
    expect(rows[0]!.text()).toContain('Vendas')
    expect(rows[0]!.text()).toContain('vendas')
    expect(rows[0]!.text()).toContain('Tudo de vendas')
    expect(rows[0]!.findAll('td')[3]!.text()).toBe('3')
  })

  it('cria pelo formulário e recarrega a lista', async () => {
    const w = await mnt(CategoriesPage, { route: '/admin/categorias' })
    await flushPromises()
    await byLabel(w, 'Nome').setValue(' Atendimento ')
    await byLabel(w, 'Descrição').setValue('Pós-venda')
    await w.find('form').trigger('submit')
    await vi.waitFor(() => expect(catCalls).toEqual([{ method: 'POST', path: '/categories', body: { name: 'Atendimento', description: 'Pós-venda' } }]))
    await vi.waitFor(() => expect(w.findAll('tbody tr')).toHaveLength(3))
    expect((byLabel(w, 'Nome').element as HTMLInputElement).value).toBe('')
    expect(toasts()).toContain('Categoria criada.')
  })

  it('nome vazio: erro local; nome repetido (409) pinta o campo nome', async () => {
    const w = await mnt(CategoriesPage, { route: '/admin/categorias' })
    await flushPromises()
    await w.find('form').trigger('submit')
    await flushPromises()
    expect(catCalls).toHaveLength(0)
    expect(w.text()).toContain('Informe o nome.')
    catError = apiError(409, { detail: 'category already exists', code: 'name_conflict', field: 'name' })
    await byLabel(w, 'Nome').setValue('Vendas')
    await w.find('form').trigger('submit')
    await vi.waitFor(() => expect(w.text()).toContain('Já existe um registro com este nome.'))
  })

  it('edita: preenche o formulário e envia PATCH só com o que mudou', async () => {
    const w = await mnt(CategoriesPage, { route: '/admin/categorias' })
    await flushPromises()
    await w.find('button[aria-label="Editar Vendas"]').trigger('click')
    expect((byLabel(w, 'Nome').element as HTMLInputElement).value).toBe('Vendas')
    expect(w.text()).toContain('Editar “Vendas”')
    await byLabel(w, 'Descrição').setValue('Nova descrição')
    await w.find('form').trigger('submit')
    await vi.waitFor(() => expect(catCalls).toEqual([{ method: 'PATCH', path: '/categories/vendas', body: { description: 'Nova descrição' } }]))
    await vi.waitFor(() => expect(w.text()).not.toContain('Editar “Vendas”'))
  })

  it('excluir explica que os artigos ficam sem categoria e só apaga ao confirmar', async () => {
    const w = await mnt(CategoriesPage, { route: '/admin/categorias' })
    await flushPromises()
    await w.find('button[aria-label="Excluir Vendas"]').trigger('click')
    const dialog = w.find('dialog')
    expect(dialog.text()).toContain('Os 3 artigos dela ficam sem categoria; nenhum é apagado.')
    expect(catCalls).toHaveLength(0)
    await dialog.find('.btn-danger').trigger('click')
    await vi.waitFor(() => expect(catCalls).toEqual([{ method: 'DELETE', path: '/categories/vendas' }]))
    await vi.waitFor(() => expect(w.findAll('tbody tr')).toHaveLength(1))
  })
})

describe('mídia', () => {
  it('mostra miniaturas com dimensões, tamanho e data', async () => {
    const w = await mnt(MediaPage, { route: '/admin/midia' })
    await flushPromises()
    const items = w.findAll('.grid .item')
    expect(items).toHaveLength(2)
    expect(items[0]!.find('img').attributes('src')).toBe('https://cdn.test/1.webp')
    expect(items[0]!.find('.d').text()).toBe('800×600 · 200 KB · 10/12/2026')
    expect(items[0]!.find('.n').text()).toBe('foto-1.png')
  })

  it('Copiar URL e Copiar Markdown usam a área de transferência', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } })
    const w = await mnt(MediaPage, { route: '/admin/midia' })
    await flushPromises()
    await w.find('button[aria-label="Copiar URL de foto-1.png"]').trigger('click')
    await w.find('button[aria-label="Copiar Markdown de foto-1.png"]').trigger('click')
    await flushPromises()
    expect(writeText).toHaveBeenNthCalledWith(1, 'https://cdn.test/1.webp')
    expect(writeText).toHaveBeenNthCalledWith(2, '![foto 1](https://cdn.test/1.webp)')
    expect(toasts()).toEqual(expect.arrayContaining(['URL copiado.', 'Markdown copiado.']))
  })

  it('envia vários arquivos, mostra erro individual e recarrega a grade', async () => {
    const w = await mnt(MediaPage, { route: '/admin/midia' })
    await flushPromises()
    const input = w.find('input[type="file"]')
    Object.defineProperty(input.element, 'files', {
      value: [new File(['a'], 'a.png', { type: 'image/png' }), new File(['b'], 'b.pdf', { type: 'application/pdf' }), new File(['c'], 'c.jpg', { type: 'image/jpeg' })],
      configurable: true,
    })
    mediaItems = [media(3), ...mediaItems]
    await input.trigger('change')
    await vi.waitFor(() => expect(w.findAll('.queue li:not(.q-clear)')).toHaveLength(3))
    await vi.waitFor(() => expect(w.findAll('.q-ok')).toHaveLength(2))
    expect(FakeXHR.sent.map((s) => s.file?.name)).toEqual(['a.png', 'c.jpg'])
    expect(w.find('.q-err').text()).toContain('Formato não aceito')
    await vi.waitFor(() => expect(w.findAll('.grid .item')).toHaveLength(3))
  })

  it('erro do servidor no envio aparece no item da fila', async () => {
    FakeXHR.result = () => ({ status: 413, body: { detail: 'muito grande' } })
    const w = await mnt(MediaPage, { route: '/admin/midia' })
    await flushPromises()
    await pickFile(w.find('input[type="file"]'), new File(['a'], 'a.png', { type: 'image/png' }))
    await vi.waitFor(() => expect(w.find('.q-err').text()).toContain('muito grande'))
  })

  it('arrastar e soltar envia', async () => {
    const w = await mnt(MediaPage, { route: '/admin/midia' })
    await flushPromises()
    const file = new File(['a'], 'drop.png', { type: 'image/png' })
    await w.find('.drop').trigger('drop', { dataTransfer: { files: [file] } })
    await vi.waitFor(() => expect(FakeXHR.sent.map((s) => s.file?.name)).toEqual(['drop.png']))
  })

  it('excluir avisa que conteúdo com a URL vai quebrar e só apaga ao confirmar', async () => {
    const w = await mnt(MediaPage, { route: '/admin/midia' })
    await flushPromises()
    await w.find('button[aria-label="Excluir foto-1.png"]').trigger('click')
    const dialog = w.find('dialog')
    expect(dialog.text()).toContain('imagem quebrada')
    expect(mediaDeleted).toHaveLength(0)
    await dialog.find('.btn-danger').trigger('click')
    await vi.waitFor(() => expect(mediaDeleted).toEqual(['DELETE']))
    await vi.waitFor(() => expect(w.findAll('.grid .item')).toHaveLength(1))
    expect(toasts()).toContain('Imagem excluída.')
  })

  it('falha ao excluir vira toast e mantém a imagem', async () => {
    const w = await mnt(MediaPage, { route: '/admin/midia' })
    await flushPromises()
    await w.find('button[aria-label="Excluir foto-2.png"]').trigger('click')
    await w.find('dialog .btn-danger').trigger('click')
    await vi.waitFor(() => expect(toasts()).toContain('media not found'))
    expect(w.findAll('.grid .item')).toHaveLength(2)
  })

  it('24 por página: 50 itens = 3 páginas; página vem da URL', async () => {
    mediaCount = 50
    const w = await mnt(MediaPage, { route: '/admin/midia' })
    await flushPromises()
    expect(w.findAll('nav[aria-label="Paginação"] button').filter((b) => /^Página \d+$/.test(b.attributes('aria-label')!))).toHaveLength(3)
    await w.find('button[aria-label="Página 2"]').trigger('click')
    await vi.waitFor(() => expect(path()).toBe('/admin/midia?page=2'))
  })

  it('vazio mostra convite para enviar', async () => {
    mediaItems = []
    mediaCount = 0
    const w = await mnt(MediaPage, { route: '/admin/midia' })
    await flushPromises()
    expect(w.text()).toContain('Nenhuma imagem ainda')
  })
})
