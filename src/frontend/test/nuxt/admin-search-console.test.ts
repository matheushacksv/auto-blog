import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { mountSuspended, registerEndpoint } from '@nuxt/test-utils/runtime'
import { flushPromises } from '@vue/test-utils'
import { createError, getQuery, readBody, setResponseStatus } from 'h3'
import AdminSearchConsole from '~/components/admin/AdminSearchConsole.vue'
import AdminSearchConsoleOverview from '~/components/admin/AdminSearchConsoleOverview.vue'
import type { EmbeddingStatus, SearchConsoleConfig, SearchConsoleConfigInput, SearchConsoleOverview } from '~~/shared/types/search-console'
import type { WorkflowListItem, WorkflowTemplate } from '~~/shared/types/workflows'
import { runFx, templateFx, workflowListFx } from '../workflows-fixtures'
import { button, byLabel, pickFile } from './_admin'

const configFx = (over: Partial<SearchConsoleConfig> = {}): SearchConsoleConfig => ({
  configured: true,
  property: 'sc-domain:grupoenriquecedor.com.br',
  client_email: 'search-console@projeto.iam.gserviceaccount.com',
  last_sync_at: '2026-12-13T12:00:00Z',
  last_error: '',
  last_error_code: '',
  ...over,
})

const embeddingsFx = (over: Partial<EmbeddingStatus> = {}): EmbeddingStatus => ({
  enabled: true,
  articles_indexed: 18,
  articles_total: 20,
  cases_indexed: 4,
  cases_total: 5,
  ...over,
})

const overviewFx = (over: Partial<SearchConsoleOverview> = {}): SearchConsoleOverview => ({
  configured: true,
  last_sync_at: '2026-12-13T12:00:00Z',
  totals: { clicks: 120, impressions: 2400, ctr: 0.05, position: 12.3, clicks_prev: 80, impressions_prev: 2000, position_prev: 10.1 },
  top_pages: [{ path: '/artigos/follow-up', title: 'Follow-up que funciona', clicks: 80, impressions: 1200, position: 8.4 }],
  top_queries: [{ query: 'como fazer follow up', clicks: 35, impressions: 500, position: 7.2 }],
  opportunities: [{ query: 'cadencia de vendas', impressions: 300, clicks: 4, position: 12.8, path: null }],
  refresh_candidates: [{
    article_id: 31,
    slug: 'prospeccao',
    title: 'Prospecção comercial',
    reason: 'clicks_drop',
    metrics: { clicks_now: 58, clicks_prev: 100, position_now: 12, position_prev: 9 },
  }],
  ...over,
})

let config = configFx()
let embeddings = embeddingsFx()
let overview = overviewFx()
let workflows: WorkflowListItem[] = []
let templates: WorkflowTemplate[] = []
let calls: { method: string; path: string; body: unknown }[] = []
let overviewDays: unknown[] = []
let failNext: { status: number; data: unknown } | null = null

const last = (method: string, path: string) => calls.filter((call) => call.method === method && call.path === path).at(-1)
const fail = () => {
  const failure = failNext!
  failNext = null
  return createError({ statusCode: failure.status, data: failure.data })
}

registerEndpoint('/admin-api/search-console/config', {
  method: 'GET',
  handler: () => config,
})
registerEndpoint('/admin-api/search-console/config', {
  method: 'PUT',
  handler: async (event) => {
    const body = (await readBody(event)) as SearchConsoleConfigInput
    calls.push({ method: 'PUT', path: '/search-console/config', body })
    if (failNext) throw fail()
    config = configFx({ property: body.property })
    return config
  },
})
registerEndpoint('/admin-api/search-console/config', {
  method: 'DELETE',
  handler: () => {
    calls.push({ method: 'DELETE', path: '/search-console/config', body: null })
    config = configFx({ configured: false, property: '', client_email: '', last_sync_at: null })
    return null
  },
})
registerEndpoint('/admin-api/search-console/sync', {
  method: 'POST',
  handler: () => {
    calls.push({ method: 'POST', path: '/search-console/sync', body: null })
    if (failNext) throw fail()
    config = { ...config, last_sync_at: '2026-12-14T12:00:00Z', last_error: '', last_error_code: '' }
    return config
  },
})
registerEndpoint('/admin-api/embeddings/status', () => embeddings)
registerEndpoint('/admin-api/search-console/overview', (event) => {
  overviewDays.push(getQuery(event).days)
  return overview
})
registerEndpoint('/admin-api/workflows/7/runs', {
  method: 'POST',
  handler: async (event) => {
    const body = await readBody(event)
    calls.push({ method: 'POST', path: '/workflows/7/runs', body })
    if (failNext) throw fail()
    setResponseStatus(event, 201)
    return runFx({ id: 99, workflow: { id: 7, name: 'Atualização semanal' }, status: 'pending' })
  },
})
registerEndpoint('/admin-api/workflows/templates', () => templates)

beforeAll(() => {
  useRouter().addRoute({ path: '/admin/:rest(.*)*', component: { render: () => null } })
})

beforeEach(async () => {
  clearNuxtData()
  await clearError()
  useState('adminUser').value = { id: 1, email: 'ana@ge.com', name: 'Ana', is_staff: true }
  useState('adminToasts').value = []
  config = configFx()
  embeddings = embeddingsFx()
  overview = overviewFx()
  workflows = [workflowListFx({ id: 7, name: 'Atualização semanal', mode: 'refresh' })]
  templates = [templateFx({
    key: 'atualizar-artigos',
    name: 'Atualizar artigos em queda',
    workflow: { ...templateFx().workflow, mode: 'refresh' },
  })]
  calls = []
  overviewDays = []
  failNext = null
})

afterEach(() => {
  vi.unstubAllGlobals()
})

async function mountConfig() {
  const wrapper = await mountSuspended(AdminSearchConsole)
  await vi.waitFor(() => expect(wrapper.find('[data-testid="search-console-state"]').exists()).toBe(true))
  await flushPromises()
  return wrapper
}

async function mountOverview(rows: WorkflowListItem[] | null = workflows) {
  const wrapper = await mountSuspended(AdminSearchConsoleOverview, { props: { workflows: rows }, route: '/admin' })
  await flushPromises()
  await vi.waitFor(() => expect(wrapper.text()).not.toContain('Carregando desempenho…'))
  return wrapper
}

describe('configuração do Search Console', () => {
  it('mostra configuração, sincronização, erro traduzido, client_email e embeddings ativos', async () => {
    config = configFx({ last_error: 'forbidden', last_error_code: 'search_console_forbidden' })
    const writeText = vi.fn().mockResolvedValue(undefined)
    vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } })
    const wrapper = await mountConfig()

    expect(wrapper.find('[data-testid="search-console-state"]').text()).toBe('Configurado')
    expect(wrapper.text()).toContain('Última sincronização:')
    expect(wrapper.text()).toContain('13/12/2026')
    expect(wrapper.find('[data-testid="search-console-sync-error"]').text()).toContain('permissão Restrita')
    expect(wrapper.find('[data-testid="embedding-status"]').text()).toContain('Ativa: usa a chave da OpenAI · 18 de 20 artigos indexados')
    expect(wrapper.text()).toContain('4 de 5 cases indexados')
    expect(wrapper.text()).toContain('No Search Console → Configurações → Usuários e permissões → Adicionar usuário')

    await button(wrapper, /Copiar/).trigger('click')
    expect(writeText).toHaveBeenCalledWith('search-console@projeto.iam.gserviceaccount.com')
    await vi.waitFor(() => expect(button(wrapper, /Copiado/).exists()).toBe(true))
  })

  it('mostra os estados não configurado e busca semântica inativa', async () => {
    config = configFx({ configured: false, property: '', client_email: '', last_sync_at: null })
    embeddings = embeddingsFx({ enabled: false, articles_indexed: 0, articles_total: 20, cases_indexed: 0, cases_total: 5 })
    const wrapper = await mountConfig()

    expect(wrapper.find('[data-testid="search-console-state"]').text()).toBe('Não configurado')
    expect(wrapper.text()).toContain('Última sincronização: ainda não realizada')
    expect(wrapper.find('[data-testid="embedding-status"]').text()).toBe('Inativa: cadastre a chave da OpenAI')
    expect(wrapper.findAll('button').some((item) => item.text().includes('Sincronizar agora'))).toBe(false)
    expect(wrapper.find('.search-console').findAll('button').some((item) => item.text() === 'Remover')).toBe(false)
  })

  it('salva o JSON colado no formato do contrato e nunca volta a exibir o segredo', async () => {
    config = configFx({ configured: false, property: '', client_email: '', last_sync_at: null })
    const secret = JSON.stringify({ type: 'service_account', client_email: 'nova@conta.iam', private_key: 'segredo-privado' })
    const wrapper = await mountConfig()
    await byLabel(wrapper, 'Propriedade').setValue(' sc-domain:grupoenriquecedor.com.br ')
    await byLabel(wrapper, 'JSON da service account').setValue(secret)
    await wrapper.find('form').trigger('submit')

    await vi.waitFor(() => expect(last('PUT', '/search-console/config')).toBeTruthy())
    expect(last('PUT', '/search-console/config')!.body).toEqual({
      property: 'sc-domain:grupoenriquecedor.com.br',
      service_account_json: secret,
    })
    await vi.waitFor(() => expect(wrapper.find('[data-testid="search-console-state"]').text()).toBe('Configurado'))
    expect((byLabel(wrapper, 'Novo JSON da service account (substitui o atual)').element as HTMLTextAreaElement).value).toBe('')
    expect(wrapper.html()).not.toContain('segredo-privado')
    expect(wrapper.html()).not.toContain(secret)
  })

  it('lê um arquivo JSON para o campo sem expor seu conteúdo depois de salvar', async () => {
    config = configFx({ configured: false, property: '', client_email: '', last_sync_at: null })
    const secret = JSON.stringify({ type: 'service_account', client_email: 'arquivo@conta.iam', private_key: 'segredo-do-arquivo' })
    const wrapper = await mountConfig()
    await pickFile(wrapper.find('input[type="file"]'), new File([secret], 'conta.json', { type: 'application/json' }))
    await vi.waitFor(() => expect(wrapper.text()).toContain('conta.json pronto para envio'))
    expect((byLabel(wrapper, 'JSON da service account').element as HTMLTextAreaElement).value).toBe(secret)

    await byLabel(wrapper, 'Propriedade').setValue('https://grupoenriquecedor.com.br/')
    await wrapper.find('form').trigger('submit')
    await vi.waitFor(() => expect(last('PUT', '/search-console/config')!.body).toEqual({ property: 'https://grupoenriquecedor.com.br/', service_account_json: secret }))
    await vi.waitFor(() => expect(wrapper.html()).not.toContain('segredo-do-arquivo'))
    expect((wrapper.find('input[type="file"]').element as HTMLInputElement).value).toBe('')
  })

  it.each([
    ['invalid_property', 'property', 'Propriedade inválida'],
    ['invalid_service_account', 'service_account_json', 'não é uma service account válida'],
  ])('mostra o erro %s no campo correto', async (code, field, message) => {
    config = configFx({ configured: false, property: '', client_email: '', last_sync_at: null })
    const wrapper = await mountConfig()
    await byLabel(wrapper, 'Propriedade').setValue('valor-inválido')
    await byLabel(wrapper, 'JSON da service account').setValue('{"type":"service_account"}')
    failNext = { status: 422, data: { detail: message, code, field } }
    await wrapper.find('form').trigger('submit')

    await vi.waitFor(() => expect(wrapper.find('[data-testid="search-console-action-error"]').text()).toContain(message))
    expect(last('PUT', '/search-console/config')).toBeTruthy()
    expect(wrapper.text()).toContain(message)
  })

  it('sincroniza agora e atualiza a data exibida', async () => {
    const wrapper = await mountConfig()
    await button(wrapper, /Sincronizar agora/).trigger('click')
    await vi.waitFor(() => expect(last('POST', '/search-console/sync')).toBeTruthy())
    await vi.waitFor(() => expect(wrapper.text()).toContain('14/12/2026'))
  })

  it('mostra search_console_forbidden em pt-BR ao sincronizar', async () => {
    const wrapper = await mountConfig()
    failNext = { status: 422, data: { detail: 'forbidden', code: 'search_console_forbidden' } }
    await button(wrapper, /Sincronizar agora/).trigger('click')
    await vi.waitFor(() => expect(wrapper.find('[data-testid="search-console-action-error"]').text()).toContain('Adicione o client_email como usuário'))
  })

  it('remove somente depois da confirmação', async () => {
    const wrapper = await mountConfig()
    await button(wrapper, 'Remover').trigger('click')
    await flushPromises()
    expect(wrapper.find('dialog').text()).toContain('A propriedade e a credencial serão removidas')
    expect(last('DELETE', '/search-console/config')).toBeUndefined()

    await wrapper.findAll('dialog .buttons button').at(-1)!.trigger('click')
    await vi.waitFor(() => expect(last('DELETE', '/search-console/config')).toBeTruthy())
    await vi.waitFor(() => expect(wrapper.find('[data-testid="search-console-state"]').text()).toBe('Não configurado'))
  })
})

describe('Desempenho no Google', () => {
  it('mostra totais, variações, rankings, oportunidades e motivo da queda; filtra o período', async () => {
    const wrapper = await mountOverview()
    await vi.waitFor(() => expect(wrapper.find('[data-testid="top-pages"]').exists()).toBe(true))

    expect(wrapper.text()).toContain('120')
    expect(wrapper.text()).toContain('+20% em relação ao período anterior')
    expect(wrapper.text()).toContain('5%')
    expect(wrapper.text()).toContain('+1 p.p. em relação ao período anterior')
    expect(wrapper.find('[data-testid="top-pages"]').text()).toContain('Follow-up que funciona')
    expect(wrapper.find('[data-testid="top-queries"]').text()).toContain('como fazer follow up')
    expect(wrapper.find('[data-testid="topic-opportunities"]').text()).toContain('cadencia de vendas')
    expect(wrapper.find('[data-testid="refresh-candidates"]').text()).toContain('Cliques caíram 42%')
    expect(wrapper.find('table').exists()).toBe(false)

    await button(wrapper, '7 dias').trigger('click')
    await vi.waitFor(() => expect(overviewDays).toContain('7'))
    expect(button(wrapper, '7 dias').attributes('aria-pressed')).toBe('true')
  })

  it('mostra estado vazio sem quebrar os totais ausentes', async () => {
    overview = overviewFx({ totals: { clicks: 0, impressions: 0, ctr: 0, position: null, clicks_prev: 0, impressions_prev: 0, position_prev: null }, top_pages: [], top_queries: [], opportunities: [], refresh_candidates: [] })
    const wrapper = await mountOverview()
    await vi.waitFor(() => expect(wrapper.text()).toContain('Nenhum dado neste período'))
    expect(wrapper.text()).toContain('Ainda não há dados do Google')
  })

  it('sem configuração, convida a configurar em Chaves de API', async () => {
    overview = overviewFx({ configured: false, last_sync_at: null, totals: { clicks: 0, impressions: 0, ctr: 0, position: null, clicks_prev: 0, impressions_prev: 0, position_prev: null }, top_pages: [], top_queries: [], opportunities: [], refresh_candidates: [] })
    const wrapper = await mountOverview()
    await vi.waitFor(() => expect(wrapper.text()).toContain('Conecte o Search Console'))
    const link = wrapper.find('a[href="/admin/chaves"]')
    expect(link.exists()).toBe(true)
    expect(link.text()).toBe('Configurar em Chaves de API')
    expect(wrapper.find('.filters').exists()).toBe(false)
  })

  it('Atualizar agora escolhe o fluxo refresh ativo e envia article_id', async () => {
    workflows = [workflowListFx({ id: 2, mode: 'new' }), workflowListFx({ id: 7, mode: 'refresh', is_active: true })]
    const wrapper = await mountOverview()
    await vi.waitFor(() => expect(wrapper.find('[data-testid="refresh-31"]').exists()).toBe(true))
    await wrapper.find('[data-testid="refresh-31"]').trigger('click')

    await vi.waitFor(() => expect(last('POST', '/workflows/7/runs')?.body).toEqual({ article_id: 31 }))
    await vi.waitFor(() => expect(wrapper.find('a[href="/admin/fluxos/execucoes/99"]').exists()).toBe(true))
  })

  it('mostra article_not_refreshable sem perder o candidato', async () => {
    const wrapper = await mountOverview()
    await vi.waitFor(() => expect(wrapper.find('[data-testid="refresh-31"]').exists()).toBe(true))
    failNext = { status: 422, data: { detail: 'not refreshable', code: 'article_not_refreshable' } }
    await wrapper.find('[data-testid="refresh-31"]').trigger('click')
    await vi.waitFor(() => expect(wrapper.text()).toContain('não pode ser atualizado porque não está publicado'))
    expect(wrapper.find('[data-testid="refresh-candidates"]').text()).toContain('Prospecção comercial')
  })

  it('sem fluxo refresh, oferece criar a partir do template', async () => {
    workflows = [workflowListFx({ id: 2, mode: 'new' })]
    const wrapper = await mountOverview()
    await vi.waitFor(() => expect(wrapper.find('[data-testid="refresh-31"]').exists()).toBe(true))
    expect(wrapper.text()).toContain('Nenhum fluxo de atualização está ativo')
    await button(wrapper, 'Criar fluxo de atualização').trigger('click')

    await vi.waitFor(() => expect(useRouter().currentRoute.value.fullPath).toBe('/admin/fluxos/novo?template=atualizar-artigos'))
    expect(calls.some((call) => call.path === '/workflows/7/runs')).toBe(false)
  })
})
