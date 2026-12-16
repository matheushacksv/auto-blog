import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { mountSuspended, registerEndpoint } from '@nuxt/test-utils/runtime'
import { flushPromises } from '@vue/test-utils'
import { h } from 'vue'
import { createError, readBody, setResponseStatus } from 'h3'
import AdminLayout from '~/layouts/admin.vue'
import DefaultLayout from '~/layouts/default.vue'
import LoginPage from '~/pages/admin/login.vue'
import DashboardPage from '~/pages/admin/index.vue'
import AdministratorsPage from '~/pages/admin/administradores.vue'
import type { Administrator, AdminSummary, AdminUser } from '~~/shared/types/admin'

const staff: AdminUser = { id: 1, email: 'ana@ge.com', name: 'Ana Souza', is_staff: true }

// registerEndpoint é exato e permanente: o comportamento muda por estas variáveis.
let loginResult: () => AdminUser = () => staff
let meResult: () => AdminUser = () => staff
let summaryResult: () => AdminSummary = () => summary()
let loggedOut = 0
let lastLoginBody: unknown
let administrators: Administrator[] = []
let lastAdministratorBody: unknown
let accessActions: string[] = []

registerEndpoint('/admin-api/admin/administrators', () => administrators)
registerEndpoint('/admin-api/admin/administrators', {
  method: 'POST',
  handler: async (event) => {
    const body = await readBody<{ name: string; email: string }>(event)
    lastAdministratorBody = body
    const row = { id: 3, name: body.name, email: body.email, is_staff: true as const, is_superuser: false, is_active: true, joined_at: '2026-12-14T12:00:00Z' }
    administrators.push(row)
    setResponseStatus(event, 201)
    return row
  },
})
registerEndpoint('/admin-api/admin/administrators/3', {
  method: 'PATCH',
  handler: async (event) => {
    const { action } = await readBody<{ action: string }>(event)
    accessActions.push(action)
    const account = administrators.find(row => row.id === 3)!
    if (action === 'promote') account.is_superuser = true
    else account.is_active = action === 'reactivate'
    return account
  },
})

registerEndpoint('/admin-api/auth/login', {
  method: 'POST',
  handler: async (event) => {
    lastLoginBody = await readBody(event)
    return loginResult()
  },
})
registerEndpoint('/admin-api/auth/me', () => meResult())
registerEndpoint('/admin-api/auth/logout', {
  method: 'POST',
  handler: (event) => {
    loggedOut++
    setResponseStatus(event, 204)
    return null
  },
})
registerEndpoint('/admin-api/admin/summary', () => summaryResult())
registerEndpoint('/admin-api/search-console/overview', () => ({ configured: false, last_sync_at: null, totals: { clicks: 0, impressions: 0, ctr: 0, position: null, clicks_prev: 0, impressions_prev: 0, position_prev: null }, top_pages: [], top_queries: [], opportunities: [], refresh_candidates: [] }))
registerEndpoint('/admin-api/admin/ai-usage', () => ({
  start: '2026-11-12', end: '2026-12-11', input_tokens: 0, output_tokens: 0,
  unpriced_tokens: 0, cost_usd: '0', rows: [],
}))

function summary(over: Partial<AdminSummary> = {}): AdminSummary {
  return {
    articles: { draft: 3, review: 2, published: 10, archived: 1, scheduled: 4 },
    testimonials: { draft: 0, published: 5 },
    agents: { total: 3, active: 2, scheduled: 1 },
    jobs: { pending: 1, running: 0, failed_last_7d: 2, succeeded_last_7d: 9 },
    next_runs: [{ agent_id: 1, agent_name: 'Agente Vendas', next_run_at: '2026-12-12T12:00:00Z' }],
    recent_jobs: [
      { id: 1, agent_id: 1, agent_name: 'Agente Vendas', status: 'failed', topic: 'Funil de vendas', article: null, error: 'x', created_at: '2026-12-11T12:00:00Z', finished_at: null },
      { id: 2, agent_id: 1, agent_name: 'Agente Vendas', status: 'succeeded', topic: 'Cadência', article: { slug: 'a', title: 'A' }, error: null, created_at: '2026-12-10T12:00:00Z', finished_at: null },
    ],
    credentials: [{ provider: 'anthropic', configured: true }],
    ...over,
  }
}

function fetchError(statusCode: number, detail: string) {
  return createError({ statusCode, data: { detail } })
}

beforeAll(() => {
  // As telas de conteúdo são de outros módulos: uma rota coringa deixa o router navegar até elas.
  useRouter().addRoute({ path: '/admin/:rest(.*)*', component: { render: () => null } })
})

beforeEach(() => {
  useState('adminUser').value = null
  clearNuxtData()
  loginResult = () => staff
  meResult = () => staff
  summaryResult = () => summary()
  loggedOut = 0
  lastLoginBody = undefined
  administrators = []
  lastAdministratorBody = undefined
  accessActions = []
})

describe('layout admin', () => {
  const mountLayout = (route: string) =>
    mountSuspended(AdminLayout, { route, slots: { default: () => h('p', { class: 'page' }, 'conteúdo da página') } })

  it('mostra o menu completo, o slot e o link Ver blog', async () => {
    useState('adminUser').value = staff
    const w = await mountLayout('/admin')
    const links = w.findAll('nav a')
    expect(links.map((a) => a.text())).toEqual(['Para revisar', 'Calendário', 'Painel', 'Artigos', 'Cases', 'Categorias', 'Mídia', 'Agentes de IA', 'Personas', 'Fontes', 'Fluxos', 'Execuções', 'Chaves de API'])
    expect(links.map((a) => a.attributes('href'))).toEqual([
      '/admin/revisao', '/admin/calendario', '/admin', '/admin/artigos', '/admin/cases', '/admin/categorias', '/admin/midia', '/admin/agentes', '/admin/personas', '/admin/fontes', '/admin/fluxos', '/admin/execucoes', '/admin/chaves',
    ])
    expect(w.find('.page').text()).toBe('conteúdo da página')
    expect(w.find('.blog-link').attributes('href')).toBe('/')
    expect(w.find('.tag').text()).toBe('Admin')
    expect(w.find('img').attributes('src')).toBe('/logo-completo.webp')
  })

  it('marca o item ativo (inclusive em subpágina) com aria-current', async () => {
    const w = await mountLayout('/admin/artigos/12')
    const active = w.findAll('nav a[aria-current="page"]')
    expect(active.map((a) => a.text())).toEqual(['Artigos'])
    expect(w.find('.topbar-title').text()).toBe('Artigos')
  })

  it('mostra Administradores só para superusuários', async () => {
    useState('adminUser').value = { ...staff, is_superuser: true }
    const w = await mountLayout('/admin/administradores')
    expect(w.find('a[href="/admin/administradores"]').attributes('aria-current')).toBe('page')
    useState('adminUser').value = staff
    await flushPromises()
    expect(w.find('a[href="/admin/administradores"]').exists()).toBe(false)
    w.unmount()
  })

  it('Painel só ativo em /admin exato', async () => {
    const w = await mountLayout('/admin/cases')
    expect(w.findAll('nav a[aria-current="page"]').map((a) => a.text())).toEqual(['Cases'])
  })

  it('mostra o nome do usuário e Sair encerra a sessão e vai ao login', async () => {
    useState('adminUser').value = staff
    const w = await mountLayout('/admin')
    expect(w.find('.who').text()).toBe('Ana Souza')
    await w.find('.logout').trigger('click')
    await vi.waitFor(() => expect(loggedOut).toBe(1))
    await vi.waitFor(() => expect(useRouter().currentRoute.value.path).toBe('/admin/login'))
    expect(useState('adminUser').value).toBeNull()
  })

  it('o menu móvel abre e fecha pelo botão e por Esc', async () => {
    const w = await mountSuspended(AdminLayout, { route: '/admin', attachTo: document.body })
    const toggle = w.find('.toggle')
    expect(toggle.attributes('aria-expanded')).toBe('false')
    await toggle.trigger('click')
    expect(toggle.attributes('aria-expanded')).toBe('true')
    expect(w.find('.side').classes()).toContain('open')
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    await flushPromises()
    expect(w.find('.side').classes()).not.toContain('open')
    w.unmount()
  })
})

describe('layout público (default)', () => {
  it('renderiza cabeçalho, barra de categorias, conteúdo e rodapé', async () => {
    registerEndpoint('/api/categories', () => [])
    const w = await mountSuspended(DefaultLayout, { route: '/', slots: { default: () => h('p', { class: 'x' }, 'pagina') } })
    expect(w.find('header.site-header').exists()).toBe(true)
    expect(w.find('main#conteudo .x').text()).toBe('pagina')
    expect(w.find('footer').exists()).toBe(true)
  })
})

describe('login', () => {
  async function fill(w: Awaited<ReturnType<typeof mountSuspended>>, email = 'ana@ge.com', password = 'segredo') {
    await w.find('input[type="email"]').setValue(email)
    await w.find('input[type="password"]').setValue(password)
    await w.find('form').trigger('submit')
    // O $fetch (h3 em memória) leva alguns ticks: espera o formulário voltar a ficar livre.
    await vi.waitFor(() => expect(w.find('button[type="submit"]').text()).toBe('Entrar'))
    await flushPromises()
  }

  const path = () => useRouter().currentRoute.value.fullPath

  it('sem layout admin; campos têm label; botão só habilita preenchido', async () => {
    const w = await mountSuspended(LoginPage, { route: '/admin/login' })
    expect(w.find('aside').exists()).toBe(false)
    expect(w.findAll('label').map((l) => l.text())).toEqual(['E-mail *', 'Senha *'])
    expect(w.find('button[type="submit"]').attributes('disabled')).toBeDefined()
  })

  it('sucesso: guarda o usuário e vai para /admin', async () => {
    const w = await mountSuspended(LoginPage, { route: '/admin/login' })
    await fill(w)
    expect(lastLoginBody).toEqual({ email: 'ana@ge.com', password: 'segredo' })
    expect(useState('adminUser').value).toMatchObject({ email: 'ana@ge.com' })
    expect(path()).toBe('/admin')
  })

  it('sucesso com ?next= seguro volta para lá', async () => {
    const w = await mountSuspended(LoginPage, { route: '/admin/login?next=/admin/artigos?status=draft' })
    await fill(w)
    expect(path()).toBe('/admin/artigos?status=draft')
  })

  it('?next= malicioso é ignorado', async () => {
    const w = await mountSuspended(LoginPage, { route: '/admin/login?next=//evil.com' })
    await fill(w)
    expect(path()).toBe('/admin')
  })

  it('senha errada mostra a mensagem e limpa a senha', async () => {
    loginResult = () => { throw fetchError(401, 'E-mail ou senha incorretos.') }
    const w = await mountSuspended(LoginPage, { route: '/admin/login' })
    await fill(w)
    expect(w.find('[role="alert"]').text()).toBe('E-mail ou senha incorretos.')
    expect((w.find('input[type="password"]').element as HTMLInputElement).value).toBe('')
    expect(useState('adminUser').value).toBeNull()
  })

  it('conta que não é staff vê "Acesso restrito à equipe"', async () => {
    loginResult = () => { throw fetchError(403, 'Acesso restrito à equipe') }
    const w = await mountSuspended(LoginPage, { route: '/admin/login' })
    await fill(w)
    expect(w.find('[role="alert"]').text()).toBe('Acesso restrito à equipe')
  })

  it('backend fora do ar mostra mensagem genérica sem vazar detalhe', async () => {
    loginResult = () => { throw fetchError(502, 'Traceback interno') }
    const w = await mountSuspended(LoginPage, { route: '/admin/login' })
    await fill(w)
    expect(w.find('[role="alert"]').text()).toBe('Erro no servidor. Tente novamente em instantes.')
  })
})

describe('ensureAdminSession (middleware)', () => {
  it('sem sessão (401) devolve o login com next', async () => {
    meResult = () => { throw fetchError(401, 'Sessão expirada') }
    expect(await ensureAdminSession('/admin/artigos?x=1')).toBe('/admin/login?next=%2Fadmin%2Fartigos%3Fx%3D1')
    expect(useState('adminUser').value).toBeNull()
  })
  it('não staff (403) também vai ao login', async () => {
    meResult = () => { throw fetchError(403, 'Acesso restrito à equipe') }
    expect(await ensureAdminSession('/admin')).toBe('/admin/login')
  })
  it('com sessão guarda o usuário e não consulta de novo', async () => {
    expect(await ensureAdminSession('/admin')).toBeNull()
    expect(useState('adminUser').value).toMatchObject({ id: 1 })
    meResult = () => { throw fetchError(401, 'x') }
    expect(await ensureAdminSession('/admin')).toBeNull() // cache
  })
})

describe('useAdminApi', () => {
  it('401 limpa o usuário e redireciona para o login; erro vem traduzido', async () => {
    registerEndpoint('/admin-api/articles', () => { throw fetchError(401, 'x') })
    registerEndpoint('/admin-api/validate', {
      method: 'POST',
      handler: () => { throw createError({ statusCode: 422, data: { detail: [{ type: 'missing', loc: ['body', 'payload', 'title'], msg: 'Field required' }] } }) },
    })
    useState('adminUser').value = staff
    const api = useAdminApi()
    await expect(api.post('/validate', {})).rejects.toMatchObject({ name: 'AdminApiError', status: 422, fields: { title: 'Campo obrigatório.' } })
    await expect(api.get('/articles')).rejects.toMatchObject({ status: 401 })
    expect(useState('adminUser').value).toBeNull()
    await vi.waitFor(() => expect(useRouter().currentRoute.value.path).toBe('/admin/login'))
  })
})

describe('painel', () => {
  it('mostra contagens, próximas execuções e execuções recentes', async () => {
    const w = await mountSuspended(DashboardPage, { route: '/admin' })
    await flushPromises()
    expect(w.find('h1').text()).toBe('Painel')
    const stats = Object.fromEntries(w.findAll('.stat').map((s) => [s.find('.label-text').text(), s.find('.value').text()]))
    expect(stats).toMatchObject({ Publicados: '10', 'Em revisão': '2', Rascunhos: '3', Agendados: '4', 'Falhas (7 dias)': '2', 'Agentes ativos': '2' })
    expect(w.text()).toContain('Agente Vendas')
    expect(w.text()).toContain('12/12/2026 09:00')
    expect(w.findAll('tbody tr')).toHaveLength(2)
    expect(w.text()).toContain('Falhou')
    expect(w.text()).toContain('Concluído')
    expect(w.text()).not.toContain('Cadastre uma chave')
  })

  it('sem credencial configurada avisa e linka para /admin/chaves', async () => {
    summaryResult = () => summary({ credentials: [{ provider: 'anthropic', configured: false }, { provider: 'openai', configured: false }] })
    const w = await mountSuspended(DashboardPage, { route: '/admin' })
    await flushPromises()
    const warn = w.find('a.warn')
    expect(warn.text()).toContain('Cadastre uma chave de API para os agentes funcionarem')
    expect(warn.attributes('href')).toBe('/admin/chaves')
  })

  it('endpoint falhando mostra aviso e permite tentar de novo', async () => {
    summaryResult = () => { throw fetchError(500, 'boom') }
    const w = await mountSuspended(DashboardPage, { route: '/admin' })
    await flushPromises()
    expect(w.find('[role="alert"]').text()).toContain('Não foi possível carregar o resumo')
    expect(w.find('.stat').exists()).toBe(false)
    summaryResult = () => summary()
    await w.find('[role="alert"] button').trigger('click')
    await flushPromises()
    expect(w.find('[role="alert"]').exists()).toBe(false)
    expect(w.find('.stat').exists()).toBe(true)
  })
})


describe('administradores', () => {
  it('cadastra uma conta e atualiza a lista', async () => {
    useState('adminUser').value = { ...staff, is_superuser: true }
    const w = await mountSuspended(AdministratorsPage, { route: '/admin/administradores' })
    await w.find('button').trigger('click')
    const [name, email, password, confirm] = w.findAll('form input')
    await name!.setValue('Editora')
    await email!.setValue('editora@example.com')
    await password!.setValue('Example-Password-123!')
    await confirm!.setValue('diferente')
    await w.find('form').trigger('submit')
    expect(w.text()).toContain('As senhas precisam ser iguais.')
    expect(lastAdministratorBody).toBeUndefined()
    await confirm!.setValue('Example-Password-123!')
    await w.find('form').trigger('submit')
    await vi.waitFor(() => expect(w.text()).toContain('editora@example.com'))
    expect(lastAdministratorBody).toMatchObject({ name: 'Editora', email: 'editora@example.com' })
    expect(w.text()).not.toContain('Example-Password-123!')
    w.unmount()
  })

  it('confirma desativação, reativação e promoção sem mostrar ações para a própria conta', async () => {
    useState('adminUser').value = { ...staff, is_superuser: true }
    administrators = [
      { ...staff, is_staff: true, is_superuser: true, is_active: true, joined_at: '2026-12-14T12:00:00Z' },
      { id: 3, name: 'Editora', email: 'editora@example.com', is_staff: true, is_superuser: false, is_active: true, joined_at: '2026-12-14T12:00:00Z' },
    ]
    const w = await mountSuspended(AdministratorsPage, { route: '/admin/administradores' })
    await vi.waitFor(() => expect(w.text()).toContain('Sua conta'))
    for (const [action, label] of [
      ['deactivate', 'Desativar'], ['reactivate', 'Reativar'], ['promote', 'Tornar superusuário'],
    ]) {
      await w.findAll('td button').find(button => button.text() === label)!.trigger('click')
      expect(w.find('dialog').text()).toContain('editora@example.com')
      expect(accessActions).not.toContain(action)
      await w.findAll('dialog button').at(-1)!.trigger('click')
      await vi.waitFor(() => {
        expect(accessActions).toContain(action)
        expect(w.findAll('td button').some(button => button.text() === label)).toBe(false)
      })
    }
    expect(w.findAll('tbody tr').at(-1)!.text()).toContain('Superusuário')
    w.unmount()
  })
})
