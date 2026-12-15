import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { mountSuspended, registerEndpoint } from '@nuxt/test-utils/runtime'
import { flushPromises } from '@vue/test-utils'
import { getQuery, readBody } from 'h3'
import JobsPage from '~/pages/admin/execucoes.vue'
import type { Execution, Job } from '~~/shared/types/agents'
import { agentFx, jobFx } from '../agents-fixtures'

let jobs: Job[] = []
let runs: Execution[] = []
let listCalls: Record<string, unknown>[] = []
let posts: string[] = []
let extra: Job | null = null // job fora da página atual, para ?job= direto

registerEndpoint('/admin-api/agents', () => [agentFx(), agentFx({ id: 2, name: 'Outro agente' })])
const asExecution = (j: Job): Execution => ({
  type: 'agent', id: j.id, source_id: j.agent_id, source_name: j.agent_name, topic: j.topic, status: j.status, trigger: j.trigger,
  current_step: null, outcome: null, article: j.article ? { ...j.article, status: 'published' } : null, error: j.error ?? '',
  input_tokens: j.input_tokens, output_tokens: j.output_tokens, scheduled_for: j.scheduled_for, started_at: j.started_at,
  finished_at: j.finished_at, created_at: j.created_at, url: `/admin/execucoes?job=${j.id}`,
})
registerEndpoint('/admin-api/executions', (event) => {
  const q = getQuery(event)
  listCalls.push(q)
  let items = [...runs, ...jobs.map(asExecution)]
  if (q.type) items = items.filter((e) => e.type === q.type)
  if (q.status) items = items.filter((e) => e.status === q.status)
  if (q.agent_id) items = items.filter((e) => e.type === 'agent' && String(e.source_id) === q.agent_id)
  return { items, count: items.length }
})
for (const id of [1, 2, 3]) registerEndpoint(`/admin-api/jobs/${id}`, () => jobs.find((j) => j.id === id))
registerEndpoint('/admin-api/jobs/77', () => extra)
for (const kind of ['cancel', 'retry']) {
  for (const id of [1, 2]) {
    registerEndpoint(`/admin-api/jobs/${id}/${kind}`, {
      method: 'POST',
      handler: async (event) => {
        await readBody(event).catch(() => null)
        posts.push(`/jobs/${id}/${kind}`)
        const j = jobs.find((x) => x.id === id)!
        j.status = kind === 'cancel' ? 'cancelled' : 'pending'
        return j
      },
    })
  }
}

const setVisibility = (v: 'visible' | 'hidden') => Object.defineProperty(document, 'visibilityState', { value: v, configurable: true })

beforeAll(() => {
  useRouter().addRoute({ path: '/admin/:rest(.*)*', component: { render: () => null } })
})

beforeEach(() => {
  clearNuxtData()
  useState('adminUser').value = { id: 1, email: 'ana@ge.com', name: 'Ana', is_staff: true }
  useState('adminToasts').value = []
  jobs = [
    jobFx({ id: 1, status: 'pending', started_at: null, finished_at: null, input_tokens: null, output_tokens: null }),
    jobFx({ id: 2, status: 'failed', error: 'Erro 401: chave inválida', article: null }),
    jobFx({ id: 3, status: 'succeeded', agent_id: 2, agent_name: 'Outro agente', article: { id: 9, slug: 'meu-artigo', title: 'Meu artigo' } }),
  ]
  runs = []
  listCalls = []
  posts = []
  extra = null
  setVisibility('visible')
})

afterEach(() => {
  // Páginas esquecidas montadas manteriam o polling vivo e contaminariam os outros testes.
  for (const w of mounted.splice(0)) w.unmount()
  vi.useRealTimers()
  setVisibility('visible')
})

const mounted: { unmount: () => void }[] = []
const mountPage = async (route = '/admin/execucoes') => {
  const w = await mountSuspended(JobsPage, { route })
  mounted.push(w)
  return w
}
const loaded = (w: Awaited<ReturnType<typeof mountPage>>) => vi.waitFor(() => expect(w.findAll('tbody tr').length).toBeGreaterThan(0))
const confirm = (w: Awaited<ReturnType<typeof mountPage>>) => w.findAll('dialog .buttons button').at(-1)!

describe('página de execuções', () => {
  it('lista colunas: status, tentativas, tokens, duração e link do artigo', async () => {
    const w = await mountPage()
    await loaded(w)
    const rows = w.findAll('tbody tr')
    expect(rows).toHaveLength(3)
    expect(rows[2]!.text()).toContain('1.200 / 3.400')
    expect(rows[2]!.text()).toContain('2 min 05 s')
    expect(rows[2]!.find('a[href="/admin/artigos/meu-artigo"]').text()).toBe('Meu artigo')
    expect(rows[0]!.find('[data-status="pending"]').exists()).toBe(true)
    expect(rows[0]!.find('a[href="/admin/agentes/1"]').exists()).toBe(true)
    expect(rows[0]!.find('[data-type="agent"]').text()).toBe('Agente')
  })

  it('filtros viram query na URL e voltam ao pedido da API', async () => {
    const w = await mountPage()
    await loaded(w)
    await w.findAll('select')[0]!.setValue('agent') // Tipo
    await vi.waitFor(() => expect(listCalls.at(-1)).toMatchObject({ type: 'agent' }))
    const [, statusSel, agentSel] = w.findAll('select')
    await statusSel!.setValue('failed')
    await vi.waitFor(() => expect(useRouter().currentRoute.value.query.status).toBe('failed'))
    await vi.waitFor(() => expect(listCalls.at(-1)).toMatchObject({ status: 'failed' }))
    await agentSel!.setValue('1')
    await vi.waitFor(() => expect(useRouter().currentRoute.value.query).toMatchObject({ status: 'failed', agent_id: '1' }))
    await vi.waitFor(() => expect(listCalls.at(-1)).toMatchObject({ status: 'failed', agent_id: '1' }))
    await vi.waitFor(() => expect(w.findAll('tbody tr')).toHaveLength(1))
    // Limpar o filtro tira a chave da URL.
    await w.findAll('select')[1]!.setValue('')
    await vi.waitFor(() => expect(useRouter().currentRoute.value.query.status).toBeUndefined())
  })

  it('abre com os filtros que vieram na URL', async () => {
    const w = await mountPage('/admin/execucoes?status=succeeded')
    await vi.waitFor(() => expect(listCalls.at(-1)).toMatchObject({ status: 'succeeded' }))
    await vi.waitFor(() => expect(w.findAll('tbody tr')).toHaveLength(1))
    expect((w.findAll('select')[1]!.element as HTMLSelectElement).value).toBe('succeeded')
  })

  it('?job= abre o detalhe com o erro em bloco monoespaçado e o modelo', async () => {
    const w = await mountPage('/admin/execucoes?job=2')
    await vi.waitFor(() => expect(w.find('[data-testid="job-error"]').exists()).toBe(true))
    expect(w.find('[data-testid="job-error"]').text()).toBe('Erro 401: chave inválida')
    expect(w.find('aside').text()).toContain('claude-opus-5-5')
    expect(w.find('aside').text()).toContain('Execução #2')
  })

  it('?job= de uma execução fora da página busca pelo id', async () => {
    extra = jobFx({ id: 77, topic: 'Tema distante', status: 'succeeded' })
    const w = await mountPage('/admin/execucoes?job=77')
    await vi.waitFor(() => expect(w.find('aside').text()).toContain('Tema distante'))
  })

  it('clicar na linha abre o detalhe (?job=)', async () => {
    const w = await mountPage()
    await loaded(w)
    await w.findAll('tbody tr')[1]!.trigger('click')
    await vi.waitFor(() => expect(useRouter().currentRoute.value.query.job).toBe('2'))
  })

  it('cancela uma execução na fila depois de confirmar', async () => {
    const w = await mountPage()
    await loaded(w)
    await w.findAll('tbody button').find((b) => b.text().includes('Cancelar'))!.trigger('click')
    await flushPromises()
    expect(posts).toEqual([])
    expect(w.find('dialog').text()).toContain('sai da fila')
    await confirm(w).trigger('click')
    await vi.waitFor(() => expect(posts).toEqual(['/jobs/1/cancel']))
    await vi.waitFor(() => expect(w.find('tbody [data-status="cancelled"]').exists()).toBe(true))
  })

  it('repete uma execução que falhou; execução em andamento ou concluída não tem ação', async () => {
    const w = await mountPage()
    await loaded(w)
    const rows = w.findAll('tbody tr')
    expect(rows[2]!.find('button').exists()).toBe(false)
    await rows[1]!.findAll('button').find((b) => b.text().includes('Tentar de novo'))!.trigger('click')
    await flushPromises()
    await confirm(w).trigger('click')
    await vi.waitFor(() => expect(posts).toEqual(['/jobs/2/retry']))
  })
})

const runFx = (over: Partial<Execution> = {}): Execution => ({
  type: 'workflow', id: 5, source_id: 3, source_name: 'Fluxo completo', topic: 'Tema do fluxo', status: 'running', trigger: 'manual',
  current_step: 'draft', outcome: null, article: null, error: '', input_tokens: 10, output_tokens: 20, scheduled_for: null,
  started_at: '2026-12-11T12:00:00Z', finished_at: null, created_at: '2026-12-11T12:00:00Z', url: '/admin/fluxos/execucoes/5', ...over,
})

describe('execuções de fluxos na mesma lista', () => {
  beforeEach(() => { runs = [runFx()] })

  it('mostra o selo de tipo, a origem com link e a etapa atual', async () => {
    const w = await mountPage()
    await loaded(w)
    const rows = w.findAll('tbody tr')
    expect(rows).toHaveLength(4)
    const run = rows[0]!
    expect(run.find('[data-type="workflow"]').text()).toBe('Fluxo')
    expect(rows[1]!.find('[data-type="agent"]').text()).toBe('Agente')
    expect(run.find('a[href="/admin/fluxos/3"]').text()).toBe('Fluxo completo')
    expect(run.find('[data-testid="step"]').text()).toBe('Etapa: draft')
    expect(run.find('button').exists()).toBe(false) // sem cancelar/repetir aqui
  })

  it('filtro de tipo vira ?type= e vai para a API', async () => {
    const w = await mountPage()
    await loaded(w)
    await w.findAll('select')[0]!.setValue('workflow')
    await vi.waitFor(() => expect(useRouter().currentRoute.value.query.type).toBe('workflow'))
    await vi.waitFor(() => expect(listCalls.at(-1)).toMatchObject({ type: 'workflow' }))
    await vi.waitFor(() => expect(w.findAll('tbody tr')).toHaveLength(1))
  })

  it('abre com ?type= da URL', async () => {
    const w = await mountPage('/admin/execucoes?type=agent')
    await vi.waitFor(() => expect(listCalls.at(-1)).toMatchObject({ type: 'agent' }))
    await vi.waitFor(() => expect(w.findAll('tbody tr')).toHaveLength(3))
  })

  it('clicar na linha de um fluxo navega para a execução do fluxo', async () => {
    const w = await mountPage()
    await loaded(w)
    await w.findAll('tbody tr')[0]!.trigger('click')
    await vi.waitFor(() => expect(useRouter().currentRoute.value.path).toBe('/admin/fluxos/execucoes/5'))
    expect(useRouter().currentRoute.value.query.job).toBeUndefined()
  })

  it('fluxo aguardando também mantém a atualização automática', async () => {
    jobs = []
    runs = [runFx({ status: 'waiting' })]
    const w = await mountPage()
    await loaded(w)
    await vi.waitFor(() => expect(w.text()).toContain('Atualizando a cada 5 s'))
  })
})

describe('atualização automática', () => {
  // Só os intervalos são falsos: o resto (promises, setTimeout do vi.waitFor) segue real.
  const untilLoaded = (w: Awaited<ReturnType<typeof mountPage>>) => until(() => expect(w.findAll('tbody tr').length).toBeGreaterThan(0))
  const fakeIntervals = () => vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] })
  const requests = () => listCalls.length
  // vi.waitFor avança os relógios falsos a cada tentativa e dispararia o polling sozinho: espera com setTimeout real.
  async function until(check: () => void) {
    for (let i = 0; i < 100; i++) {
      try {
        return check()
      } catch {
        await new Promise((r) => setTimeout(r, 20))
      }
    }
    check()
  }

  it('consulta a cada 5 s enquanto há execução pendente', async () => {
    fakeIntervals()
    const w = await mountPage()
    await untilLoaded(w)
    const before = requests()
    await vi.advanceTimersByTimeAsync(4900)
    expect(requests()).toBe(before)
    await vi.advanceTimersByTimeAsync(200)
    await until(() => expect(requests()).toBe(before + 1))
    await vi.advanceTimersByTimeAsync(5000)
    await until(() => expect(requests()).toBe(before + 2))
    expect(w.text()).toContain('Atualizando a cada 5 s')
  })

  it('não consulta quando só há execuções finalizadas', async () => {
    fakeIntervals()
    jobs = [jobFx({ id: 3 })]
    const w = await mountPage()
    await untilLoaded(w)
    const before = requests()
    await vi.advanceTimersByTimeAsync(30_000)
    expect(requests()).toBe(before)
    expect(w.text()).not.toContain('Atualizando')
  })

  it('para sozinho quando a última execução ativa termina', async () => {
    fakeIntervals()
    jobs = [jobFx({ id: 1, status: 'running' })]
    const w = await mountPage()
    await untilLoaded(w)
    jobs = [jobFx({ id: 1, status: 'succeeded' })] // o servidor terminou
    await vi.advanceTimersByTimeAsync(5000)
    await until(() => expect(w.find('tbody [data-status="succeeded"]').exists()).toBe(true))
    const n = requests()
    await vi.advanceTimersByTimeAsync(20_000)
    expect(requests()).toBe(n)
  })

  it('pausa com a aba escondida e volta quando ela reaparece', async () => {
    fakeIntervals()
    const w = await mountPage()
    await untilLoaded(w)
    const before = requests()
    setVisibility('hidden')
    await vi.advanceTimersByTimeAsync(20_000)
    expect(requests()).toBe(before)
    setVisibility('visible')
    document.dispatchEvent(new Event('visibilitychange'))
    await until(() => expect(requests()).toBe(before + 1)) // atualiza ao voltar, sem esperar 5 s
  })

  it('para ao desmontar a página', async () => {
    fakeIntervals()
    const w = await mountPage()
    await untilLoaded(w)
    w.unmount()
    const before = requests()
    await vi.advanceTimersByTimeAsync(30_000)
    expect(requests()).toBe(before)
    expect(vi.getTimerCount()).toBe(0)
  })
})
