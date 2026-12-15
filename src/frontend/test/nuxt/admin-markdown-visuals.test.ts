import { describe, expect, it } from 'vitest'
import { mountSuspended } from '@nuxt/test-utils/runtime'
import AdminMarkdownEditor from '~/components/admin/AdminMarkdownEditor.vue'

describe('AdminMarkdownEditor: visuais', () => {
  it('botão Diagrama insere o template mermaid', async () => {
    const w = await mountSuspended(AdminMarkdownEditor, { props: { modelValue: 'Intro.' } })
    await w.find('button[aria-label="Inserir diagrama"]').trigger('click')
    const out = w.emitted('update:modelValue')!.at(-1)![0] as string
    expect(out).toContain('```mermaid\nflowchart LR')
    expect(out.startsWith('Intro.')).toBe(true)
  })

  it('botão Destaque insere > [!DICA]', async () => {
    const w = await mountSuspended(AdminMarkdownEditor, { props: { modelValue: '' } })
    await w.find('button[aria-label="Inserir destaque"]').trigger('click')
    expect(w.emitted('update:modelValue')!.at(-1)![0]).toContain('> [!DICA]')
  })

  it('avisa a troca entre Escrever e Pré-visualizar', async () => {
    const w = await mountSuspended(AdminMarkdownEditor, { props: { modelValue: 'Texto.' } })
    const [write, preview] = w.findAll('[role="tab"]')
    await preview!.trigger('click')
    await write!.trigger('click')
    expect(w.emitted('tab-change')).toEqual([['preview'], ['write']])
  })
})
