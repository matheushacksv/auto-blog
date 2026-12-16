import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mountSuspended, registerEndpoint } from '@nuxt/test-utils/runtime'
import { flushPromises } from '@vue/test-utils'
import { readBody, setResponseStatus } from 'h3'
import SourcesPage from '~/pages/admin/fontes.vue'
import AdminSourceForm from '~/components/admin/AdminSourceForm.vue'
import AdminStepRunOutput from '~/components/admin/AdminStepRunOutput.vue'
import type { SourceRule } from '~~/shared/types/sources'
import { stepRunFx } from '../workflows-fixtures'
import { apiError, button, byLabel } from './_admin'

const rule = (over: Partial<SourceRule> = {}): SourceRule => ({
  id: 1, name: 'Growth Machine', domains: ['growthmachine.com.br'], aliases: [], is_active: true,
  created_at: '2026-12-01T12:00:00Z', updated_at: '2026-12-01T12:00:00Z', ...over,
})

let rules: SourceRule[] = []
let posts: Record<string, unknown>[] = []
let patches: { id: string; body: Record<string, unknown> }[] = []
let deleted: string[] = []
let postError: ReturnType<typeof apiError> | null = null
let listError = false

registerEndpoint('/admin-api/sources', {
  handler: async (event) => {
    if (event.method === 'POST') {
      const body = (await readBody(event)) as Record<string, unknown>
      posts.push(body)
      if (postError) throw postError
      setResponseStatus(event, 201)
      return rule({ id: 9, ...(body as Partial<SourceRule>) })
    }
    if (listError) throw apiError(500, { detail: 'boom' })
    return rules
  },
})
for (const id of [1, 2]) {
  registerEndpoint(`/admin-api/sources/${id}`, {
    handler: async (event) => {
      if (event.method === 'PATCH') {
        const body = (await readBody(event)) as Record<string, unknown>
        patches.push({ id: String(id), body })
        return rule({ id, ...(body as Partial<SourceRule>) })
      }
      deleted.push(String(id))
      setResponseStatus(event, 204)
      return null
    },
  })
}

const mounted: { unmount: () => void }[] = []
beforeEach(() => {
  rules = [
    rule(),
    rule({ id: 2, name: 'MKT4EDU', domains: ['mkt4edu.com', 'mkt4edu.com.br'], aliases: ['MKT 4 EDU'] }),
  ]
  posts = []
  patches = []
  deleted = []
  postError = null
  listError = false
  clearNuxtData()
})
afterEach(() => {
  mounted.splice(0).forEach((w) => w.unmount())
  document.body.innerHTML = ''
})

async function page() {
  const w = await mountSuspended(SourcesPage as never, { route: '/admin/fontes' })
  mounted.push(w)
  await vi.waitFor(() => expect(w.find('[data-source="1"]').exists()).toBe(true))
  return w
}

describe('página de fontes', () => {
  it('lista concorrentes com chips, aliases e estado; sem seção de preferidas', async () => {
    const w = await page()
    const blocked = w.find('[data-section="blocked"]')
    expect(blocked.text()).toContain('Concorrentes bloqueados')
    expect(blocked.text()).toContain('Nunca citados nem linkados nos artigos')
    expect(blocked.text()).toContain('Growth Machine')
    expect(w.text()).not.toContain('preferidas')
    expect(w.find('[data-source="2"]').findAll('.chip').map((c) => c.text())).toEqual(['mkt4edu.com', 'mkt4edu.com.br'])
    expect(w.find('[data-source="2"]').text()).toContain('Aliases: MKT 4 EDU')
    expect(w.find('[data-source="2"] [role="switch"]').attributes('aria-checked')).toBe('true')
  })

  it('mostra estado vazio e erro com nova tentativa', async () => {
    rules = []
    const e = await mountSuspended(SourcesPage as never, { route: '/admin/fontes' })
    mounted.push(e)
    await vi.waitFor(() => expect(e.text()).toContain('Nenhum concorrente bloqueado'))
    listError = true
    clearNuxtData()
    const w2 = await mountSuspended(SourcesPage as never, { route: '/admin/fontes' })
    mounted.push(w2)
    await vi.waitFor(() => expect(w2.find('[role="alert"]').exists()).toBe(true))
    expect(w2.text()).toContain('Não foi possível carregar as fontes')
    expect(w2.text()).toContain('Tentar de novo')
  })

  it('cria um concorrente', async () => {
    const w = await page()
    await w.find('[data-section="blocked"] .btn').trigger('click')
    const form = w.find('[data-testid="source-form"]')
    await byLabel(w, 'Nome').setValue('Novo Concorrente')
    const domains = byLabel(w, 'Domínios')
    await domains.setValue('novo.com')
    await domains.trigger('keydown', { key: 'Enter' })
    await form.trigger('submit')
    await vi.waitFor(() => expect(posts).toHaveLength(1))
    expect(posts[0]).toEqual({ name: 'Novo Concorrente', domains: ['novo.com'], aliases: [], is_active: true })
  })

  it('edita só o que mudou e alterna ativo', async () => {
    const w = await page()
    await w.find('[data-source="1"] [aria-label="Editar Growth Machine"]').trigger('click')
    await byLabel(w, 'Nome').setValue('Growth Machine Ltda')
    await w.find('[data-testid="source-form"]').trigger('submit')
    await vi.waitFor(() => expect(patches).toHaveLength(1))
    expect(patches[0]).toEqual({ id: '1', body: { name: 'Growth Machine Ltda' } })
    await flushPromises()
    await w.find('[data-source="2"] [role="switch"]').trigger('click')
    await vi.waitFor(() => expect(patches).toHaveLength(2))
    expect(patches[1]).toEqual({ id: '2', body: { is_active: false } })
  })

  it('exclui depois de confirmar', async () => {
    const w = await page()
    await w.find('[data-source="1"] [aria-label="Excluir Growth Machine"]').trigger('click')
    await flushPromises()
    const dialog = w.find('dialog')
    expect(dialog.text()).toContain('deixa de ser bloqueado')
    expect(deleted).toHaveLength(0)
    await dialog.find('.btn-danger').trigger('click')
    await vi.waitFor(() => expect(deleted).toEqual(['1']))
  })
})

describe('formulário de fonte', () => {
  async function mountForm() {
    const w = await mountSuspended(AdminSourceForm)
    mounted.push(w)
    return w
  }

  it('valida nome e domínio antes de enviar', async () => {
    const w = await mountForm()
    await w.find('form').trigger('submit')
    await flushPromises()
    expect(w.text()).toContain('Informe o nome.')
    expect(w.text()).toContain('Informe ao menos um domínio.')
    expect(posts).toHaveLength(0)
  })

  it('aceita vírgula e colagem em domínios e aliases', async () => {
    const w = await mountForm()
    await byLabel(w, 'Nome').setValue('MKT4EDU')
    const domains = byLabel(w, 'Domínios')
    await domains.setValue('mkt4edu.com, www.mkt4edu.com.br,')
    await flushPromises()
    const aliases = byLabel(w, 'Aliases')
    await aliases.setValue('MKT 4 EDU')
    await aliases.trigger('keydown', { key: 'Enter' })
    await w.find('form').trigger('submit')
    await vi.waitFor(() => expect(posts).toHaveLength(1))
    expect(posts[0]).toMatchObject({ domains: ['mkt4edu.com', 'www.mkt4edu.com.br'], aliases: ['MKT 4 EDU'] })
  })

  it('pinta o erro do backend no campo (invalid_domain)', async () => {
    postError = apiError(400, { code: 'invalid_domain', field: 'domains', detail: 'Domínio inválido: "a b".' })
    const w = await mountForm()
    await byLabel(w, 'Nome').setValue('X')
    const domains = byLabel(w, 'Domínios')
    await domains.setValue('a b')
    await domains.trigger('keydown', { key: 'Enter' })
    await w.find('form').trigger('submit')
    await vi.waitFor(() => expect(w.text()).toContain('Domínio inválido'))
  })
})

describe('penalidade de concorrentes na revisão', () => {
  const out = (penalties: Record<string, number>) =>
    mountSuspended(AdminStepRunOutput, { props: { run: stepRunFx({ kind: 'review', output: { score: 40, approved: false, penalties } }) } })

  it('mostra a linha −concorrentes quando há penalidade', async () => {
    const w = await out({ slop: 0, competitors: 30 })
    const rows = w.findAll('[data-testid="review-score-breakdown"] div').map((r) => [r.find('dt').text(), r.find('dd').text()])
    expect(rows).toContainEqual(['−concorrentes', '−30'])
  })

  it('omite a linha sem penalidade de concorrentes', async () => {
    const w = await out({ slop: 0 })
    expect(w.find('[data-testid="review-score-breakdown"]').text()).not.toContain('concorrentes')
  })
})
