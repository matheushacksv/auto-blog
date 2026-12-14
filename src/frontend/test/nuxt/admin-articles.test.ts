import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { mountSuspended, registerEndpoint } from '@nuxt/test-utils/runtime'
import { flushPromises } from '@vue/test-utils'
import { getQuery, readBody, setResponseStatus } from 'h3'
import ArticlesPage from '~/pages/admin/artigos/index.vue'
import ArticleEditPage from '~/pages/admin/artigos/[slug].vue'
import AdminArticleForm from '~/components/admin/AdminArticleForm.vue'
import { articleFactory, categoryFactory } from '../fixtures'
import { apiError, articleDetail, button, byLabel, FakeXHR, installFakeXHR, pickFile } from './_admin'

let listQueries: Record<string, unknown>[] = []
let listItems = () => [
  articleFactory({ title: 'Funil de vendas', slug: 'funil-de-vendas', status: 'published', origin: 'ai' }),
  articleFactory({ title: 'Rascunho X', slug: 'rascunho-x', status: 'draft', origin: 'human', published_at: null, category: null }),
  articleFactory({ title: 'Futuro', slug: 'futuro', status: 'published', published_at: '2099-01-01T12:00:00Z' }),
]
let listCount = 3

registerEndpoint('/admin-api/articles', {
  handler: async (event) => {
    if (event.method === 'POST') {
      const body = (await readBody(event)) as Record<string, unknown>
      posts.push(body)
      if (postError) throw postError
      setResponseStatus(event, 201)
      return articleDetail({ title: String(body.title), slug: String(body.slug ?? 'gerado-pelo-backend'), status: body.status as 'draft' })
    }
    listQueries.push(getQuery(event))
    // Como o backend: `scheduled` = publicado com published_at futuro.
    const items = getQuery(event).status === 'scheduled'
      ? listItems().filter((a) => a.status === 'published' && !!a.published_at && new Date(a.published_at).getTime() > Date.now())
      : listItems()
    return { items, count: getQuery(event).status === 'scheduled' ? items.length : listCount }
  },
})
const posts: Record<string, unknown>[] = []
let postError: ReturnType<typeof apiError> | null = null

const patches: { slug: string; body: Record<string, unknown> }[] = []
let patchError: ReturnType<typeof apiError> | null = null
let deleted: string[] = []
let current = articleDetail()
registerEndpoint('/admin-api/articles/meu-artigo', {
  handler: async (event) => {
    if (event.method === 'PATCH') {
      const body = (await readBody(event)) as Record<string, unknown>
      patches.push({ slug: 'meu-artigo', body })
      if (patchError) throw patchError
      current = { ...current, ...(body as object) } as typeof current
      return current
    }
    if (event.method === 'DELETE') {
      deleted.push('meu-artigo')
      setResponseStatus(event, 204)
      return null
    }
    return current
  },
})
registerEndpoint('/admin-api/articles/nao-existe', () => { throw apiError(404, { detail: 'article not found' }) })

let createdCategories: unknown[] = []
registerEndpoint('/admin-api/categories', {
  handler: async (event) => {
    if (event.method === 'POST') {
      const body = (await readBody(event)) as { name: string }
      createdCategories.push(body)
      setResponseStatus(event, 201)
      return categoryFactory({ id: 99, name: body.name, slug: 'nova' })
    }
    return [{ ...categoryFactory({ id: 1, name: 'Vendas', slug: 'vendas' }), article_count: 2 }, { ...categoryFactory({ id: 2, name: 'Marketing', slug: 'marketing' }), article_count: 0 }]
  },
})
registerEndpoint('/admin-api/tags', () => [{ id: 1, name: 'funil', slug: 'funil' }, { id: 2, name: 'crm', slug: 'crm' }])

const path = () => useRouter().currentRoute.value.fullPath

// Montado no document (o happy-dom só envia <form> conectado) e desmontado ao fim de cada teste,
// para os atalhos de janela (Ctrl+S, beforeunload) de um teste não vazarem para o seguinte.
const mounted: { unmount: () => void }[] = []
async function mnt(...[component, options]: Parameters<typeof mountSuspended>) {
  const w = await mountSuspended(component, { ...options, attachTo: document.body } as never)
  mounted.push(w)
  return w
}
afterEach(() => mounted.splice(0).forEach((w) => w.unmount()))

beforeAll(() => {
  useRouter().addRoute({ path: '/admin/:rest(.*)*', component: { render: () => null } })
})
beforeEach(() => {
  clearNuxtData()
  useState('adminUser').value = { id: 1, email: 'a@b.c', name: 'Ana', is_staff: true }
  listQueries = []
  listCount = 3
  posts.length = 0
  patches.length = 0
  deleted = []
  createdCategories = []
  postError = null
  patchError = null
  current = articleDetail()
  useState('adminToasts').value = []
})

describe('lista de artigos', () => {
  it('mostra título + slug, status (incluindo agendado), origem e categoria', async () => {
    const w = await mnt(ArticlesPage, { route: '/admin/artigos' })
    await flushPromises()
    const rows = w.findAll('tbody tr')
    expect(rows).toHaveLength(3)
    expect(rows[0]!.text()).toContain('Funil de vendas')
    expect(rows[0]!.text()).toContain('/funil-de-vendas')
    expect(rows[0]!.text()).toContain('Publicado')
    expect(rows[0]!.text()).toContain('IA')
    expect(rows[1]!.text()).toContain('Rascunho')
    expect(rows[1]!.text()).toContain('Equipe')
    expect(rows[1]!.text()).toContain('—')
    expect(rows[2]!.text()).toContain('Agendado')
    expect(w.find('a[href="/admin/artigos/novo"]').text()).toContain('Novo artigo')
  })

  it('mostra a coluna Atualizado com a data de edição', async () => {
    const w = await mnt(ArticlesPage, { route: '/admin/artigos' })
    await flushPromises()
    expect(w.findAll('thead th').map((t) => t.text())).toContain('Atualizado')
    expect(w.findAll('tbody tr')[0]!.text()).toContain('10/12/2026')
  })

  it('o seletor de ordem usa o rótulo curto "Última edição"', async () => {
    const w = await mnt(ArticlesPage, { route: '/admin/artigos' })
    await flushPromises()
    const opts = byLabel(w, 'Ordenar por').findAll('option').map((o) => o.text())
    expect(opts).toContain('Última edição')
    expect(opts).not.toContain('Editados recentemente')
  })

  it('pede page_size 20 e a ordenação padrão (editados recentemente)', async () => {
    await mnt(ArticlesPage, { route: '/admin/artigos' })
    await flushPromises()
    expect(listQueries.at(-1)).toMatchObject({ page: '1', page_size: '20', ordering: '-updated_at' })
    expect(listQueries.at(-1)).not.toHaveProperty('status')
  })

  it('o estado vem da URL: filtros iniciais vão para a API', async () => {
    await mnt(ArticlesPage, { route: '/admin/artigos?status=draft&origin=ai&category=vendas&page=2&ordering=title&search=funil' })
    await flushPromises()
    expect(listQueries.at(-1)).toMatchObject({ status: 'draft', origin: 'ai', category: 'vendas', page: '2', ordering: 'title', search: 'funil' })
  })

  it('mudar um filtro atualiza a URL, zera a página e refaz a busca', async () => {
    const w = await mnt(ArticlesPage, { route: '/admin/artigos?page=2' })
    await flushPromises()
    await byLabel(w, 'Status').setValue('review')
    await vi.waitFor(() => expect(listQueries.at(-1)).toMatchObject({ status: 'review', page: '1' }))
    expect(path()).toBe('/admin/artigos?status=review')
    await byLabel(w, 'Origem').setValue('ai')
    await vi.waitFor(() => expect(path()).toContain('origin=ai'))
    await byLabel(w, 'Categoria').setValue('vendas')
    await vi.waitFor(() => expect(path()).toBe('/admin/artigos?status=review&origin=ai&category=vendas'))
  })

  it('busca com debounce: uma requisição depois da pausa', async () => {
    const w = await mnt(ArticlesPage, { route: '/admin/artigos' })
    await flushPromises()
    const before = listQueries.length
    const input = byLabel(w, 'Buscar')
    await input.setValue('f')
    await input.setValue('fu')
    await input.setValue('funil')
    expect(listQueries.length).toBe(before)
    await vi.waitFor(() => expect(listQueries.at(-1)).toMatchObject({ search: 'funil' }))
    expect(listQueries.length).toBe(before + 1)
    expect(path()).toBe('/admin/artigos?search=funil')
  })

  it('paginação: 45 itens = 3 páginas; clicar em 2 pede page=2', async () => {
    listCount = 45
    const w = await mnt(ArticlesPage, { route: '/admin/artigos' })
    await flushPromises()
    expect(w.findAll('nav[aria-label="Paginação"] button').filter((b) => /^Página \d+$/.test(b.attributes('aria-label')!))).toHaveLength(3)
    await w.find('button[aria-label="Página 2"]').trigger('click')
    await vi.waitFor(() => expect(listQueries.at(-1)).toMatchObject({ page: '2' }))
    expect(path()).toBe('/admin/artigos?page=2')
  })

  it('ordenar pelo cabeçalho Título usa ordering=title', async () => {
    const w = await mnt(ArticlesPage, { route: '/admin/artigos' })
    await flushPromises()
    await w.find('thead button.sort').trigger('click')
    await vi.waitFor(() => expect(listQueries.at(-1)).toMatchObject({ ordering: 'title' }))
  })

  it('filtro Agendado usa status=scheduled do backend (sem filtrar no cliente)', async () => {
    const w = await mnt(ArticlesPage, { route: '/admin/artigos?status=scheduled' })
    await flushPromises()
    expect(listQueries.at(-1)).toMatchObject({ status: 'scheduled', page_size: '20', ordering: '-updated_at' })
    expect(w.findAll('tbody tr')).toHaveLength(1)
    expect(w.text()).toContain('Futuro')
  })

  it('clicar na linha abre o editor', async () => {
    const w = await mnt(ArticlesPage, { route: '/admin/artigos' })
    await flushPromises()
    await w.findAll('tbody tr')[1]!.trigger('click')
    await vi.waitFor(() => expect(path()).toBe('/admin/artigos/rascunho-x'))
  })

  it('vazio com filtro oferece limpar; vazio sem filtro oferece criar', async () => {
    listItems = () => []
    listCount = 0
    const f = await mnt(ArticlesPage, { route: '/admin/artigos?status=draft' })
    await flushPromises()
    expect(f.text()).toContain('Nenhum artigo com esses filtros')
    const n = await mnt(ArticlesPage, { route: '/admin/artigos' })
    await flushPromises()
    expect(n.text()).toContain('Nenhum artigo ainda')
    listItems = () => [articleFactory()]
  })
})

describe('editor de artigo: criar', () => {
  const mountNew = async () => {
    const w = await mnt(AdminArticleForm, { route: '/admin/artigos/novo' })
    await flushPromises()
    return w
  }

  it('slug acompanha o título até o editor mexer nele', async () => {
    const w = await mountNew()
    await byLabel(w, 'Título').setValue('Como vender mais?')
    expect((byLabel(w, /Endereço/).element as HTMLInputElement).value).toBe('como-vender-mais')
    await byLabel(w, /Endereço/).setValue('meu-endereco')
    await byLabel(w, 'Título').setValue('Outro título')
    expect((byLabel(w, /Endereço/).element as HTMLInputElement).value).toBe('meu-endereco')
    expect(w.text()).toContain('/artigos/meu-endereco')
  })

  it('apagar o slug volta ao automático', async () => {
    const w = await mountNew()
    await byLabel(w, 'Título').setValue('Primeiro')
    await byLabel(w, /Endereço/).setValue('manual')
    await byLabel(w, /Endereço/).setValue('')
    await byLabel(w, 'Título').setValue('Segundo título')
    expect((byLabel(w, /Endereço/).element as HTMLInputElement).value).toBe('segundo-titulo')
  })

  it('Salvar rascunho: POST com o payload certo e navega para o editor', async () => {
    const w = await mountNew()
    await byLabel(w, 'Título').setValue('Como vender mais')
    await byLabel(w, 'Texto do artigo').setValue('## Intro\n\nCorpo')
    await byLabel(w, 'Categoria').setValue('1')
    await byLabel(w, 'Descrição para o Google').setValue('Meta')
    await button(w, 'Salvar rascunho').trigger('click')
    await vi.waitFor(() => expect(posts).toHaveLength(1))
    expect(posts[0]).toEqual({
      title: 'Como vender mais',
      slug: 'como-vender-mais',
      excerpt: '',
      meta_description: 'Meta',
      cover_image_url: null,
      category_id: 1,
      tags: [],
      status: 'draft',
      content: '## Intro\n\nCorpo',
    })
    await vi.waitFor(() => expect(path()).toBe('/admin/artigos/como-vender-mais'))
  })

  it('Publicar envia status published e a data em UTC (horário de Brasília)', async () => {
    const w = await mountNew()
    await byLabel(w, 'Título').setValue('Agendado')
    await byLabel(w, 'Texto do artigo').setValue('texto')
    await byLabel(w, /Data de publicação/).setValue('2099-03-05T09:30')
    expect(button(w, 'Agendar').exists()).toBe(true)
    await button(w, 'Agendar').trigger('click')
    await vi.waitFor(() => expect(posts).toHaveLength(1))
    expect(posts[0]).toMatchObject({ status: 'published', published_at: '2099-03-05T12:30:00.000Z' })
  })

  it('título e conteúdo vazios: erro local, sem chamar a API', async () => {
    const w = await mountNew()
    await button(w, 'Salvar rascunho').trigger('click')
    await flushPromises()
    expect(posts).toHaveLength(0)
    const errs = w.findAll('[role="alert"]').map((e) => e.text())
    expect(errs).toContain('Informe o título.')
    expect(errs).toContain('Escreva o conteúdo do artigo.')
    expect(byLabel(w, 'Título').attributes('aria-invalid')).toBe('true')
  })

  it('erro de campo do backend vai para o campo certo', async () => {
    postError = apiError(422, { detail: [{ type: 'string_too_long', loc: ['body', 'data', 'meta_description'], msg: 'x', ctx: { max_length: 160 } }] })
    const w = await mountNew()
    await byLabel(w, 'Título').setValue('T')
    await byLabel(w, 'Texto do artigo').setValue('c')
    await button(w, 'Salvar rascunho').trigger('click')
    await vi.waitFor(() => expect(w.text()).toContain('Máximo de 160 caracteres.'))
    expect(byLabel(w, 'Descrição para o Google').attributes('aria-invalid')).toBe('true')
  })

  it('erro de regra sem campo (slug em uso) pinta o slug traduzido', async () => {
    postError = apiError(422, { detail: 'slug already in use', code: 'slug_conflict', field: 'slug' })
    const w = await mountNew()
    await byLabel(w, 'Título').setValue('T')
    await byLabel(w, 'Texto do artigo').setValue('c')
    await button(w, 'Salvar rascunho').trigger('click')
    await vi.waitFor(() => expect(w.text()).toContain('Este endereço (slug) já está em uso.'))
  })

  it('erro geral (500) vira toast e não pinta campo', async () => {
    postError = apiError(500, { detail: 'boom' })
    const w = await mountNew()
    await byLabel(w, 'Título').setValue('T')
    await byLabel(w, 'Texto do artigo').setValue('c')
    await button(w, 'Salvar rascunho').trigger('click')
    await vi.waitFor(() => expect((useState('adminToasts').value as { message: string }[]).map((t) => t.message)).toContain('Erro no servidor. Tente novamente em instantes.'))
    expect(w.find('[aria-invalid="true"]').exists()).toBe(false)
  })

  it('Ctrl+S salva sem o navegador abrir "salvar página"', async () => {
    const w = await mnt(AdminArticleForm, { route: '/admin/artigos/novo' })
    await flushPromises()
    await byLabel(w, 'Título').setValue('Atalho')
    await byLabel(w, 'Texto do artigo').setValue('c')
    const ev = new KeyboardEvent('keydown', { key: 's', ctrlKey: true, cancelable: true })
    window.dispatchEvent(ev)
    expect(ev.defaultPrevented).toBe(true)
    await vi.waitFor(() => expect(posts).toHaveLength(1))
  })

  it('criar categoria inline seleciona a nova', async () => {
    const w = await mountNew()
    await button(w, /Nova categoria/).trigger('click')
    await w.find('#new-cat').setValue('Atendimento')
    await button(w, 'Criar e selecionar').trigger('click')
    await vi.waitFor(() => expect(createdCategories).toEqual([{ name: 'Atendimento', description: '' }]))
    await flushPromises()
    expect((byLabel(w, 'Categoria').element as HTMLSelectElement).value).toBe('99')
    expect(w.find('#new-cat').exists()).toBe(false)
  })

  it('sugestões de tags existentes entram no campo', async () => {
    const w = await mountNew()
    const chip = w.findAll('.sugg .chip').find((c) => c.text() === '+ funil')!
    await chip.trigger('click')
    expect(w.findAll('.chips .chip').map((c) => c.text())).toContain('funil')
    expect(w.findAll('.sugg .chip').map((c) => c.text())).not.toContain('+ funil')
  })

  it('imagem de capa enviada preenche a URL', async () => {
    installFakeXHR()
    const w = await mountNew()
    await pickFile(w.find('.up input[type="file"]'), new File(['x'], 'capa.png', { type: 'image/png' }))
    await vi.waitFor(() => expect((w.find('input[aria-label="URL da imagem"]').element as HTMLInputElement).value).toBe('https://cdn.test/img.webp'))
    expect(FakeXHR.sent[0]).toMatchObject({ url: '/admin-api/media', field: 'file' })
    expect(w.text()).toContain('Remover')
  })

  it('arquivo inválido não é enviado e mostra o motivo', async () => {
    installFakeXHR()
    const w = await mountNew()
    await pickFile(w.find('.up input[type="file"]'), new File(['x'], 'a.pdf', { type: 'application/pdf' }))
    await flushPromises()
    expect(FakeXHR.sent).toHaveLength(0)
    expect(w.text()).toContain('Formato não aceito')
  })
})

describe('editor: pré-visualização, imagem e contagem', () => {
  it('a prévia renderiza o Markdown como a página pública (h2 com id)', async () => {
    const w = await mnt(AdminArticleForm, { route: '/admin/artigos/novo' })
    await flushPromises()
    await byLabel(w, 'Texto do artigo').setValue('## Objeção de preço\n\nUm **texto**.\n\n<script>x</script>')
    await w.find('[data-tab="preview"]').trigger('click')
    await vi.waitFor(() => expect(w.find('.prose h2').exists()).toBe(true), { timeout: 1500 })
    const prose = w.find('.prose')
    expect(prose.find('h2').attributes('id')).toBe('objecao-de-preco')
    expect(prose.find('strong').text()).toBe('texto')
    expect(prose.find('script').exists()).toBe(false)
  })

  it('inserir imagem envia para /media e coloca ![alt](url) no cursor', async () => {
    installFakeXHR()
    const w = await mnt(AdminArticleForm, { route: '/admin/artigos/novo' })
    await flushPromises()
    const area = byLabel(w, 'Texto do artigo')
    await area.setValue('Antes\n\nDepois')
    ;(area.element as HTMLTextAreaElement).setSelectionRange(5, 5)
    await pickFile(w.find('.tools input[type="file"]'), new File(['x'], 'foto-equipe.png', { type: 'image/png' }))
    await vi.waitFor(() => expect((area.element as HTMLTextAreaElement).value).toContain('![foto equipe](https://cdn.test/img.webp)'))
    const v = (area.element as HTMLTextAreaElement).value
    expect(v.startsWith('Antes')).toBe(true)
    expect(v.endsWith('Depois')).toBe(true)
  })

  it('a barra aplica negrito na seleção e Ctrl+B também', async () => {
    const w = await mnt(AdminArticleForm, { route: '/admin/artigos/novo' })
    await flushPromises()
    const area = byLabel(w, 'Texto do artigo')
    const el = area.element as HTMLTextAreaElement
    await area.setValue('um texto aqui')
    el.setSelectionRange(3, 8)
    await w.find('button[aria-label="Negrito (Ctrl+B)"]').trigger('click')
    await flushPromises()
    expect(el.value).toBe('um **texto** aqui')
    el.setSelectionRange(5, 10)
    await area.trigger('keydown', { key: 'b', ctrlKey: true })
    await flushPromises()
    expect(el.value).toBe('um texto aqui')
  })

  it('contador de palavras e tempo de leitura', async () => {
    const w = await mnt(AdminArticleForm, { route: '/admin/artigos/novo' })
    await flushPromises()
    await byLabel(w, 'Texto do artigo').setValue('um dois três')
    expect(w.find('.stats').text()).toBe('3 palavras · cerca de 1 min de leitura')
  })

  it('contadores de resumo e descrição + prévia do Google', async () => {
    const w = await mnt(AdminArticleForm, { route: '/admin/artigos/novo' })
    await flushPromises()
    await byLabel(w, 'Descrição para o Google').setValue('abc')
    expect(w.text()).toContain('3/155')
    expect(w.find('.snippet').text()).toContain('abc')
    await byLabel(w, 'Resumo').setValue('resumo')
    expect(w.text()).toContain('6/300')
  })
})

describe('editor de artigo: editar', () => {
  const mountEdit = async (article = articleDetail()) => {
    current = article
    const w = await mnt(AdminArticleForm, { route: '/admin/artigos/meu-artigo', props: { article } })
    await flushPromises()
    return w
  }

  it('carrega os campos do artigo; slug começa manual', async () => {
    const w = await mountEdit()
    expect((byLabel(w, 'Título').element as HTMLInputElement).value).toBe('Meu artigo')
    await byLabel(w, 'Título').setValue('Título novo')
    expect((byLabel(w, /Endereço/).element as HTMLInputElement).value).toBe('meu-artigo')
  })

  it('PATCH envia só o que mudou', async () => {
    const w = await mountEdit()
    await byLabel(w, 'Título').setValue('Título novo')
    await button(w, 'Salvar rascunho').trigger('click')
    await vi.waitFor(() => expect(patches).toHaveLength(1))
    expect(patches[0]!.body).toEqual({ title: 'Título novo' })
    await vi.waitFor(() => expect(w.text()).not.toContain('Alterações não salvas'))
  })

  it('sem mudanças não chama a API', async () => {
    const w = await mountEdit()
    await button(w, 'Salvar rascunho').trigger('click')
    await flushPromises()
    expect(patches).toHaveLength(0)
  })

  it('remover capa e categoria envia null', async () => {
    const w = await mountEdit(articleDetail({ cover_image_url: 'https://x.com/c.webp', category: categoryFactory({ id: 1 }) }))
    await w.findAll('button').find((b) => b.text() === 'Remover')!.trigger('click')
    await byLabel(w, 'Categoria').setValue('')
    await button(w, 'Salvar rascunho').trigger('click')
    await vi.waitFor(() => expect(patches).toHaveLength(1))
    expect(patches[0]!.body).toEqual({ cover_image_url: null, category_id: null })
  })

  it('mudar o slug navega para o novo endereço', async () => {
    const w = await mountEdit(articleDetail({ status: 'published', published_at: '2026-01-01T12:00:00Z' }))
    await byLabel(w, /Endereço/).setValue('outro-slug')
    expect(w.text()).toContain('Mudar o endereço')
    await button(w, 'Atualizar').trigger('click')
    await vi.waitFor(() => expect(path()).toBe('/admin/artigos/outro-slug'))
  })

  it('publicado e no ar: mostra Ver no blog e o botão Atualizar', async () => {
    const w = await mountEdit(articleDetail({ status: 'published', published_at: '2026-01-01T12:00:00Z' }))
    const link = w.find('a[target="_blank"]')
    expect(link.attributes('href')).toBe('/artigos/meu-artigo')
    expect(button(w, 'Atualizar').exists()).toBe(true)
    expect(w.findAll('button').some((b) => b.text() === 'Salvar rascunho')).toBe(false)
  })

  it('agendado: sem Ver no blog e com selo Agendado', async () => {
    const w = await mountEdit(articleDetail({ status: 'published', published_at: '2099-01-01T12:00:00Z' }))
    expect(w.find('a[target="_blank"]').exists()).toBe(false)
    expect(w.find('.meta').text()).toContain('Agendado')
  })

  it('apagar a data de um artigo agendado envia published_at null (cancela o agendamento)', async () => {
    const w = await mountEdit(articleDetail({ status: 'published', published_at: '2099-01-01T12:00:00Z' }))
    await byLabel(w, /Data de publicação/).setValue('')
    await button(w, 'Atualizar').trigger('click')
    await vi.waitFor(() => expect(patches).toHaveLength(1))
    expect(patches[0]!.body).toEqual({ published_at: null })
  })

  it('rascunho nunca mostra Ver no blog', async () => {
    const w = await mountEdit()
    expect(w.find('a[target="_blank"]').exists()).toBe(false)
  })

  it('artigo de IA mostra o aviso e as fontes (só http/https)', async () => {
    const w = await mountEdit(articleDetail({ origin: 'ai', status: 'review', sources: ['https://www.exemplo.com/a', 'javascript:alert(1)'] }))
    expect(w.text()).toContain('Gerado por IA — revise antes de publicar.')
    const links = w.findAll('.sources a')
    expect(links).toHaveLength(1)
    expect(links[0]!.text()).toBe('exemplo.com')
  })

  it('artigo humano não mostra o painel de IA', async () => {
    const w = await mountEdit()
    expect(w.text()).not.toContain('Gerado por IA')
  })

  it('Excluir pede confirmação e só então chama DELETE e volta à lista', async () => {
    const w = await mountEdit()
    await w.findAll('button').find((b) => b.text() === 'Excluir' && b.classes().includes('btn-ghost'))!.trigger('click')
    expect(deleted).toHaveLength(0)
    const dialog = w.findAll('dialog').find((d) => d.text().includes('Excluir artigo?'))!
    expect(dialog.text()).toContain('Esta ação não pode ser desfeita')
    await dialog.find('.btn-danger').trigger('click')
    await vi.waitFor(() => expect(deleted).toEqual(['meu-artigo']))
    await vi.waitFor(() => expect(path()).toBe('/admin/artigos'))
  })

  it('cancelar a exclusão não apaga', async () => {
    const w = await mountEdit()
    await w.findAll('button').find((b) => b.text() === 'Excluir' && b.classes().includes('btn-ghost'))!.trigger('click')
    const dialog = w.findAll('dialog').find((d) => d.text().includes('Excluir artigo?'))!
    await dialog.findAll('button').find((b) => b.text() === 'Cancelar')!.trigger('click')
    await flushPromises()
    expect(deleted).toHaveLength(0)
  })

  it('alterações não salvas disparam o aviso do navegador ao fechar a aba', async () => {
    const w = await mnt(AdminArticleForm, { route: '/admin/artigos/meu-artigo', props: { article: articleDetail() } })
    await flushPromises()
    const clean = new Event('beforeunload', { cancelable: true })
    window.dispatchEvent(clean)
    expect(clean.defaultPrevented).toBe(false)
    await byLabel(w, 'Título').setValue('Mudou')
    const dirty = new Event('beforeunload', { cancelable: true })
    window.dispatchEvent(dirty)
    expect(dirty.defaultPrevented).toBe(true)
    expect(w.text()).toContain('Alterações não salvas')
  })
})

describe('página de edição', () => {
  it('carrega pelo slug da rota', async () => {
    const w = await mnt(ArticleEditPage, { route: '/admin/artigos/meu-artigo' })
    await vi.waitFor(() => expect((byLabel(w, 'Título').element as HTMLInputElement).value).toBe('Meu artigo'))
  })

  it('404 mostra estado de erro com volta para a lista', async () => {
    const w = await mnt(ArticleEditPage, { route: '/admin/artigos/nao-existe' })
    await vi.waitFor(() => expect(w.text()).toContain('Artigo não encontrado'))
    expect(w.find('a[href="/admin/artigos"]').exists()).toBe(true)
  })
})
