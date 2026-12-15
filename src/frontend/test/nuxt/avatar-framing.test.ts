import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { mountSuspended, registerEndpoint } from '@nuxt/test-utils/runtime'
import { flushPromises } from '@vue/test-utils'
import { readBody } from 'h3'
import AuthorAvatar from '~/components/AuthorAvatar.vue'
import AdminPersonaForm from '~/components/admin/AdminPersonaForm.vue'
import { personaFx } from '../personas-fixtures'
import { button, byLabel } from './_admin'

const patches: Record<string, unknown>[] = []
let current = personaFx({ id: 7, name: 'Ana', slug: 'ana', avatar_url: 'https://cdn.test/ana.webp', avatar_focus: { x: 50, y: 50, zoom: 1 } })
registerEndpoint('/admin-api/categories', () => [])
registerEndpoint('/admin-api/personas/7', {
  handler: async (event) => {
    const body = (await readBody(event)) as Record<string, unknown>
    patches.push(body)
    current = { ...current, ...(body as object) } as typeof current
    return current
  },
})
beforeAll(() => {
  useRouter().addRoute({ path: '/admin/:rest(.*)*', component: { render: () => null } })
})
beforeEach(() => {
  clearNuxtData()
  useState('adminUser').value = { id: 1, email: 'a@b.c', name: 'Admin', is_staff: true }
  useState('adminToasts').value = []
})
const mounted: { unmount: () => void }[] = []
afterEach(() => {
  mounted.splice(0).forEach((w) => w.unmount())
  patches.length = 0
  current = personaFx({ id: 7, name: 'Ana', slug: 'ana', avatar_url: 'https://cdn.test/ana.webp', avatar_focus: { x: 50, y: 50, zoom: 1 } })
})

describe('AuthorAvatar', () => {
  it('aplica object-position, scale e transform-origin a partir do focus', async () => {
    const w = await mountSuspended(AuthorAvatar, { props: { name: 'Ana', src: 'https://x/a.png', size: 56, focus: { x: 25, y: 75, zoom: 2.5 } } })
    const style = w.find('img').attributes('style')!
    expect(style).toContain('object-position: 25% 75%')
    expect(style).toContain('scale(2.5)')
    expect(style).toContain('transform-origin: 25% 75%')
    expect(w.attributes('style')).toContain('width: 56px')
  })
  it('sem focus, centraliza em 1×', async () => {
    const w = await mountSuspended(AuthorAvatar, { props: { name: 'Ana', src: 'https://x/a.png' } })
    const style = w.find('img').attributes('style')!
    expect(style).toContain('object-position: 50% 50%')
    expect(style).toContain('scale(1)')
  })
  it('sem foto, mostra as iniciais', async () => {
    const w = await mountSuspended(AuthorAvatar, { props: { name: 'Ana Paula', src: null, focus: { x: 1, y: 1, zoom: 3 } } })
    expect(w.find('img').exists()).toBe(false)
    expect(w.text()).toBe('AP')
  })
})

describe('AdminPersonaForm: enquadramento', () => {
  const mnt = async (item = current) => {
    const w = await mountSuspended(AdminPersonaForm, { route: '/admin/personas/7', props: { item }, attachTo: document.body })
    mounted.push(w)
    await flushPromises()
    return w
  }
  const save = async (w: Awaited<ReturnType<typeof mnt>>) => {
    await button(w, 'Salvar').trigger('click')
    await flushPromises()
    await vi.waitFor(() => expect(patches).toHaveLength(1))
  }
  const circle = (w: Awaited<ReturnType<typeof mnt>>) => w.find('[aria-label="Enquadramento da foto"]')

  it('só aparece com foto, e o círculo é descrito e focável', async () => {
    const w = await mnt(personaFx({ id: 7, avatar_url: null }))
    expect(w.text()).not.toContain('Ajustar enquadramento')
    const w2 = await mnt()
    expect(w2.text()).toContain('Ajustar enquadramento')
    expect(circle(w2).attributes('tabindex')).toBe('0')
    const hint = document.getElementById(circle(w2).attributes('aria-describedby')!) ?? w2.find(`#${circle(w2).attributes('aria-describedby')}`).element
    expect(hint.textContent).toContain('Arraste')
  })

  it('arrastar para a direita move a foto para a direita (x diminui) e limita em 0–100', async () => {
    const w = await mnt()
    const c = circle(w)
    await c.trigger('pointerdown', { clientX: 100, clientY: 100, pointerId: 1, button: 0 })
    await c.trigger('pointermove', { clientX: 118, clientY: 100, pointerId: 1 })
    await c.trigger('pointerup', { pointerId: 1 })
    await save(w)
    const f = patches[0]!.avatar_focus as { x: number; y: number; zoom: number }
    expect(f.x).toBeLessThan(50)
    expect(f.y).toBe(50)
  })

  it('arrasto enorme para a esquerda trava x em 100', async () => {
    const w = await mnt()
    const c = circle(w)
    await c.trigger('pointerdown', { clientX: 100, clientY: 100, pointerId: 1, button: 0 })
    await c.trigger('pointermove', { clientX: -5000, clientY: 100, pointerId: 1 })
    await c.trigger('pointerup', { pointerId: 1 })
    await save(w)
    expect((patches[0]!.avatar_focus as { x: number }).x).toBe(100)
  })

  it('slider "Zoom" altera o zoom e o preview pequeno acompanha', async () => {
    const w = await mnt()
    await byLabel(w, 'Zoom').setValue('2')
    expect(w.find('.up .author-avatar img').attributes('style')).toContain('scale(2)')
    await save(w)
    expect(patches[0]).toEqual({ avatar_focus: { x: 50, y: 50, zoom: 2 } })
  })

  it('teclado: setas movem 1%, + e − dão zoom', async () => {
    const w = await mnt()
    const c = circle(w)
    await c.trigger('keydown', { key: 'ArrowRight' })
    await c.trigger('keydown', { key: 'ArrowDown' })
    await c.trigger('keydown', { key: 'ArrowDown' })
    await c.trigger('keydown', { key: '+' })
    await c.trigger('keydown', { key: '+' })
    await c.trigger('keydown', { key: '-' })
    await save(w)
    expect(patches[0]).toEqual({ avatar_focus: { x: 49, y: 48, zoom: 1.1 } })
  })

  it('Centralizar volta a 50/50/1×', async () => {
    const w = await mnt(personaFx({ id: 7, name: 'Ana', slug: 'ana', avatar_url: 'https://cdn.test/ana.webp', avatar_focus: { x: 10, y: 90, zoom: 2 } }))
    await button(w, 'Centralizar').trigger('click')
    await save(w)
    expect(patches[0]).toEqual({ avatar_focus: { x: 50, y: 50, zoom: 1 } })
  })

  it('trocar a foto zera o enquadramento', async () => {
    const w = await mnt(personaFx({ id: 7, name: 'Ana', slug: 'ana', avatar_url: 'https://cdn.test/ana.webp', avatar_focus: { x: 10, y: 90, zoom: 2 } }))
    await w.find('input[aria-label="URL da imagem"]').setValue('https://cdn.test/nova.webp')
    await save(w)
    expect(patches[0]).toEqual({ avatar_url: 'https://cdn.test/nova.webp', avatar_focus: { x: 50, y: 50, zoom: 1 } })
  })
})
