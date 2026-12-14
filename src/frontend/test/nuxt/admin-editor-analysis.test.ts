import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { mountSuspended, registerEndpoint } from '@nuxt/test-utils/runtime'
import { flushPromises } from '@vue/test-utils'
import { readBody } from 'h3'
import AdminArticleForm from '~/components/admin/AdminArticleForm.vue'
import type { ArticleAnalysis } from '~~/shared/types/editor'
import { analysisFactory } from '../editor-fixtures'
import { articleDetail, byLabel } from './_admin'

let bodies: Record<string, unknown>[] = []
let analyzeResult: () => ArticleAnalysis | Promise<ArticleAnalysis> = () => analysisFactory()

registerEndpoint('/admin-api/articles/analyze', {
  method: 'POST',
  handler: async (event) => {
    bodies.push((await readBody(event)) as Record<string, unknown>)
    return analyzeResult()
  },
})
registerEndpoint('/admin-api/categories', () => [])
registerEndpoint('/admin-api/tags', () => [])

const mounted: { unmount: () => void }[] = []
async function mnt(width: number, props: Record<string, unknown> = {}) {
  Object.defineProperty(window, 'innerWidth', { value: width, configurable: true })
  const w = await mountSuspended(AdminArticleForm, { route: '/admin/artigos/novo', props, attachTo: document.body } as never)
  mounted.push(w)
  await flushPromises()
  return w
}
const wide = (props?: Record<string, unknown>) => mnt(1400, props)
const narrow = (props?: Record<string, unknown>) => mnt(800, props)
const openAnalysis = async (w: Awaited<ReturnType<typeof mnt>>) => {
  await w.find('[data-tab="analysis"]').trigger('click')
}

beforeAll(() => {
  useRouter().addRoute({ path: '/admin/:rest(.*)*', component: { render: () => null } })
})
beforeEach(() => {
  clearNuxtData()
  useState('adminUser').value = { id: 1, email: 'a@b.c', name: 'Ana', is_staff: true }
  bodies = []
  analyzeResult = () => analysisFactory()
})
afterEach(() => {
  mounted.splice(0).forEach((w) => w.unmount())
  vi.restoreAllMocks()
})

describe('editor: prévia ao vivo', () => {
  it('atualiza o Markdown renderizado com debounce de 300 ms, com título e resumo', async () => {
    const w = await wide()
    await byLabel(w, 'Título').setValue('Meu funil')
    await byLabel(w, 'Resumo').setValue('Resumo curto.')
    await byLabel(w, 'Texto do artigo').setValue('## Primeiro\n\nTexto **forte**.')
    // Dentro do debounce ainda não renderizou.
    expect(w.find('[data-testid="preview"] .prose h2').exists()).toBe(false)
    await vi.waitFor(() => expect(w.find('[data-testid="preview"] .prose h2').attributes('id')).toBe('primeiro'), { timeout: 1500 })
    const prev = w.find('[data-testid="preview"]')
    expect(prev.find('h1').text()).toBe('Meu funil')
    expect(prev.text()).toContain('Resumo curto.')
    expect(prev.find('strong').text()).toBe('forte')
    await byLabel(w, 'Texto do artigo').setValue('## Segundo')
    await vi.waitFor(() => expect(w.find('[data-testid="preview"] .prose h2').attributes('id')).toBe('segundo'), { timeout: 1500 })
  })

  it('sem HTML perigoso (mesmo renderer da página pública)', async () => {
    const w = await wide()
    await byLabel(w, 'Texto do artigo').setValue('Oi <script>x</script>')
    await vi.waitFor(() => expect(w.find('[data-testid="preview"] .prose').exists()).toBe(true), { timeout: 1500 })
    expect(w.find('[data-testid="preview"] script').exists()).toBe(false)
  })
})

describe('editor: análise ao vivo', () => {
  it('só chama a análise com a aba aberta e depois de 800 ms sem digitar, mandando o formulário', async () => {
    const w = await wide({ article: articleDetail({ slug: 'meu-artigo', title: 'Meu artigo', meta_description: 'Meta', content: 'Texto inicial.' }) })
    await openAnalysis(w)
    await vi.waitFor(() => expect(bodies).toHaveLength(1))
    expect(bodies[0]).toEqual({
      title: 'Meu artigo',
      excerpt: expect.any(String),
      meta_description: 'Meta',
      content: 'Texto inicial.',
      tags: expect.any(Array),
      slug: 'meu-artigo',
    })

    // Várias teclas seguidas viram uma única chamada.
    const area = byLabel(w, 'Texto do artigo')
    await area.setValue('um')
    await area.setValue('um dois')
    await area.setValue('um dois três')
    await new Promise((r) => setTimeout(r, 300))
    expect(bodies).toHaveLength(1)
    await vi.waitFor(() => expect(bodies).toHaveLength(2), { timeout: 2000 })
    expect(bodies[1]!.content).toBe('um dois três')
  })

  it('não analisa texto vazio nem com a aba de prévia aberta', async () => {
    const w = await wide()
    await byLabel(w, 'Texto do artigo').setValue('Algum texto')
    await new Promise((r) => setTimeout(r, 1000))
    expect(bodies).toHaveLength(0)
    await openAnalysis(w)
    await byLabel(w, 'Texto do artigo').setValue('')
    await byLabel(w, 'Título').setValue('')
    await new Promise((r) => setTimeout(r, 1000))
    expect(bodies).toHaveLength(0)
    expect(w.text()).toContain('Escreva o título e o texto')
  })

  it('cancela a requisição anterior e ignora a resposta velha', async () => {
    const abort = vi.spyOn(AbortController.prototype, 'abort')
    let release!: () => void
    analyzeResult = () => {
      if (bodies.length === 1) return new Promise((r) => { release = () => r(analysisFactory({ score: 11 })) })
      return analysisFactory({ score: 93 })
    }
    const w = await wide()
    await byLabel(w, 'Texto do artigo').setValue('primeiro texto')
    await openAnalysis(w)
    await vi.waitFor(() => expect(bodies).toHaveLength(1))
    await byLabel(w, 'Texto do artigo').setValue('segundo texto')
    await vi.waitFor(() => expect(bodies).toHaveLength(2), { timeout: 2000 })
    expect(abort).toHaveBeenCalled()
    await vi.waitFor(() => expect(w.find('[data-testid="score"]').text()).toBe('93'))
    release()
    await flushPromises()
    expect(w.find('[data-testid="score"]').text()).toBe('93')
  })

  it('renderiza nota, palavra-chave, checks com ícone e detalhe, FAQ e links quebrados', async () => {
    const w = await wide({ article: articleDetail({ content: 'Texto.' }) })
    await openAnalysis(w)
    await vi.waitFor(() => expect(w.find('[data-testid="score"]').exists()).toBe(true))
    expect(w.find('[data-testid="score"]').text()).toBe('72')
    expect(w.find('.score').attributes('data-tone')).toBe('warn')
    expect(w.find('[data-testid="keyword"]').text()).toBe('funil de vendas')
    const checks = w.findAll('[data-check]')
    expect(checks.map((c) => c.attributes('data-status'))).toEqual(['ok', 'warn', 'fail'])
    expect(checks[1]!.text()).toContain('98 caracteres: aumente.')
    expect(checks[0]!.find('svg').exists()).toBe(true)
    expect(w.text()).toContain('O que é um funil de vendas?')
    expect(w.text()).toContain('/artigos/nao-existe')
  })

  it('nota alta fica verde e baixa fica vermelha', async () => {
    analyzeResult = () => analysisFactory({ score: 91 })
    const w = await wide({ article: articleDetail() })
    await openAnalysis(w)
    await vi.waitFor(() => expect(w.find('.score').attributes('data-tone')).toBe('ok'))
  })

  it('mostra o erro e deixa tentar de novo', async () => {
    let fail = true
    analyzeResult = () => {
      if (fail) throw createError({ statusCode: 500, data: {} })
      return analysisFactory({ score: 66 })
    }
    const w = await wide({ article: articleDetail() })
    await openAnalysis(w)
    await vi.waitFor(() => expect(w.find('[role="alert"]').exists()).toBe(true))
    fail = false
    await w.findAll('button').find((b) => b.text() === 'Tentar de novo')!.trigger('click')
    await vi.waitFor(() => expect(w.find('[data-testid="score"]').text()).toBe('66'))
  })

  it('o botão do clichê seleciona a primeira ocorrência no textarea', async () => {
    const content = 'Abertura. No mundo atual tudo muda; no mundo atual também.'
    const w = await wide({ article: articleDetail({ content }) })
    await openAnalysis(w)
    await vi.waitFor(() => expect(w.find('.slop-btn').exists()).toBe(true))
    expect(w.find('.slop-btn').text()).toContain('no mundo atual')
    await w.find('.slop-btn').trigger('click')
    await flushPromises()
    const el = byLabel(w, 'Texto do artigo').element as HTMLTextAreaElement
    expect([el.selectionStart, el.selectionEnd]).toEqual([10, 24])
    expect(el.value.slice(el.selectionStart, el.selectionEnd).toLowerCase()).toBe('no mundo atual')
  })
})

describe('editor: contadores', () => {
  it('título n/60 e meta n/155 com cor por faixa', async () => {
    const w = await wide()
    const title = w.find('[data-testid="title-counter"]')
    const meta = w.find('[data-testid="meta-counter"]')
    expect(title.text()).toBe('0/60')
    expect(title.attributes('data-tone')).toBe('neutral')
    await byLabel(w, 'Título').setValue('a'.repeat(47))
    expect(title.text()).toBe('47/60')
    expect(title.attributes('data-tone')).toBe('ok')
    await byLabel(w, 'Título').setValue('a'.repeat(25))
    expect(title.attributes('data-tone')).toBe('warn')
    await byLabel(w, 'Título').setValue('a'.repeat(5))
    expect(title.attributes('data-tone')).toBe('fail')
    await byLabel(w, 'Descrição para o Google').setValue('b'.repeat(132))
    expect(meta.text()).toBe('132/155')
    expect(meta.attributes('data-tone')).toBe('ok')
    await byLabel(w, 'Descrição para o Google').setValue('b'.repeat(100))
    expect(meta.attributes('data-tone')).toBe('warn')
  })
})

describe('editor: layout', () => {
  it('largo (≥ 1200 px): formulário e painel lado a lado, sem aba Escrever', async () => {
    const w = await wide()
    expect(w.find('.editor').classes()).toContain('wide')
    expect(w.findAll('[role="tab"]').map((t) => t.text())).toEqual(['Prévia', 'Análise'])
    expect(w.find('.layout').isVisible()).toBe(true)
    expect(w.find('[data-testid="preview"]').exists()).toBe(true)
  })

  it('estreito (< 1200 px): abas Escrever, Prévia e Análise; Escrever é o padrão e esconde o painel', async () => {
    const w = await narrow()
    expect(w.find('.editor').classes()).not.toContain('wide')
    const tabs = w.findAll('[role="tab"]')
    expect(tabs.map((t) => t.text())).toEqual(['Escrever', 'Prévia', 'Análise'])
    expect(tabs[0]!.attributes('aria-selected')).toBe('true')
    expect(w.find('.layout').attributes('style') ?? '').not.toContain('display: none')
    expect(w.find('[data-testid="preview"]').exists()).toBe(false)

    await w.find('[data-tab="preview"]').trigger('click')
    expect(w.find('.layout').attributes('style')).toContain('display: none')
    expect(w.find('[data-testid="preview"]').exists()).toBe(true)

    await w.find('[data-tab="write"]').trigger('click')
    expect(w.find('.layout').attributes('style') ?? '').not.toContain('display: none')
  })

  it('o botão do clichê no mobile volta para Escrever e seleciona', async () => {
    const w = await narrow({ article: articleDetail({ content: 'Veja no mundo atual isso.' }) })
    await openAnalysis(w)
    await vi.waitFor(() => expect(w.find('.slop-btn').exists()).toBe(true))
    await w.find('.slop-btn').trigger('click')
    await flushPromises()
    expect(w.find('[data-tab="write"]').attributes('aria-selected')).toBe('true')
    const el = byLabel(w, 'Texto do artigo').element as HTMLTextAreaElement
    expect([el.selectionStart, el.selectionEnd]).toEqual([5, 19])
  })

  it('o aviso de alterações não salvas continua valendo', async () => {
    const w = await wide({ article: articleDetail() })
    expect(w.text()).not.toContain('Alterações não salvas')
    await byLabel(w, 'Título').setValue('Outro título')
    expect(w.text()).toContain('Alterações não salvas')
  })
})
