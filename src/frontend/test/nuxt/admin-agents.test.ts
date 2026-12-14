import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { mountSuspended, registerEndpoint } from '@nuxt/test-utils/runtime'
import { flushPromises } from '@vue/test-utils'
import { createError, getQuery, readBody, setResponseStatus } from 'h3'
import ChavesPage from '~/pages/admin/chaves.vue'
import AgentsPage from '~/pages/admin/agentes/index.vue'
import AgentForm from '~/components/admin/AdminAgentForm.vue'
import GenerateDialog from '~/components/admin/AdminGenerateDialog.vue'
import DashboardPage from '~/pages/admin/index.vue'
import type { Agent, Credential, ProviderCatalog } from '~~/shared/types/agents'
import type { AdminSummary } from '~~/shared/types/admin'
import { agentFx, credentialFx, jobFx, providersFx } from '../agents-fixtures'

let providers: ProviderCatalog[] = []
let credentials: Credential[] = []
let agents: Agent[] = []
let calls: { method: string; path: string; body: unknown }[] = []
let failNext: { status: number; data: unknown } | null = null
let gate: Promise<void> | null = null // segura a resposta do PATCH para observar o estado otimista
let summary: AdminSummary

const last = (method: string, path: string) => calls.filter((c) => c.method === method && c.path === path).at(-1)
const fail = () => {
  const f = failNext!
  failNext = null
  return createError({ statusCode: f.status, data: f.data })
}

registerEndpoint('/admin-api/agents/providers', () => providers)
registerEndpoint('/admin-api/search-console/config', () => ({ configured: false, property: null, client_email: null, last_sync_at: null, last_error: null, last_error_code: null }))
registerEndpoint('/admin-api/embeddings/status', () => ({ enabled: false, articles_indexed: 0, articles_total: 0, cases_indexed: 0, cases_total: 0 }))
registerEndpoint('/admin-api/search-console/overview', () => ({ configured: false, last_sync_at: null, totals: { clicks: 0, impressions: 0, ctr: 0, position: null, clicks_prev: 0, impressions_prev: 0, position_prev: null }, top_pages: [], top_queries: [], opportunities: [], refresh_candidates: [] }))
registerEndpoint('/admin-api/categories', () => [{ id: 3, name: 'Vendas', slug: 'vendas' }])
registerEndpoint('/admin-api/credentials', {
  method: 'GET',
  handler: () => credentials,
})
registerEndpoint('/admin-api/credentials', {
  method: 'POST',
  handler: async (event) => {
    const body = (await readBody(event)) as { provider: 'anthropic' | 'openai' }
    calls.push({ method: 'POST', path: '/credentials', body })
    if (failNext) throw fail()
    credentials = [...credentials.filter((c) => c.provider !== body.provider), credentialFx(body.provider, '…wxyz')]
    setResponseStatus(event, 201)
    return credentials.find((c) => c.provider === body.provider)
  },
})
for (const p of ['anthropic', 'openai'] as const) {
  registerEndpoint(`/admin-api/credentials/${p}`, {
    method: 'DELETE',
    handler: (event) => {
      calls.push({ method: 'DELETE', path: `/credentials/${p}`, body: null })
      credentials = credentials.filter((c) => c.provider !== p)
      setResponseStatus(event, 204)
      return null
    },
  })
}
registerEndpoint('/admin-api/agents', {
  method: 'GET',
  handler: () => agents,
})
registerEndpoint('/admin-api/agents', {
  method: 'POST',
  handler: async (event) => {
    const body = await readBody(event)
    calls.push({ method: 'POST', path: '/agents', body })
    if (failNext) throw fail()
    setResponseStatus(event, 201)
    return agentFx({ id: 9, ...body })
  },
})
registerEndpoint('/admin-api/agents/1', {
  method: 'PATCH',
  handler: async (event) => {
    const body = await readBody(event)
    calls.push({ method: 'PATCH', path: '/agents/1', body })
    if (gate) await gate
    if (failNext) throw fail()
    Object.assign(agents[0]!, body)
    return agents[0]
  },
})
registerEndpoint('/admin-api/agents/1/jobs', {
  method: 'POST',
  handler: async (event) => {
    const body = await readBody(event)
    calls.push({ method: 'POST', path: '/agents/1/jobs', body })
    if (failNext) throw fail()
    setResponseStatus(event, 201)
    return jobFx({ id: 42, status: 'pending' })
  },
})
registerEndpoint('/admin-api/admin/summary', () => summary)
registerEndpoint('/admin-api/admin/ai-usage', (event) => {
  const query = getQuery(event)
  calls.push({ method: 'GET', path: '/admin/ai-usage', body: query })
  return {
    start: query.start ?? '2026-11-12', end: query.end ?? '2026-12-11',
    input_tokens: 1000, output_tokens: 200, unpriced_tokens: 100, cost_usd: '0.003',
    rows: [],
  }
})

beforeAll(() => {
  useRouter().addRoute({ path: '/admin/:rest(.*)*', component: { render: () => null } })
})

beforeEach(() => {
  clearNuxtData()
  useState('adminUser').value = { id: 1, email: 'ana@ge.com', name: 'Ana', is_staff: true } // o middleware admin exige sessão
  useState('adminToasts').value = []
  providers = providersFx({ anthropic: true, openai: false })
  credentials = [credentialFx('anthropic')]
  agents = [agentFx()]
  calls = []
  failNext = null
  gate = null
  summary = {
    articles: { draft: 0, review: 0, published: 0, archived: 0, scheduled: 0 },
    testimonials: { draft: 0, published: 0 },
    agents: { total: 1, active: 1, scheduled: 1 },
    jobs: { pending: 0, running: 0, failed_last_7d: 0, succeeded_last_7d: 0 },
    next_runs: [{ agent_id: 7, agent_name: 'Agente Sete', next_run_at: '2026-12-12T12:00:00Z' }],
    recent_jobs: [
      { id: 5, agent_id: 7, agent_name: 'Agente Sete', status: 'succeeded', topic: 'Tema', article: { slug: 'meu-artigo', title: 'Meu artigo' }, error: null, created_at: '2026-12-10T12:00:00Z', finished_at: null },
      { id: 6, agent_id: 7, agent_name: 'Agente Sete', status: 'failed', topic: 'Outro tema', article: null, error: 'x', created_at: '2026-12-10T13:00:00Z', finished_at: null },
    ],
    credentials: [{ provider: 'anthropic', configured: true }],
  }
})

const confirmButton = (w: Awaited<ReturnType<typeof mountSuspended>>) => w.findAll('dialog .buttons button').at(-1)!

describe('chaves de API', () => {
  it('mostra o estado de cada provedor, com a dica da chave e sem nunca exibir a chave', async () => {
    const w = await mountSuspended(ChavesPage, { route: '/admin/chaves' })
    await vi.waitFor(() => expect(w.find('[data-testid="state-anthropic"]').exists()).toBe(true))
    expect(w.find('[data-testid="state-anthropic"]').text()).toBe('Configurada')
    expect(w.find('[data-testid="state-openai"]').text()).toBe('Não configurada')
    expect(w.text()).toContain('…abcd')
    expect(w.text()).toContain('criptografada e nunca é exibida de novo')
    expect(w.text()).toContain('Substituir chave')
    expect(w.text()).toContain('Salvar chave')
    // O campo é senha por padrão e o botão alterna a exibição.
    const input = w.find('input[name="key-openai"]')
    expect(input.attributes('type')).toBe('password')
    expect(input.attributes('autocomplete')).toBe('off')
    await w.findAll('button.eye')[1]!.trigger('click')
    expect(w.find('input[name="key-openai"]').attributes('type')).toBe('text')
  })

  it('cadastra uma chave nova e limpa o campo', async () => {
    const w = await mountSuspended(ChavesPage, { route: '/admin/chaves' })
    await vi.waitFor(() => expect(w.find('input[name="key-openai"]').exists()).toBe(true))
    const input = w.find('input[name="key-openai"]')
    await input.setValue('sk-test-12345678901234567890')
    await w.findAll('form')[1]!.trigger('submit')
    await vi.waitFor(() => expect(last('POST', '/credentials')).toBeTruthy())
    expect(last('POST', '/credentials')!.body).toEqual({ provider: 'openai', api_key: 'sk-test-12345678901234567890' })
    await vi.waitFor(() => expect(w.find('[data-testid="state-openai"]').text()).toBe('Configurada'))
    expect((w.find('input[name="key-openai"]').element as HTMLInputElement).value).toBe('')
    expect(w.html()).not.toContain('sk-test-12345678901234567890')
  })

  it('substitui a chave de um provedor já configurado', async () => {
    const w = await mountSuspended(ChavesPage, { route: '/admin/chaves' })
    await vi.waitFor(() => expect(w.find('input[name="key-anthropic"]').exists()).toBe(true))
    await w.find('input[name="key-anthropic"]').setValue('sk-ant-nova-1234567890123456')
    await w.findAll('form')[0]!.trigger('submit')
    await vi.waitFor(() => expect(last('POST', '/credentials')!.body).toEqual({ provider: 'anthropic', api_key: 'sk-ant-nova-1234567890123456' }))
    await vi.waitFor(() => expect(w.text()).toContain('…wxyz'))
    expect((w.find('input[name="key-anthropic"]').element as HTMLInputElement).value).toBe('')
  })

  it('erro de validação aparece no campo e a chave não é repetida na tela', async () => {
    const w = await mountSuspended(ChavesPage, { route: '/admin/chaves' })
    await vi.waitFor(() => expect(w.find('input[name="key-openai"]').exists()).toBe(true))
    failNext = { status: 422, data: { detail: [{ type: 'value_error', loc: ['body', 'payload'], msg: 'Value error, this does not look like a openai API key' }] } }
    await w.find('input[name="key-openai"]').setValue('xx-errada-1234567890123456')
    await w.findAll('form')[1]!.trigger('submit')
    await vi.waitFor(() => expect(w.find('[role="alert"]').text()).toContain('não parece ser do provedor'))
    expect(w.find('[data-testid="state-openai"]').text()).toBe('Não configurada')
  })

  it('campo vazio não chama a API', async () => {
    const w = await mountSuspended(ChavesPage, { route: '/admin/chaves' })
    await vi.waitFor(() => expect(w.find('input[name="key-openai"]').exists()).toBe(true))
    await w.findAll('form')[1]!.trigger('submit')
    await flushPromises()
    expect(w.text()).toContain('Cole a chave de API.')
    expect(calls).toHaveLength(0)
  })

  it('remove com confirmação que explica o efeito nos agentes', async () => {
    const w = await mountSuspended(ChavesPage, { route: '/admin/chaves' })
    await vi.waitFor(() => expect(w.text()).toContain('Remover'))
    await w.findAll('button').find((b) => b.text().includes('Remover'))!.trigger('click')
    await flushPromises()
    expect(w.findAll('dialog').some((dialog) => dialog.text().includes('deixam de gerar artigos'))).toBe(true)
    expect(calls).toHaveLength(0)
    await confirmButton(w).trigger('click')
    await vi.waitFor(() => expect(last('DELETE', '/credentials/anthropic')).toBeTruthy())
    await vi.waitFor(() => expect(w.find('[data-testid="state-anthropic"]').text()).toBe('Não configurada'))
  })
})

describe('lista de agentes', () => {
  it('mostra agendamento em palavras, modo de publicação e aviso sem credencial', async () => {
    providers = providersFx({ anthropic: false, openai: false })
    const w = await mountSuspended(AgentsPage, { route: '/admin/agentes' })
    await vi.waitFor(() => expect(w.text()).toContain('Redator de vendas'))
    expect(w.text()).toContain('Toda segunda às 09:00')
    expect(w.text()).toContain('Revisão')
    expect(w.text()).toContain('14/12/2026 09:00')
    expect(w.text()).toContain('Anthropic (Claude)')
    expect(w.find('a.notice.warn').attributes('href')).toBe('/admin/chaves')
  })

  it('sem agentes mostra o estado vazio com o botão de criar', async () => {
    agents = []
    const w = await mountSuspended(AgentsPage, { route: '/admin/agentes' })
    await vi.waitFor(() => expect(w.text()).toContain('Nenhum agente ainda'))
    expect(w.text()).toContain('Um agente é um redator de IA')
    expect(w.find('a[href="/admin/agentes/novo"]').exists()).toBe(true)
    expect(w.find('a.notice.warn').exists()).toBe(false)
  })

  it('o toggle de ativo é otimista e confirma com o PATCH', async () => {
    let release!: () => void
    gate = new Promise((r) => (release = r))
    const w = await mountSuspended(AgentsPage, { route: '/admin/agentes' })
    await vi.waitFor(() => expect(w.find('[role="switch"]').exists()).toBe(true))
    const sw = () => w.find('[role="switch"]')
    expect(sw().attributes('aria-checked')).toBe('true')
    await sw().trigger('click')
    // Antes de o servidor responder, a tela já mudou.
    expect(sw().attributes('aria-checked')).toBe('false')
    expect(sw().attributes('disabled')).toBeDefined()
    release()
    await vi.waitFor(() => expect(sw().attributes('disabled')).toBeUndefined())
    expect(last('PATCH', '/agents/1')!.body).toEqual({ is_active: false })
    expect(sw().attributes('aria-checked')).toBe('false')
  })

  it('se o PATCH falha, o toggle volta e avisa', async () => {
    failNext = { status: 500, data: {} }
    const w = await mountSuspended(AgentsPage, { route: '/admin/agentes' })
    await vi.waitFor(() => expect(w.find('[role="switch"]').exists()).toBe(true))
    await w.find('[role="switch"]').trigger('click')
    await vi.waitFor(() => expect((useState('adminToasts').value as unknown[]).length).toBe(1))
    expect(w.find('[role="switch"]').attributes('aria-checked')).toBe('true')
    expect((useState('adminToasts').value as { kind: string }[])[0]!.kind).toBe('error')
  })

  it('"Gerar agora" abre o diálogo do agente', async () => {
    const w = await mountSuspended(AgentsPage, { route: '/admin/agentes' })
    await vi.waitFor(() => expect(w.text()).toContain('Gerar agora'))
    await w.findAll('button').find((b) => b.text().includes('Gerar agora'))!.trigger('click')
    await flushPromises()
    expect(w.find('dialog').text()).toContain('Gerar artigo com Redator de vendas')
    // formulário no diálogo: variante larga (não estoura os inputs)
    expect(w.find('dialog').classes()).toContain('wide')
  })
})

describe('formulário de agente', () => {
  const mountForm = (agent: Agent | null = null) =>
    mountSuspended(AgentForm, { props: { agent, providers, categories: [{ id: 3, name: 'Vendas', slug: 'vendas' }] } })
  const addTopic = async (w: Awaited<ReturnType<typeof mountForm>>, topic: string) => {
    const input = w.find('.tags input')
    await input.setValue(topic)
    await input.trigger('keydown', { key: 'Enter' })
  }

  it('permite limitar o agente aos fluxos e oculta publicação e agendamento individuais', async () => {
    const w = await mountForm()
    await w.find('input[maxlength="100"]').setValue('Agente de fluxo')
    const toggle = w.findAll('[role="switch"]').find((item) => item.attributes('aria-checked') === 'false')!
    await toggle.trigger('click')
    expect(w.text()).not.toContain('Enviar para revisão')
    expect(w.text()).toContain('Execuções individuais pendentes ficam pausadas.')
    await w.find('form').trigger('submit')
    await vi.waitFor(() => expect(last('POST', '/agents')?.body).toMatchObject({ flow_only: true }))
  })

  it('cria com os padrões e envia o payload completo', async () => {
    const w = await mountForm()
    expect((w.find('textarea').element as HTMLTextAreaElement).value).toContain('Grupo Enriquecedor')
    await w.find('input[maxlength="100"]').setValue('  Meu agente ')
    await w.find('form').trigger('submit')
    await vi.waitFor(() => expect(last('POST', '/agents')).toBeTruthy())
    expect(last('POST', '/agents')!.body).toMatchObject({
      name: 'Meu agente',
      language: 'pt-BR',
      target_words: 1200,
      topics: [],
      category_id: null,
      provider: 'anthropic',
      model: 'claude-opus-5-5',
      effort: 'high',
      use_web_search: true,
      publish_mode: 'review',
      cron_expression: '',
      is_active: true,
    })
    await vi.waitFor(() => expect(useRouter().currentRoute.value.path).toBe('/admin/agentes/9'))
  })

  it('anexa e descarta documentos antes de criar o agente', async () => {
    const w = await mountForm()
    const picker = w.find('input[type="file"]')
    Object.defineProperty(picker.element, 'files', { value: [new File(['Vendas'], 'manual.md')] })
    await picker.trigger('change')
    expect(w.text()).toContain('manual.md')
    expect(w.text()).toContain('Alterações não salvas')
    await w.find('[aria-label="Descartar manual.md"]').trigger('click')
    expect(w.text()).not.toContain('Alterações não salvas')
  })

  it('rejeita formatos inválidos e permite desfazer uma remoção', async () => {
    const w = await mountForm(agentFx({ documents: [{ id: 7, name: 'guia.pdf', size: 2000 }] }))
    await w.find('[aria-label="Remover guia.pdf"]').trigger('click')
    expect(w.text()).toContain('Remover ao salvar')
    await w.find('[aria-label="Desfazer remoção de guia.pdf"]').trigger('click')
    await w.find('.drop').trigger('drop', { dataTransfer: { files: [new File(['x'], 'dados.zip')] } })
    expect(w.text()).toContain('Confira o formato')
    expect(w.text()).not.toContain('Alterações não salvas')
  })

  it('provedor sem credencial fica desativado, com o motivo', async () => {
    const w = await mountForm()
    const openai = w.findAll('option').find((o) => o.text().includes('OpenAI'))!
    expect(openai.attributes('disabled')).toBeDefined()
    expect(openai.text()).toContain('sem chave de API')
    expect(w.text()).toContain('Provedores sem chave ficam desativados')
  })

  it('agente já gravado com provedor sem chave continua selecionável e avisa', async () => {
    providers = providersFx({ anthropic: false, openai: false })
    const w = await mountForm(agentFx())
    const anthropic = w.findAll('option').find((o) => o.text().includes('Anthropic'))!
    expect(anthropic.attributes('disabled')).toBeUndefined()
    expect(w.text()).toContain('não conseguirá gerar artigos')
  })

  it('modelo personalizado é validado pelo padrão do provedor', async () => {
    const w = await mountForm()
    await w.find('input[maxlength="100"]').setValue('Agente')
    const modelSelect = w.findAll('select')[2]!
    await modelSelect.setValue('__custom__')
    const custom = w.find('input[placeholder="claude-…"]')
    expect(custom.exists()).toBe(true)
    await custom.setValue('gpt-5.4')
    await w.find('form').trigger('submit')
    await flushPromises()
    expect(w.text()).toContain('Id inválido para este provedor')
    expect(calls).toHaveLength(0)
    await w.find('input[placeholder="claude-…"]').setValue('claude-futuro-6')
    await w.find('form').trigger('submit')
    await vi.waitFor(() => expect(last('POST', '/agents')!.body).toMatchObject({ model: 'claude-futuro-6' }))
  })

  it('o construtor de cron atualiza a expressão e exige tema para agendar', async () => {
    const w = await mountForm()
    await w.find('input[maxlength="100"]').setValue('Agente')
    const preset = (label: string) => w.findAll('[role="radio"]').find((b) => b.text() === label)!
    await preset('Semanal').trigger('click')
    expect(w.find('[data-testid="cron-expression"]').text()).toBe('0 9 * * 1')
    expect(w.find('[data-testid="cron-description"]').text()).toBe('Toda segunda às 09:00')
    await w.findAll('.day').find((b) => b.attributes('aria-label') === 'quarta')!.trigger('click')
    expect(w.find('[data-testid="cron-expression"]').text()).toBe('0 9 * * 1,3')
    await preset('Dias úteis').trigger('click')
    expect(w.find('[data-testid="cron-expression"]').text()).toBe('0 9 * * 1-5')
    expect(w.findAll('.next li')).toHaveLength(3)

    await w.find('form').trigger('submit')
    await flushPromises()
    expect(w.text()).toContain('Agendamento precisa de pelo menos um tema')
    expect(calls).toHaveLength(0)

    await addTopic(w, 'Funil de vendas')
    await w.find('form').trigger('submit')
    await vi.waitFor(() => expect(last('POST', '/agents')!.body).toMatchObject({ cron_expression: '0 9 * * 1-5', topics: ['Funil de vendas'] }))
  })

  it('modo avançado rejeita intervalo menor que 1 hora', async () => {
    const w = await mountForm()
    await w.findAll('[role="radio"]').find((b) => b.text() === 'Avançado')!.trigger('click')
    await w.find('input.mono').setValue('*/15 * * * *')
    expect(w.find('[data-testid="cron-error"]').text()).toContain('1 hora')
    await w.find('input.mono').setValue('0 */2 * * *')
    expect(w.find('[data-testid="cron-error"]').exists()).toBe(false)
    expect(w.find('[data-testid="cron-description"]').text()).toBe('A cada 2 horas, no minuto 0')
  })

  it('publicar automaticamente mostra o aviso', async () => {
    const w = await mountForm()
    expect(w.find('[data-testid="publish-warning"]').exists()).toBe(false)
    await w.find('input[value="publish"]').setValue(true)
    expect(w.find('[data-testid="publish-warning"]').text()).toContain('sem ninguém revisar')
  })

  it('edição faz PATCH e carrega o cron em preset', async () => {
    const w = await mountForm(agentFx())
    expect(w.find('[data-testid="cron-description"]').text()).toBe('Toda segunda às 09:00')
    expect(w.find('[role="radio"][aria-checked="true"]').text()).toBe('Semanal')
    expect(w.text()).not.toContain('Alterações não salvas')
    await w.find('input[maxlength="100"]').setValue('Novo nome')
    expect(w.text()).toContain('Alterações não salvas')
    await w.find('form').trigger('submit')
    await vi.waitFor(() => expect(last('PATCH', '/agents/1')).toBeTruthy())
    expect(last('PATCH', '/agents/1')!.body).toMatchObject({ name: 'Novo nome', cron_expression: '0 9 * * 1', provider: 'anthropic', model: 'claude-opus-5-5' })
    expect(calls.some((c) => c.method === 'POST')).toBe(false)
    await vi.waitFor(() => expect(w.text()).not.toContain('Alterações não salvas'))
  })

  it('erros 422 do backend aparecem nos campos e em linguagem clara', async () => {
    const w = await mountForm()
    await w.find('input[maxlength="100"]').setValue('Agente')
    failNext = {
      status: 422,
      data: {
        detail: [
          { type: 'string_too_long', loc: ['body', 'data', 'description'], msg: 'x', ctx: { max_length: 300 } },
          { type: 'recurring_needs_topics', loc: ['body'], msg: 'Value error, recurring agents (cron_expression) need at least one topic' },
        ],
      },
    }
    await w.find('form').trigger('submit')
    await vi.waitFor(() => expect(w.text()).toContain('Máximo de 300 caracteres.'))
    expect(w.find('.banner.err').text()).toContain('pelo menos um tema')
  })

  it('erro de serviço com code/field (invalid_model) pinta o campo do modelo em pt-BR', async () => {
    const w = await mountForm()
    await w.find('input[maxlength="100"]').setValue('Agente')
    await w.findAll('select')[2]!.setValue('__custom__')
    await w.find('input[placeholder="claude-…"]').setValue('claude-ok')
    failNext = { status: 422, data: { detail: "model 'claude-ok' is not a valid anthropic model id", code: 'invalid_model', field: 'model' } }
    await w.find('form').trigger('submit')
    await vi.waitFor(() => expect(w.text()).toContain('O id do modelo não é válido para este provedor.'))
  })

  it('sem pattern no catálogo, o id personalizado não é validado no cliente', async () => {
    providers = providers.map(({ pattern: _p, ...rest }) => rest) as typeof providers
    const w = await mountForm()
    await w.find('input[maxlength="100"]').setValue('Agente')
    await w.findAll('select')[2]!.setValue('__custom__')
    await w.find('input[placeholder="claude-…"]').setValue('gpt-5.4')
    await w.find('form').trigger('submit')
    await vi.waitFor(() => expect(last('POST', '/agents')!.body).toMatchObject({ model: 'gpt-5.4' }))
  })

  it('exclui pelo diálogo de confirmação', async () => {
    registerEndpoint('/admin-api/agents/1', { method: 'DELETE', handler: (event) => { calls.push({ method: 'DELETE', path: '/agents/1', body: null }); setResponseStatus(event, 204); return null } })
    const w = await mountForm(agentFx())
    await w.find('button.del').trigger('click')
    await flushPromises()
    expect(w.find('dialog').text()).toContain('histórico das execuções')
    await confirmButton(w).trigger('click')
    await vi.waitFor(() => expect(last('DELETE', '/agents/1')).toBeTruthy())
    await vi.waitFor(() => expect(useRouter().currentRoute.value.path).toBe('/admin/agentes'))
  })
})

describe('diálogo "Gerar agora"', () => {
  const agent = { id: 1, name: 'Redator', topics: ['Funil de vendas'], publish_mode: 'publish' as const }
  const mountDialog = (a = agent) => mountSuspended(GenerateDialog, { props: { open: true, agent: a } })

  it('envia tema e datas convertidas de Brasília para UTC', async () => {
    const w = await mountDialog()
    await w.find('.sug').trigger('click')
    const [sched, pub] = w.findAll('input[type="datetime-local"]')
    await sched!.setValue('2099-01-01T09:00')
    await pub!.setValue('2099-01-02T10:30')
    await w.find('form').trigger('submit')
    await vi.waitFor(() => expect(last('POST', '/agents/1/jobs')).toBeTruthy())
    expect(last('POST', '/agents/1/jobs')!.body).toEqual({
      topic: 'Funil de vendas',
      scheduled_for: '2099-01-01T12:00:00.000Z',
      publish_at: '2099-01-02T13:30:00.000Z',
    })
    await vi.waitFor(() => expect(w.emitted('created')?.[0]?.[0]).toMatchObject({ id: 42 }))
    expect(w.emitted('update:open')?.at(-1)).toEqual([false])
  })

  it('sem nada preenchido manda corpo vazio (agente sorteia o tema, roda agora)', async () => {
    const w = await mountDialog()
    await w.find('form').trigger('submit')
    await vi.waitFor(() => expect(last('POST', '/agents/1/jobs')!.body).toEqual({}))
  })

  it('agente em revisão não oferece "publicar em"', async () => {
    const w = await mountDialog({ ...agent, publish_mode: 'review' as never })
    expect(w.findAll('input[type="datetime-local"]')).toHaveLength(1)
    expect(w.text()).toContain('nada é publicado sem aprovação')
  })

  it('valida tema obrigatório, passado e publicação antes da execução', async () => {
    const w = await mountDialog({ ...agent, topics: [] })
    await w.find('form').trigger('submit')
    await flushPromises()
    expect(w.text()).toContain('Informe um tema')
    await w.find('input[maxlength="300"]').setValue('Tema')
    const [sched, pub] = w.findAll('input[type="datetime-local"]')
    await sched!.setValue('2020-01-01T09:00')
    await w.find('form').trigger('submit')
    await flushPromises()
    expect(w.text()).toContain('não pode estar no passado')
    await sched!.setValue('2099-01-02T09:00')
    await pub!.setValue('2099-01-01T09:00')
    await w.find('form').trigger('submit')
    await flushPromises()
    expect(w.text()).toContain('depois da execução')
    expect(calls).toHaveLength(0)
  })
})

describe('painel: links', () => {
  it('filtra o consumo registrado por período, provedor e origem', async () => {
    clearNuxtData('admin-ai-usage')
    const w = await mountSuspended(DashboardPage, { route: '/admin' })
    await vi.waitFor(() => expect(w.text()).toContain('Custo parcial estimado'))
    const section = w.find('.usage')
    await section.findAll('input[type=date]')[0]!.setValue('2026-12-01')
    await section.findAll('select')[0]!.setValue('openai')
    await section.findAll('select')[1]!.setValue('workflow')
    await section.find('form').trigger('submit')
    await vi.waitFor(() => expect(last('GET', '/admin/ai-usage')?.body).toEqual({
      start: '2026-12-01', end: '2026-12-11', provider: 'openai', source: 'workflow',
    }))
    w.unmount()
  })

  it('próximas execuções vão ao agente; recentes à execução; artigo ao editor', async () => {
    const w = await mountSuspended(DashboardPage, { route: '/admin' })
    await vi.waitFor(() => expect(w.text()).toContain('Agente Sete'))
    const hrefs = w.findAll('a').map((a) => a.attributes('href'))
    expect(hrefs).toContain('/admin/agentes/7')
    expect(hrefs).toContain('/admin/execucoes?job=5')
    expect(hrefs).toContain('/admin/execucoes?job=6')
    expect(hrefs).toContain('/admin/artigos/meu-artigo')
  })
})
