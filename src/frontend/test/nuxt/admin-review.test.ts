import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { mountSuspended, registerEndpoint } from '@nuxt/test-utils/runtime'
import { flushPromises } from '@vue/test-utils'
import { h } from 'vue'
import { createError, readBody } from 'h3'
import AdminLayout from '~/layouts/admin.vue'
import ReviewPage from '~/pages/admin/revisao.vue'
import type { ReviewPendingRefresh, ReviewQueue, ReviewQueueCounts, ReviewWaitingRun } from '~~/shared/types/review'
import type { WorkflowRunDetail } from '~~/shared/types/workflows'
import { runDetailFx, stepRunFx, stepFx, workflowFx } from '../workflows-fixtures'
import { byLabel } from './_admin'
import { analysisFactory } from '../editor-fixtures'
import { personaFx } from '../personas-fixtures'
import type { Persona } from '~~/shared/types/personas'

const NOW = Date.parse('2026-12-14T15:00:00Z')

function emptyCounts(): ReviewQueueCounts {
  return { waiting_runs: 0, review_articles: 0, pending_refreshes: 0, total: 0 }
}

function waitingRunFx(over: Partial<ReviewWaitingRun> = {}): ReviewWaitingRun {
  return {
    run_id: 5,
    workflow: { id: 1, name: 'Revisado por humano' },
    step: { key: 'aprovacao', name: 'Aprovação manual' },
    article: { title: 'Artigo aguardando', excerpt: 'Resumo aguardando aprovação.', word_count: 820 },
    last_review: { score: 72, issues: ['Título genérico', 'Falta exemplo prático'] },
    waiting_since: '2026-12-14T12:00:00Z',
    waiting_until: '2026-12-16T12:00:00Z',
    ...over,
  }
}

function queued(): ReviewQueue {
  return {
    waiting_runs: [waitingRunFx()],
    review_articles: [{
      id: 7,
      slug: 'em-revisao',
      title: 'Artigo em revisão',
      excerpt: 'Resumo do artigo em revisão.',
      origin: 'agent',
      agent: { id: 2, name: 'Redator de vendas' },
      workflow_run_id: 9,
      last_review: { score: 85, issues: ['Citação sem fonte'] },
      updated_at: '2026-12-14T10:00:00Z',
    }],
    counts: { waiting_runs: 1, review_articles: 1, total: 2 },
  }
}

function fullRunDetail(): WorkflowRunDetail {
  const approvalStep = stepFx({
    id: 15, position: 2, key: 'aprovacao', name: 'Aprovação manual', kind: 'approval',
    agent_id: null, agent: null, config: { timeout_hours: 48, on_timeout: 'review' }, transitions: [],
  })
  return runDetailFx({
    id: 5,
    status: 'waiting',
    current_step: 'aprovacao',
    workflow: { id: 1, name: 'Revisado por humano' },
    workflow_steps: [workflowFx().steps[0]!, workflowFx().steps[1]!, approvalStep, workflowFx().steps[3]!],
    steps: [
      stepRunFx({
        id: 101,
        step_key: 'rascunho',
        step_name: 'Rascunho',
        kind: 'draft',
        output: {
          article: {
            title: 'Artigo da IA',
            excerpt: 'Resumo da IA.',
            meta_description: 'Meta da IA.',
            content: '## Título\n\nTexto **forte**.',
            tags: ['vendas', 'crm'],
          },
        },
      }),
      stepRunFx({ id: 105, step_key: 'imagem', step_name: 'Capa', kind: 'image', output: { cover_image_url: 'https://cdn.test/capa-run.webp', sources: ['https://fonte.test/a'] } }),
      stepRunFx({ id: 106, step_key: 'aprovacao', step_name: 'Aprovação manual', kind: 'approval', status: 'waiting', output: {} }),
    ],
  })
}

let queue: ReviewQueue = queued()
let runDetail: WorkflowRunDetail = fullRunDetail()
let countValue: ReviewQueueCounts = emptyCounts()
let countCalls = 0
let queueCalls = 0
let approvalCalls: { run: number; body: any }[] = []
let patches: { slug: string; body: any }[] = []
let refreshCalls: string[] = []
let approvalError: ReturnType<typeof createError> | null = null

const analyzeBodies: Record<string, unknown>[] = []
registerEndpoint('/admin-api/articles/analyze', {
  method: 'POST',
  handler: async (event) => {
    analyzeBodies.push((await readBody(event)) as Record<string, unknown>)
    return analysisFactory({ score: 64 })
  },
})

registerEndpoint('/admin-api/review-queue', () => {
  queueCalls++
  return queue
})
registerEndpoint('/admin-api/review-queue/count', () => {
  countCalls++
  return countValue
})
registerEndpoint('/admin-api/workflow-runs/5', () => {
  detailGets++
  if (pollScript.length) runDetail = pollScript.length > 1 ? pollScript.shift()! : pollScript[0]!
  return runDetail
})
let detailGets = 0
let personaList: Persona[] = []
registerEndpoint('/admin-api/personas', () => personaList)
registerEndpoint('/admin-api/workflows/1', () => ({ ...workflowFx(), id: 1, category: { id: 3, name: 'Vendas', slug: 'vendas' } }))
let pollScript: WorkflowRunDetail[] = []
let coverPosts: any[] = []
let coverError: ReturnType<typeof createError> | null = null
registerEndpoint('/admin-api/workflow-runs/5/cover', {
  method: 'POST',
  handler: async (event) => {
    coverPosts.push(await readBody(event))
    if (coverError) {
      const err = coverError
      coverError = null
      throw err
    }
    runDetail = { ...runDetail, cover_job: coverJob('running') }
    return runDetail
  },
})
registerEndpoint('/admin-api/workflows/runs/5/approval', {
  method: 'POST',
  handler: async (event) => {
    const body = await readBody(event)
    approvalCalls.push({ run: 5, body })
    if (approvalError) {
      const err = approvalError
      approvalError = null
      throw err
    }
    queue = {
      ...queue,
      waiting_runs: queue.waiting_runs.filter((r) => r.run_id !== 5),
      counts: { waiting_runs: 0, review_articles: queue.review_articles.length, total: queue.review_articles.length },
    }
    return { ok: true }
  },
})
for (const action of ['apply-refresh', 'discard-refresh']) {
  registerEndpoint(`/admin-api/workflow-runs/8/${action}`, {
    method: 'POST',
    handler: () => {
      refreshCalls.push(action)
      queue = { ...queue, pending_refreshes: [], counts: { ...queue.counts, pending_refreshes: 0, total: queue.counts.total - 1 } }
      return { id: 8 }
    },
  })
}
registerEndpoint('/admin-api/articles/em-revisao', {
  method: 'PATCH',
  handler: async (event) => {
    const body = await readBody(event)
    patches.push({ slug: 'em-revisao', body })
    queue = {
      ...queue,
      review_articles: queue.review_articles.filter((a) => a.slug !== 'em-revisao'),
      counts: { waiting_runs: queue.waiting_runs.length, review_articles: 0, total: queue.waiting_runs.length },
    }
    return { ...queue.review_articles[0], ...body }
  },
})

beforeAll(() => {
  useRouter().addRoute({ path: '/admin/:rest(.*)*', component: { render: () => null } })
})

const mounted: { unmount: () => void }[] = []
afterEach(() => {
  for (const w of mounted.splice(0)) w.unmount()
  vi.restoreAllMocks()
})

beforeEach(() => {
  clearNuxtData()
  useState('adminUser').value = { id: 1, email: 'ana@ge.com', name: 'Ana Souza', is_staff: true }
  useState('adminToasts').value = []
  useState('reviewQueueCounts').value = null
  vi.spyOn(Date, 'now').mockReturnValue(NOW)
  queue = queued()
  runDetail = fullRunDetail()
  countValue = emptyCounts()
  countCalls = 0
  queueCalls = 0
  personaList = []
  approvalCalls = []
  patches = []
  approvalError = null
  refreshCalls = []
  detailGets = 0
  pollScript = []
  coverPosts = []
  coverError = null
})

async function mountReview(route = '/admin/revisao') {
  const w = await mountSuspended(ReviewPage as never, { route })
  mounted.push(w)
  return w
}

describe('capa e prévia no painel', () => {
  it('mostra a capa do detalhe da execução e abre a prévia em outra aba', async () => {
    localStorage.clear()
    const open = vi.spyOn(window, 'open').mockReturnValue(null)
    const w = await mountReview()
    await openPanel(w)
    await vi.waitFor(() => expect(w.find('[data-testid="review-cover"] img').attributes('src')).toBe('https://cdn.test/capa-run.webp'))
    await w.findAll('button').find((b) => b.text().includes('Ver no blog'))!.trigger('click')
    expect(open).toHaveBeenCalledWith('/admin/previa?k=run-5', '_blank')
    const stored = JSON.parse(localStorage.getItem('ge-blog-preview:run-5')!)
    expect(stored.payload).toMatchObject({ title: 'Artigo da IA', cover_image_url: 'https://cdn.test/capa-run.webp', sources: ['https://fonte.test/a'], author_name: 'Ana Souza' })
  })

  it('mostra "Assinado por" com a persona e a prévia leva nome, cargo e avatar dela', async () => {
    localStorage.clear()
    vi.spyOn(window, 'open').mockReturnValue(null)
    runDetail.persona = { id: 7, name: 'Ana Paula', slug: 'ana-paula', role: 'Consultora', avatar_url: 'https://cdn.test/ana.webp' }
    personaList = [personaFx({ id: 7, name: 'Ana Paula' })]
    const w = await mountReview()
    await openPanel(w)
    await vi.waitFor(() => expect((byLabel(w, 'Assinado por').element as HTMLSelectElement).value).toBe('7'))
    expect(w.find('[data-testid="run-persona"] img').attributes('src')).toBe('https://cdn.test/ana.webp')
    await w.findAll('button').find((b) => b.text().includes('Ver no blog'))!.trigger('click')
    const stored = JSON.parse(localStorage.getItem('ge-blog-preview:run-5')!)
    expect(stored.payload).toMatchObject({ author_name: 'Ana Paula', author_role: 'Consultora', author_avatar_url: 'https://cdn.test/ana.webp' })
  })

  it('sem persona na execução, "Assinado por" fica em "Usuário (padrão)" e sem avatar', async () => {
    const w = await mountReview()
    await openPanel(w)
    await vi.waitFor(() => expect(w.find('[data-testid="review-cover"]').exists()).toBe(true))
    expect((byLabel(w, 'Assinado por').element as HTMLSelectElement).value).toBe('')
    expect(w.find('[data-testid="run-persona"] img').exists()).toBe(false)
  })

  it('mostra o placeholder sem capa', async () => {
    runDetail.steps = runDetail.steps.filter((s) => s.kind !== 'image')
    const w = await mountReview()
    await openPanel(w)
    expect(w.find('[data-testid="review-cover"]').text()).toBe('Sem capa gerada')
  })
})

const coverJob = (status: 'pending' | 'running' | 'done' | 'failed', error = '') => ({
  status, prompt: 'azul', error, requested_at: '2026-12-14T14:00:00Z', finished_at: null,
})

describe('regerar a capa', () => {
  afterEach(() => { vi.useRealTimers() })

  async function start(w: Awaited<ReturnType<typeof mountReview>>, script: WorkflowRunDetail[] = [], prompt = 'fundo azul') {
    await openPanel(w)
    await vi.waitFor(() => expect(w.find('[data-testid="review-cover"] img').exists()).toBe(true))
    pollScript = script
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    await byLabel(w, 'Instruções para a nova capa (opcional)').setValue(prompt)
    await w.findAll('button').find((b) => b.text().includes('Regerar capa'))!.trigger('click')
    await vi.waitFor(() => expect(coverPosts.length).toBe(1))
    await flushPromises()
  }
  const tick = async () => { await vi.advanceTimersByTimeAsync(3000); await flushPromises() }
  const regenBtn = (w: Awaited<ReturnType<typeof mountReview>>) => w.findAll('button').find((b) => b.text().includes('Regerar capa'))!

  it('envia o prompt, consulta a cada 3 s e troca a capa ao concluir', async () => {
    const w = await mountReview()
    await start(w, [
      { ...fullRunDetail(), cover_job: coverJob('running') },
      { ...fullRunDetail(), cover_image_url: 'https://cdn.test/nova.webp', cover_job: { ...coverJob('done'), finished_at: '2026-12-14T14:01:00Z' } },
    ])
    expect(coverPosts).toEqual([{ prompt: 'fundo azul' }])
    expect(w.find('[role="status"]').exists()).toBe(true)
    expect(w.text()).toContain('Gerando nova capa… pode levar até 1 minuto')
    expect(regenBtn(w).attributes('disabled')).toBeDefined()
    const before = detailGets
    await tick()
    expect(detailGets).toBe(before + 1)
    expect(w.text()).toContain('Gerando nova capa')
    await tick()
    expect(w.find('[data-testid="review-cover"] img').attributes('src')).toBe('https://cdn.test/nova.webp')
    expect(w.text()).not.toContain('Gerando nova capa')
    expect(regenBtn(w).attributes('disabled')).toBeUndefined()
    expect((useState('adminToasts').value as any[]).some((t) => t.kind === 'success' && t.message.includes('Nova capa'))).toBe(true)
    const polls = detailGets
    await tick()
    expect(detailGets).toBe(polls)
  })

  it('mostra o erro do trabalho quando falha', async () => {
    const w = await mountReview()
    await start(w, [{ ...fullRunDetail(), cover_job: coverJob('failed', 'A OpenAI recusou o pedido.') }])
    await tick()
    expect(w.find('[role="alert"]').text()).toContain('A OpenAI recusou o pedido.')
    expect(w.find('[data-testid="review-cover"] img').attributes('src')).toBe('https://cdn.test/capa-run.webp')
    expect(regenBtn(w).attributes('disabled')).toBeUndefined()
  })

  it('mostra o detalhe de erro do POST (409/400)', async () => {
    const w = await mountReview()
    coverError = createError({ statusCode: 400, data: { detail: 'Configure a chave da OpenAI.' } })
    await start(w)
    expect(w.find('[role="alert"]').text()).toContain('Configure a chave da OpenAI.')
    expect(detailGets).toBe(1)
  })

  it('para de consultar ao fechar o painel', async () => {
    const w = await mountReview()
    await start(w, [{ ...fullRunDetail(), cover_job: coverJob('running') }])
    await tick()
    const n = detailGets
    await w.findAll('button').find((b) => b.text() === 'Fechar')!.trigger('click')
    await tick()
    await tick()
    expect(detailGets).toBe(n)
  })

  it('retoma a consulta se abrir com trabalho em andamento e prefere cover_image_url', async () => {
    runDetail = { ...fullRunDetail(), cover_image_url: 'https://cdn.test/atual.webp', cover_job: coverJob('pending') }
    pollScript = [runDetail, { ...fullRunDetail(), cover_image_url: 'https://cdn.test/pronta.webp', cover_job: coverJob('done') }]
    const w = await mountReview()
    await vi.waitFor(() => expect(w.find('[data-run="5"]').exists()).toBe(true))
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    await w.find('[data-run="5"] button').trigger('click')
    await vi.waitFor(() => expect(w.find('[data-testid="review-cover"] img').attributes('src')).toBe('https://cdn.test/atual.webp'))
    expect(w.text()).toContain('Gerando nova capa')
    await tick()
    await tick()
    expect(w.find('[data-testid="review-cover"] img').attributes('src')).toBe('https://cdn.test/pronta.webp')
  })

  it('a prévia do blog usa a capa nova', async () => {
    localStorage.clear()
    vi.spyOn(window, 'open').mockReturnValue(null)
    const w = await mountReview()
    await start(w, [{ ...fullRunDetail(), cover_image_url: 'https://cdn.test/nova.webp', cover_job: coverJob('done') }])
    await tick()
    await w.findAll('button').find((b) => b.text().includes('Ver no blog'))!.trigger('click')
    expect(JSON.parse(localStorage.getItem('ge-blog-preview:run-5')!).payload.cover_image_url).toBe('https://cdn.test/nova.webp')
  })
})

async function openPanel(w: Awaited<ReturnType<typeof mountReview>>) {
  await vi.waitFor(() => expect(w.find('[data-run="5"]').exists()).toBe(true))
  await w.find('[data-run="5"] button').trigger('click')
  await vi.waitFor(() => expect((byLabel(w, 'Título').element as HTMLInputElement).value).toBe('Artigo da IA'))
  return w.find('.review-panel')
}

function pendingRefreshFx(over: Partial<ReviewPendingRefresh> = {}): ReviewPendingRefresh {
  return {
    run_id: 8,
    workflow: { id: 3, name: 'Atualizar artigos em queda' },
    target_article: { id: 31, slug: 'prospeccao', title: 'Prospecção comercial', status: 'published' },
    reason: 'clicks_drop',
    metrics: { clicks_now: 58, clicks_prev: 100, position_now: 12, position_prev: 9 },
    article: { title: 'Prospecção comercial', excerpt: 'Texto novo.', word_count: 940 },
    last_review: { score: 88, issues: ['Meta description longa'] },
    finished_at: '2026-12-14T13:00:00Z',
    ...over,
  }
}

describe('atualizações pendentes', () => {
  beforeEach(() => {
    queue = { ...queued(), pending_refreshes: [pendingRefreshFx()], counts: { waiting_runs: 1, review_articles: 1, pending_refreshes: 1, total: 3 } }
  })

  it('mostra alvo com link público, motivo em pt-BR, nota e problemas', async () => {
    const w = await mountReview()
    await vi.waitFor(() => expect(w.find('[data-refresh="8"]').exists()).toBe(true))
    const card = w.find('[data-refresh="8"]')
    expect(card.find('[data-testid="refresh-target"]').text()).toBe('Prospecção comercial')
    expect(card.find('[data-testid="refresh-target"]').attributes('href')).toBe('/artigos/prospeccao')
    expect(card.find('[data-testid="refresh-reason"]').text()).toBe('Cliques caíram 42%')
    expect(card.text()).toContain('Nota da revisão: 88')
    expect(card.text()).toContain('Meta description longa')
    expect(card.find('a[href="/admin/fluxos/execucoes/8"]').text()).toContain('Ver execução')
  })

  it('traduz position_drop, stale e manual', async () => {
    queue = {
      ...queue,
      pending_refreshes: [
        pendingRefreshFx({ run_id: 11, reason: 'position_drop' }),
        pendingRefreshFx({ run_id: 12, reason: 'stale', metrics: null }),
        pendingRefreshFx({ run_id: 13, reason: 'manual', metrics: null }),
      ],
    }
    const w = await mountReview()
    await vi.waitFor(() => expect(w.find('[data-refresh="11"]').exists()).toBe(true))
    expect(w.find('[data-refresh="11"]').text()).toContain('Posição média piorou 3 posições')
    expect(w.find('[data-refresh="12"]').text()).toContain('Artigo desatualizado')
    expect(w.find('[data-refresh="13"]').text()).toContain('Atualização pedida manualmente')
  })

  it('só atualizações pendentes: fila não aparece vazia', async () => {
    queue = { waiting_runs: [], review_articles: [], pending_refreshes: [pendingRefreshFx()], counts: { waiting_runs: 0, review_articles: 0, pending_refreshes: 1, total: 1 } }
    const w = await mountReview()
    await vi.waitFor(() => expect(w.find('[data-refresh="8"]').exists()).toBe(true))
    expect(w.text()).not.toContain('Fila vazia')
  })

  it('Aplicar atualização confirma, faz POST apply-refresh e atualiza o contador', async () => {
    const w = await mountReview()
    await vi.waitFor(() => expect(w.find('[data-refresh="8"]').exists()).toBe(true))
    await w.findAll('[data-refresh="8"] button').find((b) => b.text().includes('Aplicar atualização'))!.trigger('click')
    await flushPromises()
    expect(refreshCalls).toEqual([])
    const dialog = w.findAll('dialog').find((d) => d.text().includes('Aplicar esta atualização?'))!
    await dialog.findAll('.buttons button').at(-1)!.trigger('click')
    await vi.waitFor(() => expect(refreshCalls).toEqual(['apply-refresh']))
    await vi.waitFor(() => expect(w.find('[data-refresh="8"]').exists()).toBe(false))
    expect(useState<ReviewQueueCounts>('reviewQueueCounts').value?.total).toBe(2)
  })

  it('Descartar confirma e faz POST discard-refresh', async () => {
    const w = await mountReview()
    await vi.waitFor(() => expect(w.find('[data-refresh="8"]').exists()).toBe(true))
    await w.findAll('[data-refresh="8"] button').find((b) => b.text().includes('Descartar'))!.trigger('click')
    await flushPromises()
    const dialog = w.findAll('dialog').find((d) => d.text().includes('Descartar esta atualização?'))!
    await dialog.findAll('.buttons button').at(-1)!.trigger('click')
    await vi.waitFor(() => expect(refreshCalls).toEqual(['discard-refresh']))
  })
})

describe('fila Para revisar', () => {
  it('estado vazio mostra as duas seções e a mensagem de tranquilidade', async () => {
    queue = { waiting_runs: [], review_articles: [], counts: emptyCounts() }
    const w = await mountReview()
    await vi.waitFor(() => expect(w.text()).toContain('Nada para revisar. A automação está cuidando de tudo.'))
    expect(w.text()).toContain('Aguardando aprovação')
    expect(w.text()).toContain('Artigos em revisão')
    expect(w.find('[data-run]').exists()).toBe(false)
    expect(w.find('[data-article]').exists()).toBe(false)
  })

  it('mostra execuções aguardando aprovação com fluxo, etapa, tempo, prazo e última revisão', async () => {
    const w = await mountReview()
    await vi.waitFor(() => expect(w.find('[data-run="5"]').exists()).toBe(true))
    const card = w.find('[data-run="5"]')
    expect(card.text()).toContain('Artigo aguardando')
    expect(card.text()).toContain('Revisado por humano')
    expect(card.text()).toContain('Aprovação manual')
    expect(card.text()).toContain('820 palavras')
    expect(card.text()).toContain('há 3 h')
    expect(card.text()).toContain('faltam 1 d 21 h')
    expect(card.text()).toContain('Nota da revisão: 72')
    expect(card.text()).toContain('Título genérico')
    expect(card.text()).toContain('Falta exemplo prático')
  })

  it('card sem prazo mostra "sem prazo" e origem fluxo/humano são traduzidas', async () => {
    queue = {
      waiting_runs: [waitingRunFx({ run_id: 6, waiting_until: null })],
      review_articles: [
        { ...queued().review_articles[0]!, id: 8, slug: 'fluxo', title: 'Do fluxo', origin: 'workflow', agent: null },
        { ...queued().review_articles[0]!, id: 9, slug: 'humano', title: 'Do humano', origin: 'human', agent: null, last_review: null },
      ],
      counts: { waiting_runs: 1, review_articles: 2, total: 3 },
    }
    const w = await mountReview()
    await vi.waitFor(() => expect(w.find('[data-run="6"]').exists()).toBe(true))
    expect(w.find('[data-run="6"]').text()).toContain('sem prazo')
    expect(w.find('[data-article="fluxo"]').text()).toContain('Origem: Fluxo')
    expect(w.find('[data-article="humano"]').text()).toContain('Origem: Humano')
    expect(w.find('[data-article="humano"]').text()).not.toContain('Nota da revisão')
  })

  it('mostra artigo em revisão, origem com agente, nota, problemas e ações', async () => {
    const w = await mountReview()
    await vi.waitFor(() => expect(w.find('[data-article="em-revisao"]').exists()).toBe(true))
    const card = w.find('[data-article="em-revisao"]')
    expect(card.text()).toContain('Artigo em revisão')
    expect(card.text()).toContain('Origem: Agente · Redator de vendas')
    expect(card.text()).toContain('Nota da revisão: 85')
    expect(card.text()).toContain('Citação sem fonte')
    expect(card.find('a').attributes('href')).toBe('/admin/artigos/em-revisao')
    expect(card.findAll('button').map((b) => b.text())).toEqual(['Publicar', 'Arquivar'])
  })

  it('Publicar pede confirmação e envia PATCH status=published', async () => {
    const w = await mountReview()
    await vi.waitFor(() => expect(w.find('[data-article="em-revisao"]').exists()).toBe(true))
    await w.findAll('[data-article="em-revisao"] button').find((b) => b.text() === 'Publicar')!.trigger('click')
    await flushPromises()
    const dialog = w.findAll('dialog').find((d) => d.text().includes('Publicar este artigo?'))!
    expect(dialog.text()).toContain('Artigo em revisão')
    await dialog.findAll('.buttons button').at(-1)!.trigger('click')
    await vi.waitFor(() => expect(patches).toEqual([{ slug: 'em-revisao', body: { status: 'published' } }]))
    await vi.waitFor(() => expect(w.find('[data-article="em-revisao"]').exists()).toBe(false))
  })

  it('Arquivar pede confirmação e envia PATCH status=archived', async () => {
    const w = await mountReview()
    await vi.waitFor(() => expect(w.find('[data-article="em-revisao"]').exists()).toBe(true))
    await w.findAll('[data-article="em-revisao"] button').find((b) => b.text() === 'Arquivar')!.trigger('click')
    await flushPromises()
    const dialog = w.findAll('dialog').find((d) => d.text().includes('Arquivar este artigo?'))!
    await dialog.findAll('.buttons button').at(-1)!.trigger('click')
    await vi.waitFor(() => expect(patches).toEqual([{ slug: 'em-revisao', body: { status: 'archived' } }]))
  })

  it('painel de revisão mostra a análise ao lado do artigo e o clichê seleciona no editor', async () => {
    analyzeBodies.length = 0
    const w = await mountReview()
    await openPanel(w)
    await vi.waitFor(() => expect(w.find('.analysis-wrap [data-testid="score"]').text()).toBe('64'), { timeout: 2000 })
    await vi.waitFor(() => expect(analyzeBodies.at(-1)).toMatchObject({ title: 'Artigo da IA', excerpt: 'Resumo da IA.', meta_description: 'Meta da IA.' }), { timeout: 3000 })
    expect(w.find('.analysis-wrap').findAll('[data-check]')).toHaveLength(3)
    // Só a análise: a prévia continua no editor.
    expect(w.find('.analysis-wrap [role="tab"]').exists()).toBe(false)
    const area = byLabel(w, 'Conteúdo')
    await area.setValue('Abertura. No mundo atual tudo muda.')
    await w.find('.analysis-wrap .slop-btn').trigger('click')
    await flushPromises()
    const el = area.element as HTMLTextAreaElement
    expect(el.value.slice(el.selectionStart, el.selectionEnd)).toBe('No mundo atual')
  })

  it('Revisar carrega artigo editável com prévia e Aprovar envia o artigo editado', async () => {
    const w = await mountReview()
    await openPanel(w)
    expect((byLabel(w, 'Resumo').element as HTMLTextAreaElement).value).toBe('Resumo da IA.')
    expect((byLabel(w, 'Meta description').element as HTMLTextAreaElement).value).toBe('Meta da IA.')
    expect((byLabel(w, 'Conteúdo').element as HTMLTextAreaElement).value).toContain('Texto **forte**.')
    expect((byLabel(w, 'Título').element as HTMLInputElement).value).toBe('Artigo da IA')

    await w.findAll('button').find((b) => b.text() === 'Pré-visualizar')!.trigger('click')
    await vi.waitFor(() => expect(w.find('.preview').text()).toContain('Texto forte.'))

    await byLabel(w, 'Título').setValue('Título editado')
    const tags = byLabel(w, 'Tags')
    await tags.setValue('novo')
    await tags.trigger('keydown', { key: 'Enter' })
    await byLabel(w, 'Comentário').setValue('Pode publicar.')
    await w.findAll('button').find((b) => b.text() === 'Aprovar')!.trigger('click')
    await vi.waitFor(() => expect(approvalCalls).toHaveLength(1))
    expect(approvalCalls[0]!.body).toEqual({
      action: 'approve',
      comment: 'Pode publicar.',
      article: {
        title: 'Título editado',
        excerpt: 'Resumo da IA.',
        meta_description: 'Meta da IA.',
        content: '## Título\n\nTexto **forte**.',
        tags: ['vendas', 'crm', 'novo'],
      },
    })
    await vi.waitFor(() => expect(w.find('.review-panel').exists()).toBe(false))
  })

  it('Pedir ajustes exige comentário e envia action=changes com o comentário', async () => {
    const w = await mountReview()
    await openPanel(w)
    await w.findAll('button').find((b) => b.text() === 'Pedir ajustes')!.trigger('click')
    await vi.waitFor(() => expect(w.text()).toContain('Escreva um comentário para pedir ajustes.'))
    expect(approvalCalls).toHaveLength(0)

    await byLabel(w, 'Comentário').setValue('Deixe o texto mais direto.')
    await w.findAll('button').find((b) => b.text() === 'Pedir ajustes')!.trigger('click')
    await vi.waitFor(() => expect(approvalCalls).toHaveLength(1))
    expect(approvalCalls[0]!.body).toMatchObject({
      action: 'changes',
      comment: 'Deixe o texto mais direto.',
      article: { title: 'Artigo da IA', tags: ['vendas', 'crm'] },
    })
  })

  it('Rejeitar pede confirmação antes de enviar action=reject', async () => {
    const w = await mountReview()
    await openPanel(w)
    await w.findAll('button').find((b) => b.text() === 'Rejeitar')!.trigger('click')
    await flushPromises()
    const dialog = w.findAll('dialog').find((d) => d.text().includes('Rejeitar este artigo?'))!
    expect(dialog.text()).toContain('rascunho')
    expect(approvalCalls).toHaveLength(0)
    await dialog.findAll('.buttons button').at(-1)!.trigger('click')
    await vi.waitFor(() => expect(approvalCalls).toHaveLength(1))
    expect(approvalCalls[0]!.body).toMatchObject({ action: 'reject', article: { title: 'Artigo da IA' } })
  })

  it('mapeia run_not_waiting quando a fila mudou durante a revisão', async () => {
    const w = await mountReview()
    await openPanel(w)
    approvalError = createError({ statusCode: 409, data: { detail: 'run is not waiting', code: 'run_not_waiting' } })
    await w.findAll('button').find((b) => b.text() === 'Aprovar')!.trigger('click')
    await vi.waitFor(() => expect(useState<any[]>('adminToasts').value.some((t) => t.message === 'Esta execução não está mais aguardando aprovação.')).toBe(true))
  })

  it('?run=5 abre o painel de revisão direto', async () => {
    const w = await mountReview('/admin/revisao?run=5')
    await vi.waitFor(() => expect(w.find('.review-panel').exists()).toBe(true))
    await vi.waitFor(() => expect((byLabel(w, 'Título').element as HTMLInputElement).value).toBe('Artigo da IA'))
  })
})

describe('badge Para revisar no menu', () => {
  const mountLayout = async (route = '/admin') => {
    const w = await mountSuspended(AdminLayout, { route, slots: { default: () => h('p', 'conteúdo') } })
    mounted.push(w)
    return w
  }

  it('fica no topo da navegação e só aparece quando total > 0', async () => {
    const w = await mountLayout()
    await vi.waitFor(() => expect(countCalls).toBeGreaterThan(0))
    const link = w.findAll('nav a')[0]!
    expect(link.attributes('href')).toBe('/admin/revisao')
    expect(link.text()).toBe('Para revisar')
    expect(w.find('[data-testid="review-badge"]').exists()).toBe(false)

    countValue = { waiting_runs: 1, review_articles: 2, total: 3 }
    await useRouter().push('/admin/artigos')
    await vi.waitFor(() => expect(w.find('[data-testid="review-badge"]').text()).toBe('3'))
    expect(w.find('[data-testid="review-badge"]').attributes('aria-label')).toBe('3 itens para revisar')
  })

  it('atualiza a cada 60 s só com a aba visível', async () => {
    const intervalSpy = vi.spyOn(globalThis, 'setInterval')
    const visibilityDescriptor = Object.getOwnPropertyDescriptor(document, 'visibilityState')
    let visible: DocumentVisibilityState = 'visible'
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => visible })
    try {
      const w = await mountLayout()
      await vi.waitFor(() => expect(countCalls).toBeGreaterThan(0))
      const tick = intervalSpy.mock.calls.find((call) => call[1] === 60_000)?.[0] as unknown as () => void
      expect(typeof tick).toBe('function')
      const afterMount = countCalls

      visible = 'hidden'
      countValue = { waiting_runs: 0, review_articles: 4, total: 4 }
      tick()
      await flushPromises()
      expect(countCalls).toBe(afterMount)
      expect(w.find('[data-testid="review-badge"]').exists()).toBe(false)

      visible = 'visible'
      tick()
      await vi.waitFor(() => expect(countCalls).toBe(afterMount + 1))
      await vi.waitFor(() => expect(w.find('[data-testid="review-badge"]').text()).toBe('4'))
    } finally {
      if (visibilityDescriptor) Object.defineProperty(document, 'visibilityState', visibilityDescriptor)
      else delete (document as any).visibilityState
    }
  })
})

describe('assinatura na revisão', () => {
  const ana = () => personaFx({ id: 7, name: 'Ana Paula', role: 'Consultora', avatar_url: 'https://cdn.test/ana.webp' })
  const bia = () => personaFx({ id: 8, name: 'Bia Lima', role: 'Editora', avatar_url: 'https://cdn.test/bia.webp' })
  const runAna = { id: 7, name: 'Ana Paula', slug: 'ana-paula', role: 'Consultora', avatar_url: 'https://cdn.test/ana.webp' }
  const select = (w: Awaited<ReturnType<typeof mountReview>>) => byLabel(w, 'Assinado por')
  const approve = (w: Awaited<ReturnType<typeof mountReview>>) => w.findAll('button').find((b) => b.text() === 'Aprovar')!

  it('lista só personas ativas compatíveis e começa na persona da execução', async () => {
    personaList = [
      ana(), bia(),
      personaFx({ id: 9, name: 'Inativa', is_active: false }),
      personaFx({ id: 10, name: 'Outra categoria', categories: [{ id: 99, name: 'RH', slug: 'rh' }] }),
      personaFx({ id: 11, name: 'Da categoria', categories: [{ id: 3, name: 'Vendas', slug: 'vendas' }] }),
    ]
    runDetail.persona = runAna
    const w = await mountReview()
    await openPanel(w)
    await vi.waitFor(() => expect(select(w).findAll('option').map((o) => o.text())).toEqual(['Usuário (padrão)', 'Ana Paula', 'Bia Lima', 'Da categoria']))
    expect((select(w).element as HTMLSelectElement).value).toBe('7')
  })

  it('persona trocada vai na aprovação; sem troca, não envia persona_id', async () => {
    personaList = [ana(), bia()]
    runDetail.persona = runAna
    const w = await mountReview()
    await openPanel(w)
    await vi.waitFor(() => expect(select(w).findAll('option')).toHaveLength(3))
    await select(w).setValue('8')
    await approve(w).trigger('click')
    await vi.waitFor(() => expect(approvalCalls).toHaveLength(1))
    expect(approvalCalls[0]!.body.persona_id).toBe(8)
  })

  it('escolher "Usuário (padrão)" envia persona_id null', async () => {
    personaList = [ana()]
    runDetail.persona = runAna
    const w = await mountReview()
    await openPanel(w)
    await vi.waitFor(() => expect(select(w).findAll('option')).toHaveLength(2))
    await select(w).setValue('')
    await approve(w).trigger('click')
    await vi.waitFor(() => expect(approvalCalls).toHaveLength(1))
    expect(approvalCalls[0]!.body).toHaveProperty('persona_id', null)
  })

  it('sem troca não envia persona_id', async () => {
    personaList = [ana(), bia()]
    runDetail.persona = runAna
    const w = await mountReview()
    await openPanel(w)
    await vi.waitFor(() => expect(select(w).findAll('option')).toHaveLength(3))
    await approve(w).trigger('click')
    await vi.waitFor(() => expect(approvalCalls).toHaveLength(1))
    expect(approvalCalls[0]!.body).not.toHaveProperty('persona_id')
  })

  it('a prévia usa a persona selecionada', async () => {
    localStorage.clear()
    vi.spyOn(window, 'open').mockReturnValue(null)
    personaList = [ana(), bia()]
    runDetail.persona = runAna
    const w = await mountReview()
    await openPanel(w)
    await vi.waitFor(() => expect(select(w).findAll('option')).toHaveLength(3))
    await select(w).setValue('8')
    await w.findAll('button').find((b) => b.text().includes('Ver no blog'))!.trigger('click')
    const stored = JSON.parse(localStorage.getItem('ge-blog-preview:run-5')!)
    expect(stored.payload).toMatchObject({ author_name: 'Bia Lima', author_role: 'Editora', author_avatar_url: 'https://cdn.test/bia.webp' })
  })

  it('persona inativa da execução fica marcada e bloqueia aprovar', async () => {
    personaList = [{ ...ana(), is_active: false }, bia()]
    runDetail.persona = runAna
    const w = await mountReview()
    await openPanel(w)
    await vi.waitFor(() => expect(select(w).findAll('option').map((o) => o.text())).toContain('Ana Paula (inativa)'))
    expect((select(w).element as HTMLSelectElement).value).toBe('7')
    expect(approve(w).attributes('disabled')).toBeDefined()
    expect(w.find('[data-testid="run-persona"]').text()).toContain('não pode assinar')
    await select(w).setValue('8')
    expect(approve(w).attributes('disabled')).toBeUndefined()
  })
})

describe('alerta de concorrentes', () => {
  it('mostra o alerta com as menções e nada quando a lista vem vazia ou ausente', async () => {
    runDetail = { ...fullRunDetail(), competitor_mentions: [{ name: 'Growth Machine', count: 2 }, { name: 'MKT4EDU', count: 6 }] }
    const w = await mountReview()
    await openPanel(w)
    await vi.waitFor(() => expect(w.find('[data-testid="competitors-alert"]').exists()).toBe(true))
    expect(w.find('[data-testid="competitors-alert"]').text()).toBe('Cita concorrentes: Growth Machine (2×), MKT4EDU (6×). Remova antes de publicar.')
    expect(w.find('[data-testid="competitors-alert"]').attributes('role')).toBe('alert')
  })

  it('não mostra o alerta sem menções (lista vazia ou campo ausente em API antiga)', async () => {
    for (const detail of [{ ...fullRunDetail(), competitor_mentions: [] }, fullRunDetail()]) {
      runDetail = detail
      detailGets = 0
      const w = await mountReview()
      await openPanel(w)
      await vi.waitFor(() => expect(detailGets).toBeGreaterThan(0))
      await flushPromises()
      expect(w.find('[data-testid="competitors-alert"]').exists()).toBe(false)
    }
  })
})


describe('nota da revisão com descontos', () => {
  it('mostra IA − descontos e lista as afirmações sem fonte', async () => {
    const { mountSuspended } = await import('@nuxt/test-utils/runtime')
    const { default: AdminLastReview } = await import('~/components/admin/AdminLastReview.vue')
    const w = await mountSuspended(AdminLastReview, {
      props: { review: {
        score: 53, llm_score: 78, penalties: { fact_check: 25 },
        unsupported_claims: ['70% dos projetos falham'], issues: ['Faltou FAQ', 'Afirmações sem fonte: 70% dos projetos falham'],
      } },
    })
    expect(w.find('[data-testid="review-score"]').text()).toBe('Nota da revisão: 53 (IA 78 − 25 por afirmações sem fonte)')
    expect(w.find('[data-testid="review-claims"]').text()).toContain('70% dos projetos falham')
    expect(w.text()).not.toContain('Afirmações sem fonte:')
    expect(w.text()).toContain('Faltou FAQ')
  })
})
