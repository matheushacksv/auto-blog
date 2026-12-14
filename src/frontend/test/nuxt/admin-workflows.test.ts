import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { mountSuspended, registerEndpoint } from '@nuxt/test-utils/runtime'
import { flushPromises } from '@vue/test-utils'
import { createError, getQuery, readBody, setResponseStatus } from 'h3'
import WorkflowsPage from '~/pages/admin/fluxos/index.vue'
import NewWorkflowPage from '~/pages/admin/fluxos/novo.vue'
import WorkflowPage from '~/pages/admin/fluxos/[id].vue'
import RunsPage from '~/pages/admin/fluxos/execucoes/index.vue'
import RunPage from '~/pages/admin/fluxos/execucoes/[id].vue'
import DashboardPage from '~/pages/admin/index.vue'
import type { AdminSummary } from '~~/shared/types/admin'
import type { WorkflowDetail, WorkflowListItem, WorkflowRunDetail, WorkflowRunListItem, WorkflowTemplate } from '~~/shared/types/workflows'
import { agentFx } from '../agents-fixtures'
import { runDetailFx, runFx, stepFx, stepKindsFx, stepRunFx, templateFx, workflowFx, workflowListFx } from '../workflows-fixtures'
import { byLabel } from './_admin'

let workflows: WorkflowListItem[] = []
let detail: WorkflowDetail = workflowFx()
let templates: WorkflowTemplate[] = [templateFx()]
let stepKinds = stepKindsFx()
let runs: WorkflowRunListItem[] = []
let runDetail: WorkflowRunDetail = runDetailFx()
let calls: { method: string; path: string; body: unknown }[] = []
let failNext: { status: number; data: unknown } | null = null
let summary: AdminSummary

const last = (method: string, path: string) => calls.filter((c) => c.method === method && c.path === path).at(-1)
const fail = () => {
  const f = failNext!
  failNext = null
  return createError({ statusCode: f.status, data: f.data })
}

registerEndpoint('/admin-api/agents', () => [agentFx()])
registerEndpoint('/admin-api/categories', () => [{ id: 3, name: 'Vendas', slug: 'vendas' }])
registerEndpoint('/admin-api/workflows/step-kinds', () => stepKinds)
registerEndpoint('/admin-api/workflows/templates', () => templates)

registerEndpoint('/admin-api/workflows', {
  method: 'GET',
  handler: () => workflows,
})
registerEndpoint('/admin-api/workflows', {
  method: 'POST',
  handler: async (event) => {
    const body = (await readBody(event)) as any
    calls.push({ method: 'POST', path: '/workflows', body })
    if (failNext) throw fail()
    setResponseStatus(event, 201)
    return workflowFx({ id: 9, name: body.name, steps: (body.steps ?? []).map((s: any, i: number) => ({ id: 100 + i, position: i, agent: null, ...s })) })
  },
})

registerEndpoint('/admin-api/workflows/1', {
  method: 'GET',
  handler: () => detail,
})
registerEndpoint('/admin-api/workflows/1', {
  method: 'PATCH',
  handler: async (event) => {
    const body = (await readBody(event)) as Partial<WorkflowDetail>
    calls.push({ method: 'PATCH', path: '/workflows/1', body })
    if (failNext) throw fail()
    detail = { ...detail, ...body } as WorkflowDetail
    return detail
  },
})
registerEndpoint('/admin-api/workflows/1', {
  method: 'DELETE',
  handler: (event) => {
    calls.push({ method: 'DELETE', path: '/workflows/1', body: null })
    setResponseStatus(event, 204)
    return null
  },
})
registerEndpoint('/admin-api/workflows/1/runs', {
  method: 'POST',
  handler: async (event) => {
    const body = await readBody(event)
    calls.push({ method: 'POST', path: '/workflows/1/runs', body })
    setResponseStatus(event, 201)
    return runFx({ id: 42, status: 'pending', ...body })
  },
})

registerEndpoint('/admin-api/workflow-runs', (event) => {
  const q = getQuery(event)
  let items = runs
  if (q.status) items = items.filter((r) => r.status === q.status)
  if (q.workflow_id) items = items.filter((r) => String(r.workflow.id) === q.workflow_id)
  return { items, count: items.length }
})
registerEndpoint('/admin-api/workflow-runs/5', () => runDetail)
for (const kind of ['cancel', 'retry'] as const) {
  registerEndpoint(`/admin-api/workflow-runs/5/${kind}`, {
    method: 'POST',
    handler: async (event) => {
      await readBody(event).catch(() => null)
      calls.push({ method: 'POST', path: `/workflow-runs/5/${kind}`, body: null })
      runDetail = { ...runDetail, status: kind === 'cancel' ? 'cancelled' : 'pending', current_step: null }
      return runDetail
    },
  })
}

registerEndpoint('/admin-api/admin/summary', () => summary)
registerEndpoint('/admin-api/search-console/overview', () => ({ configured: false, last_sync_at: null, totals: { clicks: 0, impressions: 0, ctr: 0, position: null, clicks_prev: 0, impressions_prev: 0, position_prev: null }, top_pages: [], top_queries: [], opportunities: [], refresh_candidates: [] }))

function emptySummary(): AdminSummary {
  return {
    articles: { draft: 0, review: 0, published: 0, archived: 0, scheduled: 0 },
    testimonials: { draft: 0, published: 0 },
    agents: { total: 1, active: 1, scheduled: 0 },
    jobs: { pending: 0, running: 0, failed_last_7d: 0, succeeded_last_7d: 0 },
    next_runs: [],
    recent_jobs: [],
    credentials: [{ provider: 'anthropic', configured: true }],
  }
}

beforeAll(() => {
  useRouter().addRoute({ path: '/admin/:rest(.*)*', component: { render: () => null } })
})

beforeEach(async () => {
  clearNuxtData()
  await clearError()
  useState('adminUser').value = { id: 1, email: 'ana@ge.com', name: 'Ana', is_staff: true }
  useState('adminToasts').value = []
  workflows = [workflowListFx()]
  detail = workflowFx()
  templates = [templateFx()]
  stepKinds = stepKindsFx()
  runs = [runFx()]
  runDetail = runDetailFx()
  calls = []
  failNext = null
  summary = emptySummary()
})

const initialWidth = window.innerWidth
const setWidth = (value: number) => Object.defineProperty(window, 'innerWidth', { value, writable: true, configurable: true })

const mounted: { unmount: () => void }[] = []
afterEach(() => {
  for (const w of mounted.splice(0)) w.unmount()
  vi.useRealTimers()
  setWidth(initialWidth)
})
const mountPage = async (component: unknown, route: string) => {
  const w = await mountSuspended(component as never, { route })
  mounted.push(w)
  return w
}

describe('lista de fluxos', () => {
  it('mostra mini-diagrama, agendamento, última execução e criador', async () => {
    workflows = [workflowListFx({ last_run: runFx({ status: 'succeeded', outcome: 'published' }) })]
    const w = await mountPage(WorkflowsPage, '/admin/fluxos')
    await vi.waitFor(() => expect(w.text()).toContain('Fluxo completo'))
    const diagram = w.find('[role="img"]')
    expect(diagram.attributes('aria-label')).toBe('Etapas: Pesquisa → Rascunho → Revisão → Publicação')
    expect(w.text()).toContain('Toda segunda às 09:00')
    expect(w.text()).toContain('próxima: 14/12/2026 09:00')
    expect(w.find('[data-status="succeeded"]').exists()).toBe(true)
    expect(w.text()).toContain('Publicado')
    expect(w.text()).toContain('4 etapas')
  })

  it('mostra o selo Atualização em um fluxo refresh', async () => {
    workflows = [workflowListFx({ mode: 'refresh', name: 'Atualizar artigos em queda' })]
    const w = await mountPage(WorkflowsPage, '/admin/fluxos')
    await vi.waitFor(() => expect(w.find('tbody tr').exists()).toBe(true))
    expect(w.find('.mode-badge').text()).toBe('Atualização')
    expect(w.find('tbody').text()).toContain('Atualizar artigos em queda')
  })

  it('o toggle de ativo é otimista e confirma com PATCH', async () => {
    const w = await mountPage(WorkflowsPage, '/admin/fluxos')
    await vi.waitFor(() => expect(w.find('tbody tr').exists()).toBe(true))
    const sw = w.find('tbody [role="switch"]')
    expect(sw.attributes('aria-checked')).toBe('true')
    await sw.trigger('click')
    await vi.waitFor(() => expect(last('PATCH', '/workflows/1')?.body).toEqual({ is_active: false }))
    await vi.waitFor(() => expect(w.find('tbody [role="switch"]').attributes('aria-checked')).toBe('false'))
  })

  it('"Novo fluxo" oferece os modelos e o caminho em branco', async () => {
    const w = await mountPage(WorkflowsPage, '/admin/fluxos')
    await vi.waitFor(() => expect(w.text()).toContain('Fluxo completo'))
    await w.findAll('button').find((b) => b.text() === 'Novo fluxo')!.trigger('click')
    await vi.waitFor(() => expect(w.find('dialog').text()).toContain('Fluxo completo'))
    expect(w.find('dialog').text()).toContain('3 etapas')
    await w.findAll('dialog .template').find((b) => b.text().includes('Fluxo completo'))!.trigger('click')
    await vi.waitFor(() => expect(useRouter().currentRoute.value.fullPath).toBe('/admin/fluxos/novo?template=completo'))
  })

  it('o template de atualização aparece na galeria', async () => {
    const base = templateFx()
    templates = [base, templateFx({
      key: 'atualizar-artigos',
      name: 'Atualizar artigos em queda',
      description: 'Pesquisa e atualiza artigos que perderam tráfego.',
      workflow: { ...base.workflow, mode: 'refresh' },
    })]
    const w = await mountPage(WorkflowsPage, '/admin/fluxos')
    await vi.waitFor(() => expect(w.find('tbody tr').exists()).toBe(true))
    await w.findAll('button').find((b) => b.text() === 'Novo fluxo')!.trigger('click')
    await vi.waitFor(() => expect(w.find('dialog').text()).toContain('Atualizar artigos em queda'))
    const template = w.findAll('dialog .template').find((b) => b.text().includes('Atualizar artigos em queda'))!
    expect(template.text()).toContain('Atualização')
    await template.trigger('click')
    await vi.waitFor(() => expect(useRouter().currentRoute.value.fullPath).toBe('/admin/fluxos/novo?template=atualizar-artigos'))
  })

  it('novo fluxo em branco vai para o editor vazio', async () => {
    const w = await mountPage(WorkflowsPage, '/admin/fluxos')
    await vi.waitFor(() => expect(w.find('tbody tr').exists()).toBe(true))
    await w.findAll('button').find((b) => b.text() === 'Novo fluxo')!.trigger('click')
    await vi.waitFor(() => expect(w.find('dialog').text()).toContain('Escolha um modelo'))
    await w.findAll('dialog .buttons button').at(-1)!.trigger('click')
    await vi.waitFor(() => expect(useRouter().currentRoute.value.fullPath).toBe('/admin/fluxos/novo'))
  })

  it('"Executar agora" envia tema e data de São Paulo em ISO', async () => {
    const w = await mountPage(WorkflowsPage, '/admin/fluxos')
    await vi.waitFor(() => expect(w.find('tbody tr').exists()).toBe(true))
    await w.findAll('button').find((b) => b.text().includes('Executar agora'))!.trigger('click')
    await flushPromises()
    const dlg = w.findAll('dialog').find((d) => d.text().includes('Executar Fluxo completo'))!
    await dlg.find('input[maxlength="300"]').setValue('Novo tema')
    await dlg.find('input[type="datetime-local"]').setValue('2099-01-02T09:00')
    await dlg.findAll('.buttons button').at(-1)!.trigger('click')
    await vi.waitFor(() => expect(last('POST', '/workflows/1/runs')?.body).toEqual({ topic: 'Novo tema', scheduled_for: '2099-01-02T12:00:00.000Z' }))
    await vi.waitFor(() => expect(w.text()).toContain('Execução #42 criada'))
    expect(w.find('a[href="/admin/fluxos/execucoes/42"]').exists()).toBe(true)
  })
})

describe('editor de fluxo — criar', () => {
  async function addStep(w: Awaited<ReturnType<typeof mountPage>>, kindLabel: string) {
    await w.findAll('button').find((b) => b.text() === 'Adicionar etapa')!.trigger('click')
    await vi.waitFor(() => expect(w.find('.picker').exists()).toBe(true))
    await w.findAll('.pick').find((b) => b.text().includes(kindLabel))!.trigger('click')
  }

  it('adiciona etapas, edita nome/chave e salva o payload', async () => {
    const w = await mountPage(NewWorkflowPage, '/admin/fluxos/novo')
    await vi.waitFor(() => expect(w.text()).toContain('Identidade'))
    await byLabel(w, 'Nome').setValue('Meu fluxo')

    await addStep(w, 'Pesquisa')
    await vi.waitFor(() => expect(w.find('.card[data-key="pesquisa"]').exists()).toBe(true))
    const editor = w.find('.editor')
    // O catálogo já traz max_visits: um único campo, com o rótulo e a dica nossos.
    expect(editor.findAll('label').filter((l) => l.text().startsWith('Limite de voltas'))).toHaveLength(1)
    expect(editor.text()).not.toContain('Máximo de visitas')
    expect(editor.text()).toContain('Quantas vezes esta etapa pode rodar antes de o fluxo mandar para revisão.')
    await editor.find('input[maxlength="80"]').setValue('Pesquisa inicial')
    await vi.waitFor(() => expect((w.find('.editor input[name="step-key"]').element as HTMLInputElement).value).toBe('pesquisa_inicial'))

    await addStep(w, 'Rascunho')
    await vi.waitFor(() => expect(w.find('.card[data-key="rascunho"]').exists()).toBe(true))

    // Primeira etapa: condição nota ≥ 80 → Rascunho e um "senão" para o fim.
    await w.find('.card[data-key="pesquisa_inicial"]').trigger('click')
    const editor1 = w.find('.editor')
    await editor1.findAll('button').find((b) => b.text() === 'Condição')!.trigger('click')
    await editor1.findAll('button').find((b) => b.text() === 'Senão')!.trigger('click')
    await vi.waitFor(() => expect(w.text()).toContain('nota ≥ 80 → Rascunho'))
    expect(w.text()).toContain('senão → Fim')

    await w.find('.wf-form').trigger('submit')
    await vi.waitFor(() => expect(last('POST', '/workflows')).toBeTruthy())
    const body = last('POST', '/workflows')!.body as any
    expect(body.name).toBe('Meu fluxo')
    expect(body.mode).toBe('new')
    expect(body.steps).toHaveLength(2)
    expect(body.steps[0]).toMatchObject({ key: 'pesquisa_inicial', name: 'Pesquisa inicial', kind: 'research', agent_id: 1 })
    expect(body.steps[0].transitions).toEqual([
      { when: { var: 'score', op: '>=', value: 80 }, goto: 'rascunho' },
      { when: null, goto: 'end' },
    ])
    expect(body.steps[1]).toMatchObject({ key: 'rascunho', kind: 'draft', config: { target_words: 1200, max_visits: 3 } })
  })

  it('seletor Tipo envia mode refresh', async () => {
    const w = await mountPage(NewWorkflowPage, '/admin/fluxos/novo')
    await vi.waitFor(() => expect(w.text()).toContain('Identidade'))
    await byLabel(w, 'Nome').setValue('Atualização semanal')
    expect((byLabel(w, 'Tipo').element as HTMLSelectElement).value).toBe('new')
    await byLabel(w, 'Tipo').setValue('refresh')
    await addStep(w, 'Publicação')
    await vi.waitFor(() => expect(w.find('.card[data-key="publicacao"]').exists()).toBe(true))
    await w.find('.wf-form').trigger('submit')

    await vi.waitFor(() => expect(last('POST', '/workflows')).toBeTruthy())
    expect((last('POST', '/workflows')!.body as any).mode).toBe('refresh')
  })

  it('sem max_visits no catálogo, o campo próprio aparece uma única vez', async () => {
    stepKinds = stepKindsFx(false)
    const w = await mountPage(NewWorkflowPage, '/admin/fluxos/novo')
    await vi.waitFor(() => expect(w.text()).toContain('Identidade'))
    await addStep(w, 'Pesquisa')
    await vi.waitFor(() => expect(w.find('.editor').exists()).toBe(true))
    expect(w.find('.editor').text()).toContain('Limite de voltas')
    expect(w.find('.editor').findAll('label').filter((l) => l.text().startsWith('Limite de voltas'))).toHaveLength(1)
    expect(w.find('.editor').text()).not.toContain('Máximo de visitas')
  })

  it('duplica, reordena e exclui etapas pelo diagrama', async () => {
    const w = await mountPage(NewWorkflowPage, '/admin/fluxos/novo')
    await vi.waitFor(() => expect(w.text()).toContain('Identidade'))
    await addStep(w, 'Pesquisa')
    await addStep(w, 'Publicação')
    await vi.waitFor(() => expect(w.find('.card[data-key="publicacao"]').exists()).toBe(true))

    await w.find('button[aria-label="Duplicar Pesquisa"]').trigger('click')
    await vi.waitFor(() => expect(w.find('.card[data-key="pesquisa_copia"]').exists()).toBe(true))
    expect(w.text()).toContain('Pesquisa (cópia)')

    await w.find('button[aria-label="Descer Pesquisa"]').trigger('click')
    await flushPromises()
    const keys = w.findAll('.card').map((c) => c.attributes('data-key'))
    expect(keys.indexOf('pesquisa')).toBeGreaterThan(keys.indexOf('pesquisa_copia'))

    await w.find('button[aria-label="Excluir Pesquisa (cópia)"]').trigger('click')
    await vi.waitFor(() => expect(w.find('.card[data-key="pesquisa_copia"]').exists()).toBe(false))
  })

  it('o + entre cartões insere no meio da trilha', async () => {
    const w = await mountPage(NewWorkflowPage, '/admin/fluxos/novo')
    await vi.waitFor(() => expect(w.text()).toContain('Identidade'))
    await addStep(w, 'Pesquisa')
    await addStep(w, 'Publicação')
    await vi.waitFor(() => expect(w.find('.card[data-key="publicacao"]').exists()).toBe(true))

    await w.find('button[aria-label="Adicionar etapa depois de Pesquisa"]').trigger('click')
    await vi.waitFor(() => expect(w.find('.picker').exists()).toBe(true))
    await w.findAll('.pick').find((b) => b.text().includes('Revisão'))!.trigger('click')
    await flushPromises()
    expect(w.findAll('.flow .card').map((c) => c.attributes('data-key'))).toEqual(['pesquisa', 'revisao', 'publicacao'])
  })

  it('não envia sem nome e sem etapas', async () => {
    const w = await mountPage(NewWorkflowPage, '/admin/fluxos/novo')
    await vi.waitFor(() => expect(w.text()).toContain('Identidade'))
    await w.find('.wf-form').trigger('submit')
    await flushPromises()
    expect(calls).toHaveLength(0)
    expect(w.text()).toContain('Informe o nome do fluxo.')
    expect(w.text()).toContain('Adicione pelo menos uma etapa.')
  })

  it('adiciona Aprovação manual sem agente, com prazo, Sem prazo e Ao expirar', async () => {
    const w = await mountPage(NewWorkflowPage, '/admin/fluxos/novo')
    await vi.waitFor(() => expect(w.text()).toContain('Identidade'))
    await byLabel(w, 'Nome').setValue('Fluxo revisado')
    await addStep(w, 'Aprovação manual')
    await vi.waitFor(() => expect(w.find('.card[data-key="aprovacao_manual"]').exists()).toBe(true))

    const card = () => w.find('.card[data-key="aprovacao_manual"]')
    expect(card().text()).toContain('Decisão do admin')
    expect(card().text()).toContain('Espera sem prazo e depois envia para revisão')

    const editor = w.find('.editor')
    expect(editor.findAll('label').some((l) => l.text().startsWith('Agente'))).toBe(false)
    expect(editor.text()).toContain('Sem prazo')
    expect((byLabel(w, 'Ao expirar').element as HTMLSelectElement).value).toBe('review')

    await byLabel(w, 'Prazo (horas)').setValue('48')
    await vi.waitFor(() => expect(card().text()).toContain('Espera até 48 h e depois envia para revisão'))
    await byLabel(w, 'Ao expirar').setValue('approve')
    await vi.waitFor(() => expect(card().text()).toContain('Espera até 48 h e depois segue como aprovado'))

    await byLabel(w, 'Sem prazo').setValue(true)
    await vi.waitFor(() => expect(card().text()).toContain('Espera sem prazo e depois segue como aprovado'))
    expect((byLabel(w, 'Sem prazo').element as HTMLInputElement).checked).toBe(true)
    await byLabel(w, 'Sem prazo').setValue(false)
    await vi.waitFor(() => expect((byLabel(w, 'Prazo (horas)').element as HTMLInputElement).value).toBe('48'))

    await w.find('.wf-form').trigger('submit')
    await vi.waitFor(() => expect(last('POST', '/workflows')).toBeTruthy())
    const body = last('POST', '/workflows')!.body as any
    expect(body.steps[0]).toMatchObject({ kind: 'approval', agent_id: null, config: { timeout_hours: 48, on_timeout: 'approve' } })
  })
})

describe('editor de fluxo — editar', () => {
  it('abre o mapa sem seleção e acompanha o destino de um retorno ao renomear a etapa', async () => {
    setWidth(1440)
    const w = await mountPage(WorkflowPage, '/admin/fluxos/1')
    await vi.waitFor(() => expect(w.find('.branch.loop').exists()).toBe(true))
    expect(w.find('.editor').exists()).toBe(false)
    expect(w.findAll('.connector.connected')).toHaveLength(3)
    await w.find('.branch.loop').trigger('click')
    expect(w.find('.node.selected .card').attributes('data-key')).toBe('rascunho')
    await w.find('.editor input[maxlength="80"]').setValue('Reescrever')
    expect(w.find('.branch.loop').text()).toContain('senão → Reescrever · máx 3x')
    await w.find('.editor .close').trigger('click')
    expect(w.find('.settings').isVisible()).toBe(true)
    await w.find('.wf-form').trigger('submit')
    await vi.waitFor(() => expect(last('PATCH', '/workflows/1')).toBeTruthy())
    const saved = last('PATCH', '/workflows/1')!.body as WorkflowDetail
    expect(saved.steps[2]!.transitions[1]!.goto).toBe('reescrever')
  })

  it('distingue avanço implícito, salto, fim e condições inalcançáveis', async () => {
    detail = workflowFx()
    detail.steps[0]!.transitions = [
      { when: { var: 'iteration', op: '>=', value: 2 }, goto: 'revisao' },
    ]
    detail.steps[2]!.transitions.unshift({ when: null, goto: 'end' })
    const w = await mountPage(WorkflowPage, '/admin/fluxos/1')
    await vi.waitFor(() => expect(w.find('.branch').exists()).toBe(true))
    const first = w.find('[data-step="pesquisa"]')
    expect(first.text()).toContain('senão → Rascunho')
    expect(first.find('.connected').exists()).toBe(true)
    const review = w.find('[data-step="revisao"]')
    expect(review.findAll('.branch')).toHaveLength(1)
    expect(review.find('.branch').text()).toBe('senão → Fim')
    expect(review.find('.connected').exists()).toBe(false)
    await first.find('.branch').trigger('click')
    expect(w.find('.node.selected .card').attributes('data-key')).toBe('revisao')
  })

  it('carrega o fluxo, mostra condições/loops e envia PATCH', async () => {
    const w = await mountPage(WorkflowPage, '/admin/fluxos/1')
    await vi.waitFor(() => expect(w.find('.card[data-key="revisao"]').exists()).toBe(true))
    expect(w.text()).toContain('nota ≥ 80 → Publicar')
    expect(w.text()).toContain('senão → Rascunho · máx 3x')
    expect(w.text()).toContain('Criado por Ana Souza em 01/12/2026 09:00.')
    expect(w.find('.card[data-key="publicar"]').text()).toContain('Automático')

    await byLabel(w, 'Nome').setValue('Fluxo renomeado')
    await w.find('.wf-form').trigger('submit')
    await vi.waitFor(() => expect(last('PATCH', '/workflows/1')).toBeTruthy())
    expect((last('PATCH', '/workflows/1')!.body as any).name).toBe('Fluxo renomeado')
    expect((last('PATCH', '/workflows/1')!.body as any).steps).toHaveLength(4)
  })

  it('sem nome do criador, esconde a linha "Criado por"', async () => {
    detail = workflowFx({ created_by: { id: 1, name: '' } })
    const w = await mountPage(WorkflowPage, '/admin/fluxos/1')
    await vi.waitFor(() => expect(w.find('.card[data-key="revisao"]').exists()).toBe(true))
    expect(w.text()).not.toContain('Criado por')
  })

  it('mostra problems do backend na etapa certa', async () => {
    detail = workflowFx({
      problems: [{ code: 'step_agent_not_found', step_key: 'rascunho', message: 'O agente desta etapa foi excluído.' }],
    })
    const w = await mountPage(WorkflowPage, '/admin/fluxos/1')
    await vi.waitFor(() => expect(w.find('.card[data-key="rascunho"]').exists()).toBe(true))
    expect(w.text()).toContain('O agente desta etapa foi excluído.')
    expect(w.find('.card[data-key="rascunho"]').classes()).toContain('invalid')
  })

  it('erro 422 steps.N.campo vira erro no cartão certo', async () => {
    const w = await mountPage(WorkflowPage, '/admin/fluxos/1')
    await vi.waitFor(() => expect(w.find('.card[data-key="rascunho"]').exists()).toBe(true))
    failNext = { status: 422, data: { detail: [{ type: 'step_key_duplicate', loc: ['body', 'steps', 1, 'key'], msg: 'duplicada' }] } }
    await w.find('.wf-form').trigger('submit')
    await vi.waitFor(() => expect(w.find('[data-step="rascunho"] .problems').exists()).toBe(true))
    expect(w.find('[data-step="rascunho"] .problems').text()).toContain('Já existe outra etapa com esta chave')
    expect(w.find('.card[data-key="rascunho"]').classes()).toContain('invalid')
  })

  it('exclui o fluxo depois de confirmar', async () => {
    const w = await mountPage(WorkflowPage, '/admin/fluxos/1')
    await vi.waitFor(() => expect(w.text()).toContain('Salvar alterações'))
    await w.findAll('button').find((b) => b.text().includes('Excluir'))!.trigger('click')
    await flushPromises()
    const dlg = w.findAll('dialog').find((d) => d.text().includes('Excluir este fluxo?'))!
    await dlg.findAll('.buttons button').at(-1)!.trigger('click')
    await vi.waitFor(() => expect(last('DELETE', '/workflows/1')).toBeTruthy())
    await vi.waitFor(() => expect(useRouter().currentRoute.value.path).toBe('/admin/fluxos'))
  })
})

describe('mobile', () => {
  it('editor da etapa fica logo abaixo do cartão escolhido e rola até ele', async () => {
    setWidth(390)
    const scroll = vi.fn()
    const originalScroll = Element.prototype.scrollIntoView
    Element.prototype.scrollIntoView = scroll
    try {
      const w = await mountPage(NewWorkflowPage, '/admin/fluxos/novo')
      await vi.waitFor(() => expect(w.text()).toContain('Identidade'))
      const add = async (label: string) => {
        await w.findAll('button').find((b) => b.text() === 'Adicionar etapa')!.trigger('click')
        await vi.waitFor(() => expect(w.find('.picker').exists()).toBe(true))
        await w.findAll('.pick').find((b) => b.text().includes(label))!.trigger('click')
      }
      await add('Pesquisa')
      await add('Publicação')
      await vi.waitFor(() => expect(w.find('[data-step="publicacao"] .editor').exists()).toBe(true))
      expect(w.find('.side').exists()).toBe(false)

      await w.find('.card[data-key="pesquisa"]').trigger('click')
      await vi.waitFor(() => expect(w.find('[data-step="pesquisa"] .editor').exists()).toBe(true))
      expect(w.find('[data-step="publicacao"] .editor').exists()).toBe(false)
      await vi.waitFor(() => expect(scroll).toHaveBeenCalled())
    } finally {
      Element.prototype.scrollIntoView = originalScroll
    }
  })

  it('saída da execução fica logo abaixo da etapa selecionada e rola até ela', async () => {
    setWidth(390)
    const scroll = vi.fn()
    const originalScroll = Element.prototype.scrollIntoView
    Element.prototype.scrollIntoView = scroll
    try {
      runDetail = runDetailFx({
        status: 'running',
        current_step: 'rascunho',
        steps: [
          stepRunFx(),
          stepRunFx({ id: 102, step_key: 'rascunho', step_name: 'Rascunho', kind: 'draft', iteration: 1, status: 'failed', error: 'Falha ao gerar', output: null }),
        ],
      })
      const w = await mountPage(RunPage, '/admin/fluxos/execucoes/5')
      await vi.waitFor(() => expect(w.find('[data-step="rascunho"] .inline-output').exists()).toBe(true))
      expect(w.find('aside.output').exists()).toBe(false)

      await w.find('.card[data-key="pesquisa"]').trigger('click')
      await vi.waitFor(() => expect(w.find('[data-step="pesquisa"] .inline-output').exists()).toBe(true))
      expect(w.find('[data-step="rascunho"] .inline-output').exists()).toBe(false)
      await vi.waitFor(() => expect(scroll).toHaveBeenCalled())
    } finally {
      Element.prototype.scrollIntoView = originalScroll
    }
  })
})

describe('execução do fluxo', () => {
  const detailWithSteps = (over: Partial<WorkflowRunDetail> = {}) => runDetailFx({
    status: 'running',
    current_step: 'rascunho',
    workflow_steps: [
      workflowFx().steps[0]!,
      workflowFx().steps[1]!,
      stepFx({ id: 15, position: 2, key: 'capa', name: 'Capa', kind: 'image', agent_id: null, agent: null, config: {} }),
      workflowFx().steps[2]!,
      workflowFx().steps[3]!,
    ],
    steps: [
      stepRunFx(),
      stepRunFx({ id: 102, step_key: 'rascunho', step_name: 'Rascunho', kind: 'draft', iteration: 1, output: { article: { title: 'Versão 1', excerpt: 'Resumo', content: '## Início\n\nTexto da versão 1.', meta_description: 'Meta', tags: ['vendas'] } } }),
      stepRunFx({ id: 103, step_key: 'rascunho', step_name: 'Rascunho', kind: 'draft', iteration: 2, status: 'failed', error: 'Falha ao gerar', output: { article: { title: 'Versão 2', content: '## Início\n\nTexto da versão 2.' } } }),
      stepRunFx({ id: 104, step_key: 'capa', step_name: 'Capa', kind: 'image', output: { cover_image_url: 'https://cdn.test/capa.webp', prompt: 'capa azul' } }),
      stepRunFx({ id: 105, step_key: 'revisao', step_name: 'Revisão', kind: 'review', output: { score: 82, approved: true, feedback: 'Bom texto, ajuste o título.', issues: ['Título genérico'] } }),
    ],
    ...over,
  })

  it('mostra o status e o número de voltas de cada etapa', async () => {
    runDetail = detailWithSteps()
    const w = await mountPage(RunPage, '/admin/fluxos/execucoes/5')
    await vi.waitFor(() => expect(w.find('.card[data-key="pesquisa"]').exists()).toBe(true))
    expect(w.find('.card[data-key="pesquisa"]').attributes('data-status')).toBe('succeeded')
    expect(w.find('.card[data-key="rascunho"]').attributes('data-status')).toBe('failed')
    expect(w.find('.card[data-key="capa"]').attributes('data-status')).toBe('succeeded')
    expect(w.find('.card[data-key="publicar"]').attributes('data-status')).toBe('pending')
    expect(w.find('.card[data-key="rascunho"]').text()).toContain('2 voltas')
    expect(w.find('.card[data-key="pesquisa"]').text()).toContain('Ok')
    expect(w.find('.card[data-key="rascunho"]').text()).toContain('Falhou')
    expect(w.find('.card[data-key="capa"]').text()).toContain('Ok')
    expect(w.find('.card[data-key="publicar"]').text()).toContain('Pendente')
    expect(w.text()).toContain('Atualizando automaticamente')
    // Já abre na etapa que falhou.
    expect(w.find('.output').text()).toContain('Rascunho')
    expect(w.find('.output').text()).toContain('2ª volta')
  })

  it('abre na etapa que está rodando quando nenhuma falhou', async () => {
    runDetail = runDetailFx({
      status: 'running',
      current_step: 'rascunho',
      steps: [
        stepRunFx(),
        stepRunFx({ id: 102, step_key: 'rascunho', step_name: 'Rascunho', kind: 'draft', status: 'running', output: null }),
      ],
    })
    const w = await mountPage(RunPage, '/admin/fluxos/execucoes/5')
    await vi.waitFor(() => expect(w.find('.output').exists()).toBe(true))
    expect(w.find('.output').text()).toContain('Rascunho')
  })

  it('sem falha nem etapa rodando, nenhum painel abre', async () => {
    runDetail = runDetailFx({
      status: 'succeeded',
      current_step: null,
      finished_at: '2026-12-11T12:05:00Z',
      steps: [stepRunFx()],
    })
    const w = await mountPage(RunPage, '/admin/fluxos/execucoes/5')
    await vi.waitFor(() => expect(w.find('.card[data-key="pesquisa"]').exists()).toBe(true))
    expect(w.find('.output').exists()).toBe(false)
    expect(w.find('.no-detail').exists()).toBe(true)
    expect(w.find('.facts').text()).toContain('Concluído')
    expect(w.find('.facts').text()).not.toContain('succeeded')
  })

  it('mostra o artigo alvo e o motivo de uma atualização', async () => {
    runDetail = runDetailFx({
      status: 'succeeded',
      outcome: 'published',
      current_step: null,
      target_article: { id: 31, slug: 'prospeccao', title: 'Prospecção comercial', status: 'published' },
      refresh: { reason: 'clicks_drop', metrics: { clicks_now: 58, clicks_prev: 100, position_now: 12, position_prev: 9 }, queries: [] },
      pending_refresh: true,
      previous_article: null,
      steps: [],
    })
    const w = await mountPage(RunPage, '/admin/fluxos/execucoes/5')
    await vi.waitFor(() => expect(w.find('[data-testid="refresh-target"]').exists()).toBe(true))
    expect(w.find('[data-testid="refresh-target"]').text()).toBe('Prospecção comercial')
    expect(w.find('[data-testid="refresh-target"] a').attributes('href')).toBe('/admin/artigos/prospeccao')
    expect(w.find('[data-testid="refresh-reason"]').text()).toBe('Cliques caíram 42%')
  })

  it('nothing_to_refresh aparece como Nada para atualizar', async () => {
    runDetail = runDetailFx({ status: 'succeeded', outcome: 'nothing_to_refresh', current_step: null, steps: [] })
    const w = await mountPage(RunPage, '/admin/fluxos/execucoes/5')
    await vi.waitFor(() => expect(w.find('.facts').text()).toContain('Nada para atualizar'))
    expect(w.find('.summary').text()).toContain('Nada para atualizar')
  })

  it('traduz credential_missing e mantém o texto cru em Detalhes técnicos', async () => {
    runDetail = runDetailFx({
      status: 'failed',
      current_step: null,
      error_code: 'credential_missing',
      error: "no API key configured for provider 'openai'",
      steps: [],
    })
    const w = await mountPage(RunPage, '/admin/fluxos/execucoes/5')
    await vi.waitFor(() => expect(w.find('[data-testid="run-error"]').exists()).toBe(true))
    expect(w.find('[data-testid="run-error"]').text()).toBe('Cadastre a chave da OpenAI em Chaves de API para continuar a execução.')
    expect(w.find('.errbox a[href="/admin/chaves"]').exists()).toBe(true)
    expect(w.find('.errbox details').text()).toContain('Detalhes técnicos')
    expect(w.find('.errbox details').text()).toContain("no API key configured for provider 'openai'")
  })

  it('traduz o erro da etapa de capa e liga para Chaves de API', async () => {
    runDetail = detailWithSteps({
      status: 'failed',
      current_step: null,
      steps: [
        stepRunFx({
          id: 104,
          step_key: 'capa',
          step_name: 'Capa',
          kind: 'image',
          status: 'failed',
          error: "no API key configured for provider 'openai'",
          output: null,
        }),
      ],
    })
    const w = await mountPage(RunPage, '/admin/fluxos/execucoes/5')
    await vi.waitFor(() => expect(w.find('[data-testid="step-error"]').exists()).toBe(true))
    expect(w.find('.output').text()).toContain('Cadastre a chave da OpenAI em Chaves de API para gerar capas.')
    expect(w.find('.output a[href="/admin/chaves"]').exists()).toBe(true)
    expect(w.find('.output details').text()).toContain("no API key configured for provider 'openai'")
  })

  it('clicar na etapa mostra notas, versões, capa e revisão', async () => {
    runDetail = detailWithSteps()
    const w = await mountPage(RunPage, '/admin/fluxos/execucoes/5')
    await vi.waitFor(() => expect(w.find('.card[data-key="pesquisa"]').exists()).toBe(true))

    await w.find('.card[data-key="pesquisa"]').trigger('click')
    await vi.waitFor(() => expect(w.find('.output').text()).toContain('Notas: funil em três etapas.'))

    await w.find('.card[data-key="rascunho"]').trigger('click')
    await vi.waitFor(() => expect(w.findAll('.step-output')).toHaveLength(2))
    expect(w.find('.output').text()).toContain('Versão 1')
    expect(w.find('.output').text()).toContain('Texto da versão 1.')
    expect(w.find('.output').text()).toContain('Texto da versão 2.')
    expect(w.find('.output').text()).toContain('1ª volta')
    expect(w.find('.output').text()).toContain('2ª volta')

    await w.find('.card[data-key="capa"]').trigger('click')
    await vi.waitFor(() => expect(w.find('.output img').attributes('src')).toBe('https://cdn.test/capa.webp'))

    await w.find('.card[data-key="revisao"]').trigger('click')
    await vi.waitFor(() => expect(w.find('.output').text()).toContain('Bom texto, ajuste o título.'))
    expect(w.find('.output').text()).toContain('82')
    expect(w.find('.output').text()).toContain('Aprovado')
    expect(w.find('.output').text()).toContain('Título genérico')
  })

  it('painel de revisão exibe a penalidade e as frases de slop', async () => {
    runDetail = detailWithSteps({
      status: 'running',
      current_step: 'revisao',
      steps: [
        stepRunFx({
          id: 105,
          step_key: 'revisao',
          step_name: 'Revisão',
          kind: 'review',
          output: {
            score: 74,
            approved: false,
            slop: { llm_score: 82, penalty: 8, hits: [{ phrase: 'no mundo atual', count: 2 }, { phrase: 'em suma', count: 1 }] },
          },
        }),
      ],
    })
    const w = await mountPage(RunPage, '/admin/fluxos/execucoes/5')
    await vi.waitFor(() => expect(w.find('[data-testid="review-slop"]').exists()).toBe(true))
    expect(w.find('[data-testid="review-slop"]').text()).toBe('Nota da IA: 82 · Penalidade por clichês: −8 · Nota final: 74')
    const hits = w.find('[data-testid="review-slop-hits"]')
    expect(hits.findAll('li').map((li) => li.text())).toEqual(['no mundo atual (2×)', 'em suma (1×)'])
  })

  it('painel de revisão decompõe todas as penalidades, afirmações sem fonte e duplicado', async () => {
    runDetail = detailWithSteps({
      status: 'running',
      current_step: 'revisao',
      steps: [stepRunFx({
        id: 105,
        step_key: 'revisao',
        step_name: 'Revisão',
        kind: 'review',
        output: {
          score: 34,
          approved: false,
          slop: { llm_score: 92, penalty: 8, hits: [{ phrase: 'no mundo atual', count: 1 }] },
          penalties: { slop: 8, fact_check: 25, experience: 10, duplicate: 15 },
          fact_check: { unsupported_claims: ['As vendas cresceram 300% em 2025.', 'Segundo um estudo, todo lead responde.'] },
          duplicate_of: { title: 'Prospecção para iniciantes', slug: 'prospeccao-iniciantes' },
        },
      })],
    })
    const w = await mountPage(RunPage, '/admin/fluxos/execucoes/5')
    await vi.waitFor(() => expect(w.find('[data-testid="review-score-breakdown"]').exists()).toBe(true))
    const rows = w.findAll('[data-testid="review-score-breakdown"] div').map((row) => [row.find('dt').text(), row.find('dd').text()])
    expect(rows).toEqual([
      ['Nota da IA', '92'],
      ['−clichês', '−8'],
      ['−sem fonte', '−25'],
      ['−sem experiência', '−10'],
      ['−tema duplicado', '−15'],
      ['Nota final', '34'],
    ])
    expect(w.findAll('[data-testid="unsupported-claims"] li').map((item) => item.text())).toEqual([
      'As vendas cresceram 300% em 2025.',
      'Segundo um estudo, todo lead responde.',
    ])
    const duplicate = w.find('[data-testid="duplicate-of"]')
    expect(duplicate.text()).toContain('Parecido com: Prospecção para iniciantes')
    expect(duplicate.find('a').attributes('href')).toBe('/artigos/prospeccao-iniciantes')
  })

  it('não atualiza sozinho quando a execução já terminou', async () => {
    runDetail = detailWithSteps({ status: 'succeeded', current_step: null, finished_at: '2026-12-11T12:05:00Z' })
    const setTimeoutSpy = vi.spyOn(globalThis, 'setTimeout')
    const w = await mountPage(RunPage, '/admin/fluxos/execucoes/5')
    await vi.waitFor(() => expect(w.find('.card[data-key="pesquisa"]').exists()).toBe(true))
    expect(w.text()).not.toContain('Atualizando automaticamente')
    expect(setTimeoutSpy.mock.calls.some((c) => c[1] === 3000)).toBe(false)
    setTimeoutSpy.mockRestore()
  })

  it('cancela uma execução na fila', async () => {
    runDetail = detailWithSteps({ status: 'pending', current_step: null })
    const w = await mountPage(RunPage, '/admin/fluxos/execucoes/5')
    await vi.waitFor(() => expect(w.find('.card[data-key="pesquisa"]').exists()).toBe(true))
    await w.findAll('button').find((b) => b.text() === 'Cancelar')!.trigger('click')
    await flushPromises()
    expect(w.find('dialog').text()).toContain('sai da fila')
    await w.findAll('dialog .buttons button').at(-1)!.trigger('click')
    await vi.waitFor(() => expect(last('POST', '/workflow-runs/5/cancel')).toBeTruthy())
    await vi.waitFor(() => expect(w.find('.summary [data-status="cancelled"]').exists()).toBe(true))
  })

  it('repete uma execução que falhou', async () => {
    runDetail = detailWithSteps({ status: 'failed', current_step: null, error: 'Falha na revisão', error_code: 'review_failed' })
    const w = await mountPage(RunPage, '/admin/fluxos/execucoes/5')
    await vi.waitFor(() => expect(w.find('[data-testid="run-error"]').exists()).toBe(true))
    expect(w.find('[data-testid="run-error"]').text()).toBe('Falha na revisão')
    await w.findAll('button').find((b) => b.text().includes('Tentar de novo'))!.trigger('click')
    await flushPromises()
    await w.findAll('dialog .buttons button').at(-1)!.trigger('click')
    await vi.waitFor(() => expect(last('POST', '/workflow-runs/5/retry')).toBeTruthy())
    await vi.waitFor(() => expect(w.find('.summary [data-status="pending"]').exists()).toBe(true))
  })

  const approvalStep = () => stepFx({
    id: 15, position: 2, key: 'aprovacao', name: 'Aprovação manual', kind: 'approval',
    agent_id: null, agent: null, config: { timeout_hours: 48, on_timeout: 'review' }, transitions: [],
  })

  it('status waiting aparece como Aguardando aprovação e a etapa em espera oferece Revisar agora', async () => {
    runDetail = runDetailFx({
      status: 'waiting',
      current_step: 'aprovacao',
      workflow_steps: [workflowFx().steps[0]!, workflowFx().steps[1]!, approvalStep(), workflowFx().steps[3]!],
      steps: [
        stepRunFx(),
        stepRunFx({ id: 102, step_key: 'rascunho', step_name: 'Rascunho', kind: 'draft' }),
        stepRunFx({ id: 106, step_key: 'aprovacao', step_name: 'Aprovação manual', kind: 'approval', status: 'waiting', output: {} }),
      ],
    })
    const w = await mountPage(RunPage, '/admin/fluxos/execucoes/5')
    await vi.waitFor(() => expect(w.find('.card[data-key="aprovacao"]').exists()).toBe(true))
    expect(w.find('.summary [data-status="waiting"]').text()).toBe('Aguardando aprovação')
    expect(w.find('.card[data-key="aprovacao"]').attributes('data-status')).toBe('waiting')
    expect(w.find('.card[data-key="aprovacao"]').text()).toContain('Aguardando aprovação')
    await vi.waitFor(() => expect(w.find('.output').text()).toContain('Aguardando aprovação do admin.'))
    const link = w.findAll('a').find((a) => a.text().includes('Revisar agora'))
    expect(link?.attributes('href')).toBe('/admin/revisao?run=5')
  })

  it('etapa de aprovação já decidida mostra quem decidiu, a decisão e o comentário', async () => {
    runDetail = runDetailFx({
      status: 'running',
      current_step: null,
      workflow_steps: [approvalStep()],
      steps: [stepRunFx({
        id: 106, step_key: 'aprovacao', step_name: 'Aprovação manual', kind: 'approval', status: 'succeeded',
        output: { decision: 'changes', decided_by: { id: 1, name: 'Ana Souza' }, decided_at: '2026-12-11T12:05:00Z', comment: 'Ajuste o título.' },
      })],
    })
    const w = await mountPage(RunPage, '/admin/fluxos/execucoes/5')
    await vi.waitFor(() => expect(w.find('.card[data-key="aprovacao"]').exists()).toBe(true))
    await w.find('.card[data-key="aprovacao"]').trigger('click')
    await vi.waitFor(() => expect(w.find('[data-testid="approval-decision"]').exists()).toBe(true))
    const output = w.find('.output').text()
    expect(output).toContain('Ajustes solicitados')
    expect(w.find('[data-testid="approval-decided-by"]').text()).toBe('Decidido por Ana Souza')
    expect(w.find('[data-testid="approval-comment"]').text()).toContain('Ajuste o título.')
  })

  it('decisão automática por prazo aparece sem nome de usuário', async () => {
    runDetail = runDetailFx({
      status: 'running',
      current_step: null,
      workflow_steps: [approvalStep()],
      steps: [stepRunFx({
        id: 106, step_key: 'aprovacao', step_name: 'Aprovação manual', kind: 'approval', status: 'succeeded',
        output: { decision: 'timeout_approve', decided_by: null, decided_at: '2026-12-13T12:05:00Z' },
      })],
    })
    const w = await mountPage(RunPage, '/admin/fluxos/execucoes/5')
    await vi.waitFor(() => expect(w.find('.card[data-key="aprovacao"]').exists()).toBe(true))
    await w.find('.card[data-key="aprovacao"]').trigger('click')
    await vi.waitFor(() => expect(w.find('[data-testid="approval-decision"]').exists()).toBe(true))
    expect(w.find('[data-testid="approval-decision"]').text()).toContain('Aprovado por prazo')
    expect(w.find('[data-testid="approval-decided-by"]').text()).toBe('Decidido automaticamente por prazo')
  })
})

describe('lista de execuções dos fluxos', () => {
  it('filtra por status na URL e abre o detalhe ao clicar', async () => {
    runs = [
      runFx({ id: 5, status: 'failed', error: 'x' }),
      runFx({ id: 6, status: 'succeeded', workflow: { id: 2, name: 'Outro fluxo' } }),
    ]
    const w = await mountPage(RunsPage, '/admin/fluxos/execucoes?status=failed')
    await vi.waitFor(() => expect(w.findAll('tbody tr')).toHaveLength(1))
    expect(w.find('tbody').text()).toContain('Fluxo completo')
    await w.find('select').setValue('succeeded')
    await vi.waitFor(() => expect(useRouter().currentRoute.value.query.status).toBe('succeeded'))
    await vi.waitFor(() => expect(w.findAll('tbody tr')).toHaveLength(1))
    expect(w.find('tbody').text()).toContain('Outro fluxo')
    await w.find('tbody tr').trigger('click')
    await vi.waitFor(() => expect(useRouter().currentRoute.value.path).toBe('/admin/fluxos/execucoes/6'))
  })
})

describe('painel: contador de fluxos', () => {
  it('mostra quantos fluxos estão ativos', async () => {
    workflows = [workflowListFx({ id: 1 }), workflowListFx({ id: 2 }), workflowListFx({ id: 3, is_active: false })]
    const w = await mountPage(DashboardPage, '/admin')
    await vi.waitFor(() => expect(w.text()).toContain('Fluxos ativos'))
    const stat = w.findAll('.stat').find((s) => s.text().includes('Fluxos ativos'))!
    expect(stat.find('.value').text()).toBe('2')
    expect(stat.attributes('href')).toBe('/admin/fluxos')
    expect(stat.text()).toContain('3 no total')
  })
})
