import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { mountSuspended, registerEndpoint } from '@nuxt/test-utils/runtime'
import { createError, readBody } from 'h3'
import WorkflowPage from '~/pages/admin/fluxos/[id].vue'
import AdminWorkflowDiagram from '~/components/admin/AdminWorkflowDiagram.vue'
import type { SimulationResult, WorkflowDetail } from '~~/shared/types/workflows'
import { agentFx } from '../agents-fixtures'
import { stepKindsFx, workflowFx } from '../workflows-fixtures'

let detail: WorkflowDetail = workflowFx()
let sims: any[] = []
let result: SimulationResult
let failSim = false

registerEndpoint('/admin-api/agents', () => [agentFx()])
registerEndpoint('/admin-api/categories', () => [])
registerEndpoint('/admin-api/workflows/step-kinds', () => stepKindsFx())
registerEndpoint('/admin-api/workflow-runs', () => ({ items: [], count: 0 }))
registerEndpoint('/admin-api/workflows/1', { method: 'GET', handler: () => detail })
registerEndpoint('/admin-api/workflows/simulate', {
  method: 'POST',
  handler: async (event) => {
    sims.push(await readBody(event))
    if (failSim) throw createError({ statusCode: 500, data: {} })
    return result
  },
})

const okResult = (): SimulationResult => ({
  valid: true,
  problems: [],
  path: [
    { index: 0, step_key: 'pesquisa', step_name: 'Pesquisa', kind: 'research', visit: 1, vars: { iteration: 1 }, decision: null, next: 'rascunho', reason: 'segue para Rascunho' },
    { index: 1, step_key: 'rascunho', step_name: 'Rascunho', kind: 'draft', visit: 1, vars: { iteration: 1, word_count: 1200 }, decision: null, next: 'revisao', reason: 'segue para Revisão' },
    { index: 2, step_key: 'revisao', step_name: 'Revisão', kind: 'review', visit: 1, vars: { iteration: 1, score: 62 }, decision: null, next: 'rascunho', reason: 'nota 62 < 80 → Rascunho' },
    { index: 3, step_key: 'rascunho', step_name: 'Rascunho', kind: 'draft', visit: 2, vars: { iteration: 2, word_count: 1200 }, decision: null, next: 'revisao', reason: 'segue para Revisão' },
    { index: 4, step_key: 'revisao', step_name: 'Revisão', kind: 'review', visit: 2, vars: { iteration: 2, score: 86 }, decision: null, next: 'publicar', reason: 'nota 86 ≥ 80 → Publicar' },
    { index: 5, step_key: 'publicar', step_name: 'Publicar', kind: 'publish', visit: 1, vars: { iteration: 1 }, decision: null, next: 'end', reason: 'fim do fluxo' },
  ],
  outcome: 'published',
  summary: 'O artigo foi publicado após 2 revisões.',
  warnings: ['Etapa de capa sem chave da OpenAI.'],
})

beforeAll(() => {
  useRouter().addRoute({ path: '/admin/:rest(.*)*', component: { render: () => null } })
})
beforeEach(async () => {
  clearNuxtData()
  await clearError()
  useState('adminUser').value = { id: 1, email: 'ana@ge.com', name: 'Ana', is_staff: true }
  useState('adminToasts').value = []
  detail = workflowFx()
  sims = []
  failSim = false
  result = okResult()
})

const initialWidth = window.innerWidth
const setWidth = (value: number) => Object.defineProperty(window, 'innerWidth', { value, writable: true, configurable: true })
const mounted: { unmount: () => void }[] = []
afterEach(() => {
  for (const w of mounted.splice(0)) w.unmount()
  setWidth(initialWidth)
})
async function open(width = 1440) {
  setWidth(width)
  const w = await mountSuspended(WorkflowPage as never, { route: '/admin/fluxos/1' })
  mounted.push(w)
  await vi.waitFor(() => expect(w.find('.node').exists()).toBe(true))
  const simBtn = () => w.findAll('button').find((b) => b.text() === 'Simular')!
  await simBtn().trigger('click')
  await vi.waitFor(() => expect(w.find('.sim').exists()).toBe(true))
  return w
}
const runBtn = (w: any) => w.findAll('button').find((b: any) => b.text().includes('Rodar simulação'))
async function run(w: any) {
  await runBtn(w).trigger('click')
  await vi.waitFor(() => expect(w.find('.result').exists()).toBe(true))
}

describe('simulação de fluxo', () => {
  it('mostra o aviso de custo zero e o cenário padrão', async () => {
    const w = await open()
    expect(w.find('.sim').text()).toContain('Simulação sem custo: nenhuma IA é chamada')
    expect((w.find('input[aria-label="Nota da visita 1"]').element as HTMLInputElement).value).toBe('85')
  })

  it('envia os passos atuais (não salvos) e o cenário', async () => {
    const w = await open()
    // edita o nome do fluxo sem salvar e confirma que os passos vão no corpo
    await w.findAll('button').find((b: any) => b.text() === 'Pedir ajustes')?.trigger('click')
    await w.find('[aria-label="Adicionar nota"]').trigger('click')
    await w.find('input[aria-label="Nota da visita 2"]').setValue('92')
    await w.find('input[type="range"]').setValue('15')
    await w.find('.check input').setValue(false)
    await run(w)
    expect(sims).toHaveLength(1)
    const body = sims[0]
    expect(body.mode).toBe('new')
    expect(body.steps.map((s: any) => s.key)).toEqual(['pesquisa', 'rascunho', 'revisao', 'publicar'])
    expect(body.steps[2].transitions[0]).toEqual({ when: { var: 'score', op: '>=', value: 80 }, goto: 'publicar' })
    expect(body.scenario).toEqual({ review_scores: [85, 92], approvals: ['approve'], has_cover: false, penalties: 15 })
  })

  it('atalhos de cenário preenchem as notas', async () => {
    const w = await open()
    const click = async (label: string) => w.findAll('.shortcuts button').find((b: any) => b.text() === label)!.trigger('click')
    await click('Reprovado e corrigido')
    expect(w.findAll('input.score').map((i: any) => (i.element as HTMLInputElement).value)).toEqual(['62', '86'])
    await click('Sempre reprovado')
    expect(w.findAll('input.score').map((i: any) => (i.element as HTMLInputElement).value)).toEqual(['50'])
    await click('Tudo aprovado')
    expect(w.findAll('input.score').map((i: any) => (i.element as HTMLInputElement).value)).toEqual(['90'])
  })

  it('decisões da aprovação são selects por visita', async () => {
    const w = await open()
    await w.find('[aria-label="Adicionar decisão"]').trigger('click')
    const sel = w.find('select[aria-label="Decisão da visita 2"]')
    expect(sel.findAll('option').map((o: any) => o.text())).toEqual(['Aprovar', 'Pedir ajustes', 'Rejeitar', 'Expirar'])
    await sel.setValue('reject')
    await run(w)
    expect(sims[0].scenario.approvals).toEqual(['approve', 'reject'])
  })

  it('renderiza o caminho numerado, o outcome, o resumo e os avisos', async () => {
    const w = await open()
    await run(w)
    const steps = w.findAll('.timeline .step')
    expect(steps).toHaveLength(6)
    expect(steps[2]!.text()).toContain('nota 62 < 80 → Rascunho')
    expect(steps[0]!.find('.n').text()).toBe('1')
    expect(w.find('.outcome').text()).toContain('Publicado')
    expect(w.find('.summary').text()).toBe('O artigo foi publicado após 2 revisões.')
    expect(w.find('.warnings').text()).toContain('Etapa de capa sem chave da OpenAI.')
  })

  it('destaca etapas visitadas com badge de visitas, setas e esmaece o resto', async () => {
    result = { ...okResult(), path: okResult().path.slice(0, 3) }
    const w = await open()
    await run(w)
    await vi.waitFor(() => expect(w.find('[data-step="rascunho"] .visit-badge').exists()).toBe(true))
    expect(w.find('[data-step="rascunho"] .visit-badge').text()).toBe('1')
    expect(w.find('[data-step="pesquisa"] .node').classes()).toContain('visited')
    expect(w.find('[data-step="publicar"] .node').classes()).toContain('dim')
    expect(w.find('[data-step="publicar"] .visit-badge').exists()).toBe(false)
    expect(w.findAll('.connector.hit').length).toBeGreaterThan(0)
    expect(w.find('[data-step="revisao"] .branch.loop').classes()).toContain('hit')
  })

  it('badge lista várias visitas e "Limpar simulação" volta ao normal', async () => {
    const w = await open()
    await run(w)
    await vi.waitFor(() => expect(w.find('[data-step="rascunho"] .visit-badge').text()).toBe('1,2'))
    const clear = w.findAll('button').find((b: any) => b.text() === 'Limpar simulação')!
    await clear.trigger('click')
    expect(w.find('.visit-badge').exists()).toBe(false)
    expect(w.find('.node.dim').exists()).toBe(false)
    expect(w.find('.result').exists()).toBe(false)
  })

  it('fechar o painel remove o destaque', async () => {
    const w = await open()
    await run(w)
    await vi.waitFor(() => expect(w.find('.visit-badge').exists()).toBe(true))
    await w.findAll('.sim .head button').find((b: any) => b.text() === 'Fechar')!.trigger('click')
    expect(w.find('.sim').exists()).toBe(false)
    expect(w.find('.visit-badge').exists()).toBe(false)
  })

  it('fluxo inválido mostra os problemas e não destaca o diagrama', async () => {
    result = { valid: false, problems: [{ code: 'x', step_key: 'revisao', message: 'Etapa sem agente.' }], path: [], outcome: 'draft', summary: '', warnings: [] }
    const w = await open()
    await run(w)
    expect(w.find('.problems').text()).toContain('Etapa sem agente.')
    expect(w.find('.visit-badge').exists()).toBe(false)
    expect(w.find('.node.dim').exists()).toBe(false)
  })

  it('loop_limit aparece em destaque', async () => {
    result = { ...okResult(), outcome: 'loop_limit' }
    const w = await open()
    await run(w)
    expect(w.find('.outcome').attributes('data-outcome')).toBe('loop_limit')
    expect(w.find('.outcome').text()).toContain('Limite de passos')
  })

  it('erro da API mostra alerta', async () => {
    failSim = true
    const w = await open()
    await runBtn(w).trigger('click')
    await vi.waitFor(() => expect(w.find('.sim [role="alert"]').exists()).toBe(true))
  })

  it('no mobile o painel vira drawer', async () => {
    const w = await open(390)
    expect(w.find('.sim-wrap').classes()).toContain('drawer')
  })
})

describe('AdminWorkflowDiagram highlight', () => {
  const steps = workflowFx().steps
  it('sem highlight nada é esmaecido nem tem badge', async () => {
    const w = await mountSuspended(AdminWorkflowDiagram, { props: { steps } })
    expect(w.find('.node.dim').exists()).toBe(false)
    expect(w.find('.visit-badge').exists()).toBe(false)
  })
  it('com highlight marca visitadas e esmaece as demais', async () => {
    const w = await mountSuspended(AdminWorkflowDiagram, {
      props: { steps, highlight: { visits: { pesquisa: [1], rascunho: [1, 2] }, edges: ['pesquisa→rascunho'] } },
    })
    expect(w.findAll('.node.visited')).toHaveLength(2)
    expect(w.findAll('.node.dim')).toHaveLength(2)
    expect(w.find('[data-step="rascunho"] .visit-badge').text()).toBe('1,2')
    expect(w.findAll('.connector.hit')).toHaveLength(1)
  })
})
