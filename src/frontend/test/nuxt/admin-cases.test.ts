import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { mountSuspended, registerEndpoint } from '@nuxt/test-utils/runtime'
import { flushPromises } from '@vue/test-utils'
import { readBody, setResponseStatus } from 'h3'
import CasesPage from '~/pages/admin/cases/index.vue'
import AdminCaseForm from '~/components/admin/AdminCaseForm.vue'
import type { TestimonialDetail } from '~~/shared/types/api'
import { testimonialFactory } from '../fixtures'
import { apiError, button, byLabel } from './_admin'

const posts: Record<string, unknown>[] = []
const patches: Record<string, unknown>[] = []
const deleted: string[] = []
let postError: ReturnType<typeof apiError> | null = null
let list = () => [
  testimonialFactory({ customer_name: 'Bia', slug: 'bia', position: 2, status: 'published', has_story: true }),
  testimonialFactory({ customer_name: 'Caio', slug: 'caio', position: 1, status: 'draft', company: '', role: '' }),
]

function detail(over: Partial<TestimonialDetail> = {}): TestimonialDetail {
  return { ...testimonialFactory({ customer_name: 'Bia', slug: 'bia', quote: 'Ótimo', company: 'Acme', status: 'draft' }), content: '', created_at: '2026-12-01T12:00:00Z', updated_at: '2026-12-10T12:00:00Z', ...over }
}
let current = detail()
let patchOverride: Partial<TestimonialDetail> = {}

registerEndpoint('/admin-api/testimonials', {
  handler: async (event) => {
    if (event.method === 'POST') {
      const body = (await readBody(event)) as Record<string, unknown>
      posts.push(body)
      if (postError) throw postError
      setResponseStatus(event, 201)
      return detail({ customer_name: String(body.customer_name), slug: 'cliente-acme', quote: String(body.quote) })
    }
    return list()
  },
})
registerEndpoint('/admin-api/testimonials/bia', {
  handler: async (event) => {
    if (event.method === 'PATCH') {
      const body = (await readBody(event)) as Record<string, unknown>
      patches.push(body)
      current = { ...current, ...(body as object), ...patchOverride } as TestimonialDetail
      return current
    }
    if (event.method === 'DELETE') {
      deleted.push('bia')
      setResponseStatus(event, 204)
      return null
    }
    return current
  },
})

const path = () => useRouter().currentRoute.value.fullPath
const mounted: { unmount: () => void }[] = []
async function mnt(...[component, options]: Parameters<typeof mountSuspended>) {
  const w = await mountSuspended(component, { ...options, attachTo: document.body } as never)
  mounted.push(w)
  return w
}
afterEach(() => mounted.splice(0).forEach((w) => w.unmount()))
beforeAll(() => {
  useRouter().addRoute({ path: '/admin/:rest(.*)*', component: { render: () => null } })
})
beforeEach(() => {
  patchOverride = {}
  clearNuxtData()
  useState('adminUser').value = { id: 1, email: 'a@b.c', name: 'Ana', is_staff: true }
  useState('adminToasts').value = []
  posts.length = 0
  patches.length = 0
  deleted.length = 0
  postError = null
  current = detail()
})

describe('lista de cases', () => {
  it('ordena por posição e mostra cliente, empresa, status e história', async () => {
    const w = await mnt(CasesPage, { route: '/admin/cases' })
    await flushPromises()
    const rows = w.findAll('tbody tr')
    expect(rows).toHaveLength(2)
    expect(rows[0]!.text()).toContain('Caio')
    expect(rows[0]!.text()).toContain('Rascunho')
    expect(rows[0]!.text()).toContain('Não')
    expect(rows[1]!.text()).toContain('Bia')
    expect(rows[1]!.text()).toContain('Publicado')
    expect(rows[1]!.text()).toContain('Sim')
  })
  it('clicar na linha abre o editor; vazio oferece criar', async () => {
    const w = await mnt(CasesPage, { route: '/admin/cases' })
    await flushPromises()
    await w.findAll('tbody tr')[1]!.trigger('click')
    await vi.waitFor(() => expect(path()).toBe('/admin/cases/bia'))
    list = () => []
    clearNuxtData()
    const e = await mnt(CasesPage, { route: '/admin/cases' })
    await flushPromises()
    expect(e.text()).toContain('Nenhum case ainda')
  })
})

describe('editor de case', () => {
  const mountNew = async () => {
    const w = await mnt(AdminCaseForm, { route: '/admin/cases/novo' })
    await flushPromises()
    return w
  }

  it('contador do depoimento acompanha o texto', async () => {
    const w = await mountNew()
    expect(w.text()).toContain('0/600')
    await byLabel(w, 'Depoimento').setValue('Muito bom')
    expect(w.text()).toContain('9/600')
  })

  it('acima de 600 caracteres: erro e não envia', async () => {
    const w = await mountNew()
    await byLabel(w, 'Nome do cliente').setValue('Ana')
    await byLabel(w, 'Depoimento').setValue('x'.repeat(601))
    await button(w, 'Salvar rascunho').trigger('click')
    await flushPromises()
    expect(posts).toHaveLength(0)
    expect(w.text()).toContain('Máximo de 600 caracteres.')
  })

  it('complemento sem destaque mostra o erro na hora e bloqueia o envio', async () => {
    const w = await mountNew()
    await byLabel(w, 'Nome do cliente').setValue('Ana')
    await byLabel(w, 'Depoimento').setValue('ok')
    await byLabel(w, 'Complemento do destaque').setValue('em vendas')
    expect(w.text()).toContain('O complemento só vale com um destaque')
    await button(w, 'Salvar rascunho').trigger('click')
    await flushPromises()
    expect(posts).toHaveLength(0)
    await byLabel(w, 'Destaque').setValue('+38%')
    expect(w.text()).not.toContain('O complemento só vale com um destaque')
  })

  it('cria: POST com payload completo e navega para o editor', async () => {
    const w = await mountNew()
    await byLabel(w, 'Nome do cliente').setValue('Ana Souza')
    await byLabel(w, 'Empresa').setValue('Acme')
    await byLabel(w, 'Depoimento').setValue('Excelente')
    await byLabel(w, 'Destaque').setValue('+38%')
    await byLabel(w, 'Posição').setValue('3')
    await button(w, 'Publicar').trigger('click')
    await vi.waitFor(() => expect(posts).toHaveLength(1))
    expect(posts[0]).toEqual({
      customer_name: 'Ana Souza', role: '', company: 'Acme', photo_url: null, quote: 'Excelente', highlight: '+38%', highlight_label: '',
      title: '', slug: 'ana-souza-acme', cover_image_url: null, content: '', status: 'published', position: 3,
    })
    await vi.waitFor(() => expect(path()).toBe('/admin/cases/cliente-acme'))
  })

  it('a prévia usa o card da home e reflete o que é digitado', async () => {
    const w = await mountNew()
    await byLabel(w, 'Nome do cliente').setValue('Ana Souza')
    await byLabel(w, 'Depoimento').setValue('Gostei muito')
    await byLabel(w, 'Destaque').setValue('+38%')
    const card = w.find('figure.testimonial-card')
    expect(card.text()).toContain('Ana Souza')
    expect(card.text()).toContain('Gostei muito')
    expect(card.text()).toContain('+38%')
    expect(w.find('[inert] figure').exists()).toBe(true)
  })

  it('edita: PATCH só com o campo alterado; foto removida vai como null', async () => {
    current = detail({ photo_url: 'https://x.com/f.webp' })
    const w = await mnt(AdminCaseForm, { route: '/admin/cases/bia', props: { item: current } })
    await flushPromises()
    await byLabel(w, 'Cargo').setValue('CEO')
    await w.findAll('button').find((b) => b.text() === 'Remover')!.trigger('click')
    await button(w, 'Salvar rascunho').trigger('click')
    await vi.waitFor(() => expect(patches).toHaveLength(1))
    expect(patches[0]).toEqual({ role: 'CEO', photo_url: null })
  })

  it('usa o detalhe devolvido pelo PATCH (content do servidor), sem refetch', async () => {
    patchOverride = { content: '## Normalizado pelo servidor', updated_at: '2026-12-11T10:00:00Z' }
    current = detail()
    const w = await mnt(AdminCaseForm, { route: '/admin/cases/bia', props: { item: current } })
    await flushPromises()
    await byLabel(w, 'Cargo').setValue('CEO')
    await button(w, 'Salvar rascunho').trigger('click')
    await vi.waitFor(() => expect(patches).toHaveLength(1))
    await vi.waitFor(() => expect((byLabel(w, 'Texto da história').element as HTMLTextAreaElement).value).toBe('## Normalizado pelo servidor'))
    expect(w.text()).not.toContain('Alterações não salvas')
  })

  it('erro com code/field (highlight_label_requires_highlight) pinta o complemento', async () => {
    postError = apiError(422, { detail: [{ type: 'highlight_label_requires_highlight', loc: ['body', 'payload'], msg: 'Value error, x' }] })
    const w = await mountNew()
    await byLabel(w, 'Nome do cliente').setValue('Ana')
    await byLabel(w, 'Depoimento').setValue('ok')
    await button(w, 'Salvar rascunho').trigger('click')
    await vi.waitFor(() => expect(w.text()).toContain('O complemento só vale com um destaque'))
  })

  it('Ver no blog só para publicado; leva a /clientes/{slug}', async () => {
    const d = await mnt(AdminCaseForm, { route: '/admin/cases/bia', props: { item: detail() } })
    expect(d.find('a[target="_blank"]').exists()).toBe(false)
    const p = await mnt(AdminCaseForm, { route: '/admin/cases/bia', props: { item: detail({ status: 'published' }) } })
    expect(p.find('a[target="_blank"]').attributes('href')).toBe('/clientes/bia')
  })

  it('erro de campo do backend aparece no campo', async () => {
    postError = apiError(422, { detail: [{ type: 'string_too_long', loc: ['body', 'data', 'highlight'], msg: 'x', ctx: { max_length: 40 } }] })
    const w = await mountNew()
    await byLabel(w, 'Nome do cliente').setValue('Ana')
    await byLabel(w, 'Depoimento').setValue('ok')
    await button(w, 'Salvar rascunho').trigger('click')
    await vi.waitFor(() => expect(w.text()).toContain('Máximo de 40 caracteres.'))
    expect(byLabel(w, 'Destaque').attributes('aria-invalid')).toBe('true')
  })

  it('exclui com confirmação', async () => {
    const w = await mnt(AdminCaseForm, { route: '/admin/cases/bia', props: { item: detail() } })
    await w.findAll('button').find((b) => b.text() === 'Excluir' && b.classes().includes('btn-ghost'))!.trigger('click')
    expect(deleted).toHaveLength(0)
    await w.findAll('dialog').find((d) => d.text().includes('Excluir case?'))!.find('.btn-danger').trigger('click')
    await vi.waitFor(() => expect(deleted).toEqual(['bia']))
    await vi.waitFor(() => expect(path()).toBe('/admin/cases'))
  })
})
