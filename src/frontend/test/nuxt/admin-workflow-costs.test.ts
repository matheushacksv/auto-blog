import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { mountSuspended, registerEndpoint } from '@nuxt/test-utils/runtime'
import { createError, readBody } from 'h3'
import WorkflowPage from '~/pages/admin/fluxos/[id].vue'
import RunPage from '~/pages/admin/fluxos/execucoes/[id].vue'
import type { WorkflowDetail, WorkflowEstimate, WorkflowRunDetail } from '~~/shared/types/workflows'
import { agentFx } from '../agents-fixtures'
import { runDetailFx, stepKindsFx, stepRunFx, workflowFx } from '../workflows-fixtures'

let detail: WorkflowDetail = workflowFx()
let estimate: WorkflowEstimate
let failEstimate = false
let estimateBodies: any[] = []
let patches: any[] = []
let runDetail: WorkflowRunDetail = runDetailFx()

registerEndpoint('/admin-api/agents', () => [agentFx({ model: 'claude-sonnet-5-5', effort: 'medium' })])
registerEndpoint('/admin-api/categories', () => [])
registerEndpoint('/admin-api/personas', () => [])
registerEndpoint('/admin-api/agents/providers', () => [
  { provider: 'anthropic', label: 'Anthropic', default_model: 'claude-sonnet-5-5', models: ['claude-opus-5-5', 'claude-sonnet-5-5', 'claude-haiku-5-5'], has_credential: true },
])
registerEndpoint('/admin-api/workflows/step-kinds', () => stepKindsFx())
registerEndpoint('/admin-api/workflow-runs', () => ({ items: [], count: 0 }))
registerEndpoint('/admin-api/workflows/1', { method: 'GET', handler: () => detail })
registerEndpoint('/admin-api/workflows/1', {
  method: 'PATCH',
  handler: async (event) => {
    patches.push(await readBody(event))
    return detail
  },
})
registerEndpoint('/admin-api/workflows/estimate', {
  method: 'POST',
  handler: async (event) => {
    estimateBodies.push(await readBody(event))
    if (failEstimate) throw createError({ statusCode: 500, data: {} })
    return estimate
  },
})
registerEndpoint('/admin-api/workflow-runs/5', () => runDetail)

const okEstimate = (): WorkflowEstimate => ({
  steps: [
    { key: 'pesquisa', kind: 'research', model: 'claude-sonnet-5-5', effort: 'medium', input_tokens: 120000, output_tokens: 12000, usd: '0.36', basis: 'history', samples: 7, repeats: { min: 1, max: 1 } },
    { key: 'rascunho', kind: 'draft', model: 'claude-sonnet-5-5', effort: 'medium', input_tokens: 16000, output_tokens: 9000, usd: '0.12', basis: 'default', samples: 0, repeats: { min: 1, max: 3 } },
  ],
  total_min_usd: '0.42',
  total_max_usd: '0.71',
  notes: ['A pesquisa inclui até 5 buscas na web (US$ 0,05).'],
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
  estimate = okEstimate()
  failEstimate = false
  estimateBodies = []
  patches = []
  runDetail = runDetailFx()
})

const initialWidth = window.innerWidth
const mounted: { unmount: () => void }[] = []
afterEach(() => {
  for (const w of mounted.splice(0)) w.unmount()
  Object.defineProperty(window, 'innerWidth', { value: initialWidth, writable: true, configurable: true })
})
const mountPage = async (component: unknown, route: string) => {
  Object.defineProperty(window, 'innerWidth', { value: 1440, writable: true, configurable: true })
  const w = await mountSuspended(component as never, { route })
  mounted.push(w)
  return w
}
const nbsp = (s: string) => s.replace(/ /g, ' ')

describe('custo estimado no editor', () => {
  it('mostra faixa total, selo por etapa e notas', async () => {
    const w = await mountPage(WorkflowPage, '/admin/fluxos/1')
    await vi.waitFor(() => expect(w.find('[data-testid="cost-bar"]').text()).toContain('US$ 0,42 – 0,71'), { timeout: 3000 })
    const bar = w.find('[data-testid="cost-bar"]')
    expect(bar.text()).toContain('Custo estimado por artigo')
    expect(bar.text()).toContain('mínimo sem reescrita; máximo com todas as reescritas'.replace('m', 'M'))
    expect(bar.find('details').text()).toContain('até 5 buscas')
    expect(nbsp(w.find('[data-step="pesquisa"] .cost').text())).toBe('≈ US$ 0,36')
    expect(w.find('[data-step="publicar"] .cost').exists()).toBe(false)
    expect(estimateBodies.at(-1).mode).toBe('new')
    expect(estimateBodies.at(-1).steps).toHaveLength(4)
  })

  it('mostra "Estimativa indisponível" sem quebrar o editor', async () => {
    failEstimate = true
    const w = await mountPage(WorkflowPage, '/admin/fluxos/1')
    await vi.waitFor(() => expect(w.find('[data-testid="cost-bar"]').text()).toContain('Estimativa indisponível'), { timeout: 3000 })
    expect(w.find('.card[data-key="revisao"]').exists()).toBe(true)
  })

  it('mostra o selo "estimativa padrão" no painel da etapa', async () => {
    const w = await mountPage(WorkflowPage, '/admin/fluxos/1')
    await vi.waitFor(() => expect(w.find('[data-step="rascunho"] .cost').exists()).toBe(true), { timeout: 3000 })
    await w.find('.card[data-key="rascunho"]').trigger('click')
    const panel = w.find('[data-testid="step-estimate"]')
    expect(nbsp(panel.text())).toContain('≈ US$ 0,12')
    expect(panel.text()).toContain('estimativa padrão')
    expect(panel.text()).toContain('até 3 passagens')
  })

  it('agrupa mudanças em uma única chamada (debounce)', async () => {
    const w = await mountPage(WorkflowPage, '/admin/fluxos/1')
    await vi.waitFor(() => expect(estimateBodies.length).toBe(1), { timeout: 3000 })
    await w.find('.card[data-key="pesquisa"]').trigger('click')
    const name = w.find('.editor input[maxlength="80"]')
    await name.setValue('Pesq')
    await name.setValue('Pesquisa nova')
    await new Promise((r) => setTimeout(r, 200))
    expect(estimateBodies.length).toBe(1)
    await vi.waitFor(() => expect(estimateBodies.length).toBe(2), { timeout: 3000 })
  })
})

describe('modelo e esforço por etapa', () => {
  it('lista os modelos do provedor com preço e salva o override', async () => {
    const w = await mountPage(WorkflowPage, '/admin/fluxos/1')
    await vi.waitFor(() => expect(w.find('.card[data-key="rascunho"]').exists()).toBe(true))
    await w.find('.card[data-key="rascunho"]').trigger('click')
    const section = w.find('[data-testid="model-section"]')
    expect(section.text()).toContain('Modelo e esforço')
    expect(section.text()).toContain('Modelos menores custam menos')
    expect(section.text()).toContain('Editar agente ↗')
    expect(section.find('a.agent-link').attributes('href')).toBe('/admin/agentes/1')
    expect(section.find('a.agent-link').attributes('target')).toBe('_blank')
    await vi.waitFor(() => expect(section.text()).toContain('US$ 0,10 / US$ 0,50 por 1M'))
    expect(section.text()).toContain('Padrão do agente (Claude Sonnet 5.5)')
    expect(section.text()).toContain('Padrão do agente (Médio)')
    expect(section.text()).toContain('Muito alto')

    await section.find('select[name="step-model"], [name="step-model"]').setValue('claude-haiku-5-5')
    await section.find('[name="step-effort"]').setValue('low')
    await w.find('.editor .close').trigger('click')
    await w.find('.wf-form').trigger('submit')
    await vi.waitFor(() => expect(patches.length).toBe(1))
    const draft = patches[0].steps.find((s: any) => s.key === 'rascunho')
    expect(draft.config).toMatchObject({ model: 'claude-haiku-5-5', effort: 'low' })
  })

  it('voltar ao padrão remove o campo da config', async () => {
    detail.steps[1]!.config = { target_words: 1200, model: 'claude-haiku-5-5' }
    const w = await mountPage(WorkflowPage, '/admin/fluxos/1')
    await vi.waitFor(() => expect(w.find('.card[data-key="rascunho"]').exists()).toBe(true))
    await w.find('.card[data-key="rascunho"]').trigger('click')
    await w.find('[name="step-model"]').setValue('')
    await w.find('.editor .close').trigger('click')
    await w.find('.wf-form').trigger('submit')
    await vi.waitFor(() => expect(patches.length).toBe(1))
    const draft = patches[0].steps.find((s: any) => s.key === 'rascunho')
    expect('model' in draft.config).toBe(false)
  })

  it('etapa de imagem tem qualidade (padrão média) e não tem seção de modelo do agente', async () => {
    detail.steps.splice(2, 0, { ...detail.steps[0]!, id: 20, key: 'capa', name: 'Capa', kind: 'image', agent_id: null, agent: null, config: {} })
    const w = await mountPage(WorkflowPage, '/admin/fluxos/1')
    await vi.waitFor(() => expect(w.find('.card[data-key="capa"]').exists()).toBe(true))
    await w.find('.card[data-key="capa"]').trigger('click')
    expect(w.find('[data-testid="model-section"]').exists()).toBe(false)
    const quality = w.find('[name="step-quality"]')
    expect((quality.element as HTMLSelectElement).value).toBe('medium')
    expect(quality.text()).toContain('Automática')
    await quality.setValue('high')
    await w.find('.editor .close').trigger('click')
    await w.find('.wf-form').trigger('submit')
    await vi.waitFor(() => expect(patches.length).toBe(1))
    expect(patches[0].steps.find((s: any) => s.key === 'capa').config.quality).toBe('high')
  })
})

describe('custo real na execução', () => {
  it('mostra o total no topo e o custo de cada etapa', async () => {
    runDetail = runDetailFx({ id: 5, cost_usd: '0.58', cost_partial: false, steps: [stepRunFx({ cost_usd: '0.4', model_used: 'claude-sonnet-5-5', status: 'succeeded' })] })
    const w = await mountPage(RunPage, '/admin/fluxos/execucoes/5')
    await vi.waitFor(() => expect(w.find('[data-testid="run-cost"]').exists()).toBe(true))
    expect(nbsp(w.find('[data-testid="run-cost"]').text())).toBe('US$ 0,58')
    await w.find('.card[data-key="pesquisa"]').trigger('click')
    await vi.waitFor(() => expect(w.find('[data-testid="step-cost"]').exists()).toBe(true))
    expect(nbsp(w.find('[data-testid="step-cost"]').text())).toBe('US$ 0,40')
  })

  it('marca custo parcial', async () => {
    runDetail = runDetailFx({ id: 5, cost_usd: '0.58', cost_partial: true })
    const w = await mountPage(RunPage, '/admin/fluxos/execucoes/5')
    await vi.waitFor(() => expect(w.find('[data-testid="run-cost"]').text()).toContain('parcial'))
  })
})
