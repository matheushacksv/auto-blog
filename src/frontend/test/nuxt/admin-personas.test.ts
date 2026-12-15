import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { mountSuspended, registerEndpoint } from '@nuxt/test-utils/runtime'
import { flushPromises } from '@vue/test-utils'
import { readBody, setResponseStatus } from 'h3'
import PersonasPage from '~/pages/admin/personas/index.vue'
import AdminPersonaForm from '~/components/admin/AdminPersonaForm.vue'
import AdminArticleForm from '~/components/admin/AdminArticleForm.vue'
import AdminWorkflowSignature from '~/components/admin/AdminWorkflowSignature.vue'
import AdminWorkflowForm from '~/components/admin/AdminWorkflowForm.vue'
import type { Persona } from '~~/shared/types/personas'
import { categoryFactory } from '../fixtures'
import { agentFx } from '../agents-fixtures'
import { stepKindsFx, workflowFx } from '../workflows-fixtures'
import { personaFx, marketingRef, vendasRef } from '../personas-fixtures'
import { apiError, articleDetail, button, byLabel } from './_admin'

const posts: Record<string, unknown>[] = []
const patches: Record<string, unknown>[] = []
const articlePatches: Record<string, unknown>[] = []
const workflowPosts: Record<string, unknown>[] = []
let deleted = 0
let postError: ReturnType<typeof apiError> | null = null
let personas: Persona[] = []

registerEndpoint('/admin-api/personas', {
  handler: async (event) => {
    if (event.method === 'POST') {
      const body = (await readBody(event)) as Record<string, unknown>
      posts.push(body)
      if (postError) throw postError
      setResponseStatus(event, 201)
      return personaFx({ id: 50, name: String(body.name), slug: String(body.slug) })
    }
    return personas
  },
})
let current = personaFx({ id: 7, name: 'Ana', slug: 'ana', article_count: 3, categories: [vendasRef] })
registerEndpoint('/admin-api/personas/7', {
  handler: async (event) => {
    if (event.method === 'PATCH') {
      const body = (await readBody(event)) as Record<string, unknown>
      patches.push(body)
      current = { ...current, ...(body as object) } as Persona
      return current
    }
    if (event.method === 'DELETE') {
      deleted++
      setResponseStatus(event, 204)
      return null
    }
    return current
  },
})
registerEndpoint('/admin-api/categories', () => [
  { ...categoryFactory({ id: 1, name: 'Vendas', slug: 'vendas' }), article_count: 2 },
  { ...categoryFactory({ id: 2, name: 'Marketing', slug: 'marketing' }), article_count: 0 },
])
registerEndpoint('/admin-api/tags', () => [])
registerEndpoint('/admin-api/articles/meu-artigo', {
  handler: async (event) => {
    if (event.method === 'PATCH') {
      const body = (await readBody(event)) as Record<string, unknown>
      articlePatches.push(body)
      return articleDetail({ ...(body as object) } as never)
    }
    return articleDetail()
  },
})
registerEndpoint('/admin-api/articles/meu-artigo/versions', () => [])
registerEndpoint('/admin-api/workflows/1', {
  method: 'PATCH',
  handler: async (event) => {
    workflowPosts.push((await readBody(event)) as Record<string, unknown>)
    return workflowFx({ id: 1 })
  },
})
registerEndpoint('/admin-api/workflows', {
  method: 'POST',
  handler: async (event) => {
    const body = (await readBody(event)) as Record<string, unknown>
    workflowPosts.push(body)
    setResponseStatus(event, 201)
    return workflowFx({ id: 9 })
  },
})

const mounted: { unmount: () => void }[] = []
async function mnt(...[component, options]: Parameters<typeof mountSuspended>) {
  const w = await mountSuspended(component, { ...options, attachTo: document.body } as never)
  mounted.push(w)
  return w
}
afterEach(() => mounted.splice(0).forEach((w) => w.unmount()))
const path = () => useRouter().currentRoute.value.fullPath

beforeAll(() => {
  useRouter().addRoute({ path: '/admin/:rest(.*)*', component: { render: () => null } })
})
beforeEach(() => {
  clearNuxtData()
  useState('adminUser').value = { id: 1, email: 'a@b.c', name: 'Admin', is_staff: true }
  useState('adminToasts').value = []
  posts.length = patches.length = articlePatches.length = workflowPosts.length = 0
  deleted = 0
  postError = null
  current = personaFx({ id: 7, name: 'Ana', slug: 'ana', article_count: 3, categories: [vendasRef] })
  personas = [
    personaFx({ id: 7, name: 'Ana', slug: 'ana', article_count: 3, role: 'CEO', categories: [vendasRef, marketingRef] }),
    personaFx({ id: 8, name: 'Bia', slug: 'bia', article_count: 0, role: '', is_active: false }),
  ]
})

describe('lista de personas', () => {
  it('mostra cards com avatar, nome, cargo, categorias, nº de artigos e status', async () => {
    const w = await mnt(PersonasPage, { route: '/admin/personas' })
    await flushPromises()
    const cards = w.findAll('[data-testid="persona-card"]')
    expect(cards).toHaveLength(2)
    expect(cards[0]!.text()).toContain('Ana')
    expect(cards[0]!.text()).toContain('CEO')
    expect(cards[0]!.text()).toContain('Vendas, Marketing')
    expect(cards[0]!.text()).toContain('3 artigos')
    expect(cards[0]!.text()).toContain('Ativa')
    expect(cards[0]!.find('.author-avatar').text()).toBe('A')
    expect(cards[0]!.find('a').attributes('href')).toBe('/admin/personas/7')
    expect(cards[1]!.text()).toContain('Todas as categorias')
    expect(cards[1]!.text()).toContain('Nenhum artigo')
    expect(cards[1]!.text()).toContain('Inativa')
    expect(w.find('a[href="/admin/personas/novo"]').text()).toContain('Nova persona')
  })

  it('estado vazio convida a cadastrar', async () => {
    personas = []
    const w = await mnt(PersonasPage, { route: '/admin/personas' })
    await flushPromises()
    expect(w.text()).toContain('Nenhuma persona ainda')
  })
})

describe('formulário da persona', () => {
  it('criar: valida o nome, sugere o slug e envia o POST', async () => {
    const w = await mnt(AdminPersonaForm, { route: '/admin/personas/novo' })
    await flushPromises()
    await button(w, 'Criar persona').trigger('click')
    await flushPromises()
    expect(posts).toHaveLength(0)
    expect(w.text()).toContain('Informe o nome.')

    await byLabel(w, 'Nome').setValue('Ana Paula')
    expect((byLabel(w, /Endereço/).element as HTMLInputElement).value).toBe('ana-paula')
    await byLabel(w, 'Cargo').setValue('Consultora')
    await byLabel(w, 'Bio').setValue('Tem experiência.')
    await w.findAll('input[type="checkbox"]').find((c) => c.element.closest('label')?.textContent?.includes('Vendas'))!.setValue(true)
    await button(w, 'Criar persona').trigger('click')
    await vi.waitFor(() => expect(posts).toHaveLength(1))
    expect(posts[0]).toEqual({
      name: 'Ana Paula', slug: 'ana-paula', role: 'Consultora', bio: 'Tem experiência.', avatar_url: null, avatar_focus: { x: 50, y: 50, zoom: 1 }, linkedin_url: null, category_ids: [1], is_active: true,
    })
    await vi.waitFor(() => expect(path()).toBe('/admin/personas/50'))
  })

  it('contador da bio e "Todas as categorias" quando nenhuma é marcada', async () => {
    const w = await mnt(AdminPersonaForm, { route: '/admin/personas/novo' })
    await flushPromises()
    expect(w.text()).toContain('Todas as categorias')
    await byLabel(w, 'Bio').setValue('abc')
    expect(w.text()).toContain('3/800')
    expect(w.find('textarea').attributes('maxlength')).toBeUndefined()
    await byLabel(w, 'Bio').setValue('x'.repeat(801))
    await byLabel(w, 'Nome').setValue('Ana')
    await button(w, 'Criar persona').trigger('click')
    await flushPromises()
    expect(posts).toHaveLength(0)
    expect(w.text()).toContain('Máximo de 800 caracteres.')
  })

  it('mostra o erro 409 de slug duplicado no campo', async () => {
    postError = apiError(409, { detail: 'slug em uso', field: 'slug' })
    const w = await mnt(AdminPersonaForm, { route: '/admin/personas/novo' })
    await flushPromises()
    await byLabel(w, 'Nome').setValue('Ana')
    await button(w, 'Criar persona').trigger('click')
    await vi.waitFor(() => expect(posts).toHaveLength(1))
    await flushPromises()
    expect(path()).not.toBe('/admin/personas/50')
    expect(w.text()).toContain('slug em uso')
  })

  it('editar: PATCH só com o que mudou; sem mudança não chama a API', async () => {
    const w = await mnt(AdminPersonaForm, { route: '/admin/personas/7', props: { item: current } })
    await flushPromises()
    expect((byLabel(w, 'Nome').element as HTMLInputElement).value).toBe('Ana')
    const check = (n: string) => w.findAll('input[type="checkbox"]').find((c) => c.element.closest('label')?.textContent?.includes(n))!
    expect((check('Vendas').element as HTMLInputElement).checked).toBe(true)
    await button(w, 'Salvar').trigger('click')
    await flushPromises()
    expect(patches).toHaveLength(0)

    await check('Vendas').setValue(false)
    await w.find('[role="switch"]').trigger('click')
    await button(w, 'Salvar').trigger('click')
    await vi.waitFor(() => expect(patches).toHaveLength(1))
    expect(patches[0]).toEqual({ category_ids: [], is_active: false })
  })

  it('excluir pede confirmação e informa quantos artigos ficam sem persona', async () => {
    const w = await mnt(AdminPersonaForm, { route: '/admin/personas/7', props: { item: current } })
    await flushPromises()
    await button(w, 'Excluir').trigger('click')
    await flushPromises()
    const dialog = document.body.querySelector('dialog')!
    expect(dialog.textContent).toContain('3 artigos ficarão sem persona')
    expect(deleted).toBe(0)
    ;[...dialog.querySelectorAll('button')].find((b) => b.textContent?.trim() === 'Excluir')!.click()
    await vi.waitFor(() => expect(deleted).toBe(1))
    await vi.waitFor(() => expect(path()).toBe('/admin/personas'))
  })
})

describe('select "Assinado por" no artigo', () => {
  const ana = personaFx({ id: 7, name: 'Ana', categories: [vendasRef] })
  const livre = personaFx({ id: 8, name: 'Livre' })
  const inativa = personaFx({ id: 9, name: 'Inativa', is_active: false })
  const mountEdit = async (article = articleDetail({ category: categoryFactory({ id: 1, name: 'Vendas', slug: 'vendas' }) })) => {
    personas = [ana, livre, inativa]
    const w = await mnt(AdminArticleForm, { route: '/admin/artigos/meu-artigo', props: { article } })
    await flushPromises()
    return w
  }
  const optionLabels = (w: Awaited<ReturnType<typeof mountEdit>>) => byLabel(w, 'Assinado por').findAll('option').map((o) => o.text())

  it('lista "Usuário (padrão)" e só as ativas compatíveis com a categoria', async () => {
    const w = await mountEdit()
    expect(optionLabels(w)).toEqual(['Usuário (padrão)', 'Ana', 'Livre'])
    await byLabel(w, 'Categoria').setValue('2')
    expect(optionLabels(w)).toEqual(['Usuário (padrão)', 'Livre'])
  })

  it('escolher uma persona envia persona_id no PATCH', async () => {
    const w = await mountEdit()
    await byLabel(w, 'Assinado por').setValue('7')
    await button(w, 'Salvar rascunho').trigger('click')
    await vi.waitFor(() => expect(articlePatches).toHaveLength(1))
    expect(articlePatches[0]).toEqual({ persona_id: 7 })
  })

  it('categoria que deixa a persona incompatível mostra aviso e não salva', async () => {
    const w = await mountEdit(articleDetail({ category: categoryFactory({ id: 1, name: 'Vendas', slug: 'vendas' }), persona: { id: 7, name: 'Ana', slug: 'ana', avatar_url: null } }))
    expect(w.text()).not.toContain('não assina esta categoria')
    await byLabel(w, 'Categoria').setValue('2')
    expect(w.text()).toContain('Ana não assina esta categoria')
    await button(w, 'Salvar rascunho').trigger('click')
    await flushPromises()
    expect(articlePatches).toHaveLength(0)
    await byLabel(w, 'Assinado por').setValue('')
    expect(w.text()).not.toContain('não assina esta categoria')
  })

  it('sem categoria, persona com restrição é incompatível', async () => {
    const w = await mountEdit(articleDetail({ category: null }))
    expect(optionLabels(w)).toEqual(['Usuário (padrão)', 'Livre'])
  })
})

describe('seção Assinatura do fluxo', () => {
  const vendas = personaFx({ id: 7, name: 'Ana', categories: [vendasRef] })
  const livre = personaFx({ id: 8, name: 'Livre' })
  const inativa = personaFx({ id: 9, name: 'Inativa', is_active: false, categories: [vendasRef] })
  const categories = [{ id: 1, name: 'Vendas', slug: 'vendas' }, { id: 2, name: 'Marketing', slug: 'marketing' }]
  const sig = (props: Record<string, unknown> = {}) =>
    mnt(AdminWorkflowSignature, {
      props: { mode: 'none', personaId: null, personaCategoryId: null, categoryId: 1, categories, personas: [vendas, livre, inativa], ...props },
    })

  it('três opções; "Sem persona" não mostra campos', async () => {
    const w = await sig()
    expect(w.findAll('input[type="radio"]').map((r) => r.element.closest('label')?.textContent?.trim())).toEqual([
      'Sem persona', 'Persona fixa', 'Sortear entre personas da categoria',
    ])
    expect(w.find('select').exists()).toBe(false)
  })

  it('trocar de modo emite update:mode', async () => {
    const w = await sig()
    await w.findAll('input[type="radio"]')[1]!.setValue(true)
    expect(w.emitted('update:mode')![0]).toEqual(['fixed'])
  })

  it('persona fixa: select só com as ativas compatíveis com a categoria do fluxo', async () => {
    const w = await sig({ mode: 'fixed' })
    expect(byLabel(w, 'Persona').findAll('option').map((o) => o.text())).toEqual(['Escolha uma persona', 'Ana', 'Livre'])
    await w.setProps({ categoryId: 2 } as never)
    expect(byLabel(w, 'Persona').findAll('option').map((o) => o.text())).toEqual(['Escolha uma persona', 'Livre'])
    await byLabel(w, 'Persona').setValue('8')
    expect(w.emitted('update:personaId')![0]).toEqual([8])
  })

  it('sorteio: categoria padrão é a do fluxo e lista só as ligadas explicitamente', async () => {
    const w = await sig({ mode: 'random' })
    expect((byLabel(w, 'Categoria do sorteio').element as HTMLSelectElement).value).toBe('')
    expect(w.findAll('.people li').map((li) => li.find('span:last-child').text())).toEqual(['Ana'])
  })

  it('sorteio com categoria escolhida sem personas mostra o aviso', async () => {
    const w = await sig({ mode: 'random', personaCategoryId: 2 })
    expect(w.text()).toContain('Nenhuma persona ligada a esta categoria')
    expect(w.find('.people').exists()).toBe(false)
  })

  it('sorteio sem categoria nenhuma pede para escolher uma', async () => {
    const w = await sig({ mode: 'random', categoryId: null })
    expect(w.text()).toContain('Escolha uma categoria para ver as personas')
  })

  it('o editor do fluxo carrega a assinatura e envia persona_mode/persona_id ao salvar', async () => {
    personas = [personaFx({ id: 7, name: 'Ana', categories: [vendasRef] }), personaFx({ id: 8, name: 'Livre' })]
    const w = await mnt(AdminWorkflowForm, {
      route: '/admin/fluxos/1',
      props: {
        agents: [agentFx()],
        categories,
        stepKinds: stepKindsFx(),
        workflow: workflowFx({ id: 1, category: categories[0], persona_mode: 'fixed', persona_id: 7, persona: { id: 7, name: 'Ana', slug: 'ana', avatar_url: null } }),
      },
    })
    await flushPromises()
    expect(w.text()).toContain('Assinatura')
    expect((byLabel(w, 'Persona').element as HTMLSelectElement).value).toBe('7')
    await byLabel(w, 'Persona').setValue('8')
    await button(w, 'Salvar alterações').trigger('click')
    await vi.waitFor(() => expect(workflowPosts).toHaveLength(1))
    expect(workflowPosts[0]).toMatchObject({ persona_mode: 'fixed', persona_id: 8, persona_category_id: null })
  })

  it('persona fixa sem escolha bloqueia o salvamento e mostra o erro', async () => {
    const w = await mnt(AdminWorkflowForm, {
      route: '/admin/fluxos/1',
      props: { agents: [agentFx()], categories, stepKinds: stepKindsFx(), workflow: workflowFx({ id: 1, persona_mode: 'fixed', persona_id: null }) },
    })
    await flushPromises()
    await button(w, 'Salvar alterações').trigger('click')
    await flushPromises()
    expect(workflowPosts).toHaveLength(0)
    expect(w.text()).toContain('Escolha a persona.')
  })
})
