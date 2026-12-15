import { vi } from 'vitest'
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { mountSuspended, registerEndpoint } from '@nuxt/test-utils/runtime'
import { flushPromises } from '@vue/test-utils'
import PreviewPage from '~/pages/admin/previa.vue'
import AdminMarkdownEditor from '~/components/admin/AdminMarkdownEditor.vue'
import { buildPreviewPayload, previewKey, writePreview } from '~/utils/blog-preview'
import { articleFactory } from '../fixtures'

registerEndpoint('/api/articles', () => ({ items: [articleFactory({ slug: 'real', title: 'Artigo real' })], count: 1 }))

const payload = (title = 'Prévia do teste') => buildPreviewPayload({
  title, excerpt: 'Resumo', meta_description: 'Meta do artigo', content: '## Seção\n\nTexto da prévia.', tags: ['Vendas'],
  cover_image_url: 'https://cdn.test/capa.webp', category: { name: 'Vendas', slug: 'vendas' }, sources: [], author_name: 'Ana Souza',
})

beforeAll(() => {
  useRouter().addRoute({ path: '/admin/:rest(.*)*', component: { render: () => null } })
})
beforeEach(() => {
  localStorage.clear()
  useState('adminUser').value = { id: 1, email: 'ana@ge.com', name: 'Ana Souza', is_staff: true }
})
afterEach(() => localStorage.clear())

describe('/admin/previa', () => {
  it('renderiza a prévia guardada, com faixa e Leia também', async () => {
    writePreview('run-9', payload())
    const w = await mountSuspended(PreviewPage, { route: '/admin/previa?k=run-9' })
    await vi.waitFor(() => expect(w.find('h1').text()).toBe('Prévia do teste'))
    expect(w.find('[role="status"]').text()).toContain('este artigo ainda não foi publicado')
    expect(w.text()).toContain('Por Ana Souza')
    expect(w.find('.cover img').attributes('src')).toBe('https://cdn.test/capa.webp')
    await vi.waitFor(() => expect(w.text()).toContain('Artigo real'))
  })

  it('mostra estado vazio sem chave ou expirada', async () => {
    const w = await mountSuspended(PreviewPage, { route: '/admin/previa?k=nada' })
    await vi.waitFor(() => expect(w.text()).toContain('Prévia expirada. Abra de novo pela tela de revisão.'))
    expect(w.find('h1').exists()).toBe(false)
  })

  it('atualiza ao vivo no evento storage', async () => {
    writePreview('run-9', payload())
    const w = await mountSuspended(PreviewPage, { route: '/admin/previa?k=run-9' })
    await vi.waitFor(() => expect(w.find('h1').text()).toBe('Prévia do teste'))
    writePreview('run-9', payload('Título novo'))
    window.dispatchEvent(new StorageEvent('storage', { key: previewKey('run-9') }))
    await flushPromises()
    expect(w.find('h1').text()).toBe('Título novo')
  })
})

describe('AdminMarkdownEditor "Ver no blog"', () => {
  it('só aparece com blogPreview e emite o evento, fora do tablist', async () => {
    const off = await mountSuspended(AdminMarkdownEditor, { props: { modelValue: 'x' } })
    expect(off.text()).not.toContain('Ver no blog')
    const on = await mountSuspended(AdminMarkdownEditor, { props: { modelValue: 'x', blogPreview: true } })
    const btn = on.findAll('button').find((b) => b.text().includes('Ver no blog'))!
    expect(btn.attributes('role')).toBeUndefined()
    expect(on.findAll('[role="tab"]')).toHaveLength(2)
    await btn.trigger('click')
    expect(on.emitted('open-blog-preview')).toHaveLength(1)
    expect(off.emitted('open-blog-preview')).toBeUndefined()
  })
})
