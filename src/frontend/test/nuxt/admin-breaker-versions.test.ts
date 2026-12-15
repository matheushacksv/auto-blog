import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { mountSuspended, registerEndpoint } from '@nuxt/test-utils/runtime'
import { flushPromises } from '@vue/test-utils'
import { getQuery, readBody } from 'h3'
import Bell from '~/components/admin/AdminNotificationBell.vue'
import AdminLayout from '~/layouts/admin.vue'
import WorkflowsPage from '~/pages/admin/fluxos/index.vue'
import WorkflowPage from '~/pages/admin/fluxos/[id].vue'
import AgentsPage from '~/pages/admin/agentes/index.vue'
import AgentPage from '~/pages/admin/agentes/[id].vue'
import DashboardPage from '~/pages/admin/index.vue'
import AdminArticleForm from '~/components/admin/AdminArticleForm.vue'
import { timeAgo } from '~/utils/notifications'
import { pausedBadge, recentFailures } from '~/utils/breaker'
import { parseApiError } from '~/utils/admin-errors'
import type { AdminNotification, NotificationList } from '~~/shared/types/notifications'
import type { ArticleVersionItem, VersionDiff } from '~~/shared/types/versions'
import { agentFx } from '../agents-fixtures'
import { stepKindsFx, workflowFx, workflowListFx } from '../workflows-fixtures'
import { apiError, articleDetail } from './_admin'

const NOW = Date.parse('2026-12-14T15:00:00Z')

const notif = (over: Partial<AdminNotification> = {}): AdminNotification => ({
  id: 1,
  kind: 'breaker_tripped',
  level: 'error',
  title: 'Fluxo pausado',
  body: '3 falhas seguidas; última: chave de API ausente',
  link: '/admin/fluxos/1',
  created_at: '2026-12-14T14:55:00Z',
  resolved_at: null,
  read: false,
  ...over,
})

let notifications: AdminNotification[] = []
let calls: { method: string; path: string; body?: unknown; query?: Record<string, unknown> }[] = []
let workflows = [workflowListFx()]
let agents = [agentFx()]
let workflowDetail = workflowFx()
let agentDetail = agentFx()
let versions: ArticleVersionItem[] = []
let diff: VersionDiff
let restoreError = false

const unreadCount = () => notifications.filter((n) => !n.read).length
const list = (): NotificationList => ({ items: notifications, unread_count: unreadCount() })

registerEndpoint('/admin-api/notifications', (e) => {
  calls.push({ method: 'GET', path: '/notifications', query: getQuery(e) })
  return list()
})
registerEndpoint('/admin-api/notifications/unread-count', () => ({ unread_count: unreadCount() }))
registerEndpoint('/admin-api/notifications/read-all', {
  method: 'POST',
  handler: () => {
    calls.push({ method: 'POST', path: '/notifications/read-all' })
    notifications = notifications.map((n) => ({ ...n, read: true }))
    return { ok: true }
  },
})
for (const id of [1, 2]) {
  registerEndpoint(`/admin-api/notifications/${id}/read`, {
    method: 'POST',
    handler: () => {
      calls.push({ method: 'POST', path: `/notifications/${id}/read` })
      notifications = notifications.map((n) => (n.id === id ? { ...n, read: true } : n))
      return { ok: true }
    },
  })
}

registerEndpoint('/admin-api/workflows', () => workflows)
registerEndpoint('/admin-api/workflows/step-kinds', () => stepKindsFx())
registerEndpoint('/admin-api/workflows/1', () => workflowDetail)
registerEndpoint('/admin-api/workflows/1/resume', {
  method: 'POST',
  handler: () => {
    calls.push({ method: 'POST', path: '/workflows/1/resume' })
    workflowDetail = { ...workflowDetail, consecutive_failures: 0, paused_at: null, paused_reason: '' }
    return workflowDetail
  },
})
registerEndpoint('/admin-api/workflow-runs', () => ({ items: [], count: 0, page: 1, page_size: 20 }))
registerEndpoint('/admin-api/agents', () => agents)
registerEndpoint('/admin-api/agents/providers', () => [])
registerEndpoint('/admin-api/agents/1', () => agentDetail)
registerEndpoint('/admin-api/agents/1/resume', {
  method: 'POST',
  handler: () => {
    calls.push({ method: 'POST', path: '/agents/1/resume' })
    agentDetail = { ...agentDetail, consecutive_failures: 0, paused_at: null, paused_reason: '' }
    return agentDetail
  },
})
registerEndpoint('/admin-api/jobs', () => ({ items: [], count: 0, page: 1, page_size: 20 }))
registerEndpoint('/admin-api/categories', () => [])
registerEndpoint('/admin-api/admin/summary', () => ({
  articles: { draft: 0, review: 0, published: 0, archived: 0, scheduled: 0 },
  testimonials: { draft: 0, published: 0 },
  agents: { total: 1, active: 1, scheduled: 0 },
  jobs: { pending: 0, running: 0, failed_last_7d: 0, succeeded_last_7d: 0 },
  next_runs: [],
  recent_jobs: [],
  credentials: [{ provider: 'anthropic', configured: true }],
}))
registerEndpoint('/admin-api/search-console/overview', () => ({ configured: false, last_sync_at: null, totals: { clicks: 0, impressions: 0, ctr: 0, position: null, clicks_prev: 0, impressions_prev: 0, position_prev: null }, top_pages: [], top_queries: [], opportunities: [], refresh_candidates: [] }))

registerEndpoint('/admin-api/articles/meu-artigo/versions', () => versions)
registerEndpoint('/admin-api/articles/meu-artigo/versions/3/diff', (e) => {
  calls.push({ method: 'GET', path: '/versions/3/diff', query: getQuery(e) })
  return diff
})
registerEndpoint('/admin-api/articles/meu-artigo/versions/3/restore', {
  method: 'POST',
  handler: () => {
    calls.push({ method: 'POST', path: '/versions/3/restore' })
    if (restoreError) throw apiError(409, { detail: 'version is current', code: 'version_is_current' })
    versions = [{ ...versions[0]!, number: 5, source: 'restore', note: 'Restaurada da versão 3' }, ...versions]
    return articleDetail({ title: 'Título da versão 3' })
  },
})
registerEndpoint('/admin-api/articles/meu-artigo', () => articleDetail())
registerEndpoint('/admin-api/articles/analyze', { method: 'POST', handler: async (e) => { await readBody(e); return {} } })
registerEndpoint('/admin-api/tags', () => [])

beforeAll(() => {
  useRouter().addRoute({ path: '/admin/:rest(.*)*', component: { render: () => null } })
})

const mounted: { unmount: () => void }[] = []
afterEach(() => {
  for (const w of mounted.splice(0)) w.unmount()
  vi.restoreAllMocks()
})
beforeEach(async () => {
  clearNuxtData()
  await clearError()
  useState('adminUser').value = { id: 1, email: 'ana@ge.com', name: 'Ana', is_staff: true }
  useState('adminToasts').value = []
  useState('adminNotifications').value = []
  useState('adminNotificationsUnread').value = 0
  vi.spyOn(Date, 'now').mockReturnValue(NOW)
  notifications = [notif(), notif({ id: 2, kind: 'approval_waiting', level: 'info', title: 'Aprovação pendente', body: 'Run 5', link: '/admin/revisao', created_at: '2026-12-14T12:00:00Z', read: true, resolved_at: '2026-12-14T13:00:00Z' })]
  calls = []
  workflows = [workflowListFx()]
  agents = [agentFx()]
  workflowDetail = workflowFx()
  agentDetail = agentFx()
  versions = []
  restoreError = false
})

async function mountPage(component: unknown, route: string, opts: Record<string, unknown> = {}) {
  const w = await mountSuspended(component as never, { route, attachTo: document.body, ...opts })
  mounted.push(w)
  return w
}
const confirmIn = async (w: Awaited<ReturnType<typeof mountPage>>, title: string, label: string) => {
  const dialog = w.findAll('dialog').find((d) => d.text().includes(title))!
  expect(dialog).toBeTruthy()
  await dialog.findAll('button').find((b) => b.text() === label)!.trigger('click')
  await flushPromises()
}

describe('utilitários', () => {
  it('timeAgo e textos do disjuntor', () => {
    expect(timeAgo('2026-12-14T14:59:40Z', NOW)).toBe('agora')
    expect(timeAgo('2026-12-14T14:55:00Z', NOW)).toBe('há 5 min')
    expect(timeAgo('2026-12-14T12:00:00Z', NOW)).toBe('há 3 h')
    expect(timeAgo('2026-12-12T12:00:00Z', NOW)).toBe('há 2 d')
    expect(pausedBadge({ consecutive_failures: 3, paused_at: 'x' })).toBe('Pausado: 3 falhas seguidas')
    expect(recentFailures({ consecutive_failures: 1 })).toBe('1 falha recente')
    expect(recentFailures({ consecutive_failures: 2 })).toBe('2 falhas recentes')
    expect(recentFailures({ consecutive_failures: 3, paused_at: 'x' })).toBe('')
  })
  it('version_is_current vira mensagem em pt-BR', () => {
    expect(parseApiError(409, { detail: 'x', code: 'version_is_current' }).message).toBe('Esta versão já é igual ao artigo atual.')
  })
})

describe('sino de avisos', () => {
  it('layout mostra a contagem de não lidos', async () => {
    const w = await mountPage(AdminLayout, '/admin')
    await vi.waitFor(() => expect(w.find('[data-testid="bell-count"]').text()).toBe('1'))
  })

  it('abre a lista com ícone, título, corpo, tempo e resolvidos esmaecidos', async () => {
    const w = await mountPage(Bell, '/admin')
    await w.find('[data-testid="bell"]').trigger('click')
    await vi.waitFor(() => expect(w.findAll('[data-notification]')).toHaveLength(2))
    const first = w.find('[data-notification="1"]')
    expect(first.text()).toContain('Fluxo pausado')
    expect(first.text()).toContain('3 falhas seguidas')
    expect(first.text()).toContain('há 5 min')
    expect(first.classes()).toContain('lv-error')
    expect(first.classes()).not.toContain('resolved')
    expect(w.find('[data-notification="2"]').classes()).toContain('resolved')
    expect(calls.find((c) => c.path === '/notifications')?.query?.limit).toBe('30')
  })

  it('clicar marca como lido e navega', async () => {
    const w = await mountPage(Bell, '/admin')
    await w.find('[data-testid="bell"]').trigger('click')
    await vi.waitFor(() => expect(w.find('[data-notification="1"]').exists()).toBe(true))
    await w.find('[data-notification="1"]').trigger('click')
    await vi.waitFor(() => expect(useRoute().path).toBe('/admin/fluxos/1'))
    expect(calls.some((c) => c.path === '/notifications/1/read')).toBe(true)
    expect(useState('adminNotificationsUnread').value).toBe(0)
    expect(w.find('[data-testid="bell-count"]').exists()).toBe(false)
  })

  it('Marcar todos como lidos zera o contador', async () => {
    const w = await mountPage(Bell, '/admin')
    await w.find('[data-testid="bell"]').trigger('click')
    await vi.waitFor(() => expect(w.find('[data-testid="bell-count"]').text()).toBe('1'))
    await w.findAll('button').find((b) => b.text() === 'Marcar todos como lidos')!.trigger('click')
    await vi.waitFor(() => expect(w.find('[data-testid="bell-count"]').exists()).toBe(false))
    expect(calls.some((c) => c.path === '/notifications/read-all')).toBe(true)
  })

  it('sem avisos mostra estado vazio', async () => {
    notifications = []
    const w = await mountPage(Bell, '/admin')
    await w.find('[data-testid="bell"]').trigger('click')
    await vi.waitFor(() => expect(w.text()).toContain('Nenhum aviso por enquanto.'))
  })
})

describe('disjuntor', () => {
  const pausedFlow = { consecutive_failures: 3, paused_at: '2026-12-14T14:00:00Z', paused_reason: '3 falhas seguidas; última: credential_missing' }

  it('lista de fluxos: selo vermelho e aviso de falha recente', async () => {
    workflows = [workflowListFx(pausedFlow), workflowListFx({ id: 2, name: 'Outro', consecutive_failures: 1 })]
    const w = await mountPage(WorkflowsPage, '/admin/fluxos')
    await vi.waitFor(() => expect(w.find('[data-testid="breaker-badge"]').exists()).toBe(true))
    expect(w.find('[data-testid="breaker-badge"]').text()).toBe('Pausado: 3 falhas seguidas')
    expect(w.find('[data-testid="breaker-recent"]').text()).toBe('1 falha recente')
  })

  it('página do fluxo: banner com motivo, Reativar com confirmação chama resume', async () => {
    workflowDetail = workflowFx(pausedFlow)
    const w = await mountPage(WorkflowPage, '/admin/fluxos/1')
    await vi.waitFor(() => expect(w.find('[data-testid="breaker-banner"]').exists()).toBe(true))
    expect(w.find('[data-testid="breaker-banner"]').text()).toContain('credential_missing')
    await w.find('[data-testid="breaker-banner"] .btn').trigger('click')
    expect(calls.some((c) => c.path === '/workflows/1/resume')).toBe(false)
    await confirmIn(w, 'Reativar o fluxo?', 'Reativar')
    expect(calls.some((c) => c.path === '/workflows/1/resume')).toBe(true)
    await vi.waitFor(() => expect(w.find('[data-testid="breaker-banner"]').exists()).toBe(false))
  })

  it('página do fluxo: falha recente sem pausar não mostra banner', async () => {
    workflowDetail = workflowFx({ consecutive_failures: 2 })
    const w = await mountPage(WorkflowPage, '/admin/fluxos/1')
    await vi.waitFor(() => expect(w.find('[data-testid="breaker-recent"]').text()).toBe('2 falhas recentes'))
    expect(w.find('[data-testid="breaker-banner"]').exists()).toBe(false)
  })

  it('lista de agentes: selo de pausado', async () => {
    agents = [agentFx({ consecutive_failures: 3, paused_at: '2026-12-14T14:00:00Z', paused_reason: 'x' })]
    const w = await mountPage(AgentsPage, '/admin/agentes')
    await vi.waitFor(() => expect(w.find('[data-testid="breaker-badge"]').text()).toBe('Pausado: 3 falhas seguidas'))
  })

  it('página do agente: banner e reativar', async () => {
    agentDetail = agentFx({ consecutive_failures: 3, paused_at: '2026-12-14T14:00:00Z', paused_reason: '3 falhas seguidas; última: credential_missing' })
    const w = await mountPage(AgentPage, '/admin/agentes/1')
    await vi.waitFor(() => expect(w.find('[data-testid="breaker-banner"]').exists()).toBe(true))
    await w.find('[data-testid="breaker-banner"] .btn').trigger('click')
    await confirmIn(w, 'Reativar o agente?', 'Reativar')
    expect(calls.some((c) => c.path === '/agents/1/resume')).toBe(true)
    await vi.waitFor(() => expect(w.find('[data-testid="breaker-banner"]').exists()).toBe(false))
  })

  it('painel: card de alerta lista fluxos e agentes pausados com links', async () => {
    workflows = [workflowListFx(pausedFlow)]
    agents = [agentFx({ paused_at: '2026-12-14T14:00:00Z', consecutive_failures: 3 })]
    const w = await mountPage(DashboardPage, '/admin')
    await vi.waitFor(() => expect(w.find('[data-testid="paused-card"]').exists()).toBe(true))
    const card = w.find('[data-testid="paused-card"]')
    expect(card.text()).toContain('2 itens pausados')
    expect(card.findAll('a').map((a) => a.attributes('href'))).toEqual(['/admin/fluxos/1', '/admin/agentes/1'])
  })

  it('painel: item com paused_link ganha link da execução que falhou', async () => {
    workflows = [workflowListFx({ ...pausedFlow, paused_link: '/admin/fluxos/execucoes/9' })]
    agents = [agentFx({ paused_at: '2026-12-14T14:00:00Z', consecutive_failures: 3 })]
    const w = await mountPage(DashboardPage, '/admin')
    await vi.waitFor(() => expect(w.find('[data-testid="paused-card"]').exists()).toBe(true))
    const links = w.findAll('[data-testid="paused-run-link"]')
    expect(links.map((a) => a.attributes('href'))).toEqual(['/admin/fluxos/execucoes/9'])
  })

  it('banner: link da execução só aparece com paused_link', async () => {
    workflowDetail = workflowFx({ ...pausedFlow, paused_link: '/admin/fluxos/execucoes/9' })
    const w = await mountPage(WorkflowPage, '/admin/fluxos/1')
    await vi.waitFor(() => expect(w.find('[data-testid="breaker-run-link"]').exists()).toBe(true))
    expect(w.find('[data-testid="breaker-run-link"]').attributes('href')).toBe('/admin/fluxos/execucoes/9')
    expect(w.find('[data-testid="breaker-run-link"]').text()).toBe('Ver execução que falhou')
  })

  it('banner: sem paused_link não mostra o link da execução', async () => {
    workflowDetail = workflowFx(pausedFlow)
    const w = await mountPage(WorkflowPage, '/admin/fluxos/1')
    await vi.waitFor(() => expect(w.find('[data-testid="breaker-banner"]').exists()).toBe(true))
    expect(w.find('[data-testid="breaker-run-link"]').exists()).toBe(false)
  })

  it('painel: sem itens pausados não mostra o card', async () => {
    const w = await mountPage(DashboardPage, '/admin')
    await vi.waitFor(() => expect(w.text()).toContain('Fluxos ativos'))
    expect(w.find('[data-testid="paused-card"]').exists()).toBe(false)
  })
})

describe('histórico de versões', () => {
  const v = (n: number, over: Partial<ArticleVersionItem> = {}): ArticleVersionItem => ({
    number: n, created_at: '2026-12-1' + n + 'T12:00:00Z', created_by: { name: 'Ana' }, source: 'human', note: '', title: 'Meu artigo', word_count: 100 * n, status: 'draft', ...over,
  })
  beforeEach(() => {
    versions = [v(4, { source: 'refresh', note: 'Atualização: cliques caíram 42%', created_by: null }), v(3, { source: 'ai_job' }), v(1, { source: 'workflow', note: 'Versão inicial' })]
    diff = {
      from: 3,
      to: 'current',
      fields: [{ field: 'title', before: 'Título antigo', after: 'Meu artigo' }, { field: 'tags', before: ['a'], after: ['a', 'b'] }],
      lines: [
        { op: 'equal', text: 'igual' },
        { op: 'delete', text: 'linha removida' },
        { op: 'insert', text: 'linha inserida' },
        { op: 'skip', count: 12 },
        { op: 'equal', text: 'fim' },
      ],
      stats: { added: 1, removed: 1 },
    }
  })

  async function open(dirty = false) {
    const w = await mountPage(AdminArticleForm, '/admin/artigos/meu-artigo', { props: { article: articleDetail() } })
    await vi.waitFor(() => expect(w.find('[data-testid="history-btn"]').text()).toContain('Histórico (3)'))
    if (dirty) {
      const title = w.find('input.a-control')
      await title.setValue('Título editado')
    }
    await w.find('[data-testid="history-btn"]').trigger('click')
    return w
  }

  it('lista versões com número, quem, origem em pt-BR, nota e palavras', async () => {
    const w = await open()
    const items = w.findAll('[data-version]')
    expect(items).toHaveLength(3)
    expect(items[0]!.text()).toContain('Versão 4')
    expect(items[0]!.text()).toContain('Atualização')
    expect(items[0]!.text()).toContain('cliques caíram 42%')
    expect(items[0]!.text()).toContain('400 palavras')
    expect(items[1]!.text()).toContain('Agente')
    expect(items[1]!.text()).toContain('Ana')
    expect(items[2]!.text()).toContain('Fluxo')
  })

  it('mostra o diff contra a atual: campos, linhas inseridas/removidas, skip e estatísticas', async () => {
    const w = await open()
    await w.find('[data-version="3"]').trigger('click')
    await vi.waitFor(() => expect(w.find('[data-testid="diff-lines"]').exists()).toBe(true))
    expect(calls.find((c) => c.path === '/versions/3/diff')?.query?.against).toBe('current')
    expect(w.find('[data-testid="diff-stats"]').text()).toBe('+1 −1')
    expect(w.find('[data-field="title"]').text()).toContain('Título antigo')
    expect(w.find('[data-field="tags"]').text()).toContain('a, b')
    expect(w.findAll('[data-op="insert"]')).toHaveLength(1)
    expect(w.findAll('[data-op="delete"]')).toHaveLength(1)
    expect(w.find('[data-op="skip"]').text()).toBe('… 12 linhas iguais')
  })

  it('comparar com outra versão envia against=<n>', async () => {
    const w = await open()
    await w.find('[data-version="3"]').trigger('click')
    await vi.waitFor(() => expect(w.find('[data-testid="diff-lines"]').exists()).toBe(true))
    await w.find('[data-testid="against"]').setValue('1')
    await vi.waitFor(() => expect(calls.filter((c) => c.path === '/versions/3/diff').at(-1)?.query?.against).toBe('1'))
  })

  it('restaura com confirmação, recarrega o artigo e a lista', async () => {
    const w = await open()
    await w.find('[data-version="3"]').trigger('click')
    await vi.waitFor(() => expect(w.find('[data-testid="diff-lines"]').exists()).toBe(true))
    await w.findAll('button').find((b) => b.text() === 'Restaurar esta versão')!.trigger('click')
    expect(calls.some((c) => c.path === '/versions/3/restore')).toBe(false)
    expect(w.find('[data-testid="dirty-warning"]').exists()).toBe(false)
    await confirmIn(w, 'Restaurar a versão 3?', 'Restaurar')
    expect(calls.some((c) => c.path === '/versions/3/restore')).toBe(true)
    await vi.waitFor(() => expect(w.find('[data-testid="history-btn"]').text()).toContain('Histórico (4)'))
    expect((w.find('input.a-control').element as HTMLInputElement).value).toBe('Título da versão 3')
  })

  it('avisa antes de restaurar com edição não salva', async () => {
    const w = await open(true)
    await w.find('[data-version="3"]').trigger('click')
    await vi.waitFor(() => expect(w.find('[data-testid="diff-lines"]').exists()).toBe(true))
    await w.findAll('button').find((b) => b.text() === 'Restaurar esta versão')!.trigger('click')
    expect(w.find('[data-testid="dirty-warning"]').text()).toContain('não salvas')
  })

  it('409 version_is_current mostra a mensagem e não recarrega', async () => {
    restoreError = true
    const w = await open()
    await w.find('[data-version="3"]').trigger('click')
    await vi.waitFor(() => expect(w.find('[data-testid="diff-lines"]').exists()).toBe(true))
    await w.findAll('button').find((b) => b.text() === 'Restaurar esta versão')!.trigger('click')
    await confirmIn(w, 'Restaurar a versão 3?', 'Restaurar')
    await vi.waitFor(() => expect(w.find('[role="alert"]').text()).toBe('Esta versão já é igual ao artigo atual.'))
    expect(w.find('[data-testid="history-btn"]').text()).toContain('Histórico (3)')
  })
})
