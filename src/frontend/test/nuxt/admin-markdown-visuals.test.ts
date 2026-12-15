import { nextTick } from 'vue'
import { afterEach, describe, expect, it } from 'vitest'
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

describe('AdminMarkdownEditor: editor de diagramas', () => {
  const ONE = 'Intro.\n\n```mermaid\nflowchart LR\n  A["Lead"] --> B["Venda"]\n```\n\nResumo.\n'
  const TWO = `${ONE}\n\`\`\`mermaid\npie\n  "Indicação" : 45\n  "Anúncios" : 30\n\`\`\`\n\nOutro resumo.\n`

  const mounted: { unmount: () => void }[] = []
  afterEach(() => { for (const w of mounted.splice(0)) w.unmount() })

  async function open(md: string) {
    const w = await mountSuspended(AdminMarkdownEditor, { props: { modelValue: md }, attachTo: document.body })
    await w.find('[data-testid="edit-diagrams"]').trigger('click')
    await nextTick()
    mounted.push(w)
    return w
  }
  const dlg = () => [...document.body.querySelectorAll('dialog')].at(-1) as HTMLElement
  const q = <T extends Element>(sel: string) => dlg().querySelector(sel) as T
  const qa = <T extends Element>(sel: string) => [...dlg().querySelectorAll(sel)] as T[]
  const clickText = async (text: string) => {
    const b = qa<HTMLButtonElement>('button').find((x) => (x.textContent!.trim().includes(text) || x.getAttribute('aria-label') === text))
    if (!b) throw new Error(`botão ${text}`)
    b.click()
    await nextTick()
  }
  const type = async (el: HTMLInputElement | HTMLTextAreaElement, value: string) => {
    el.value = value
    el.dispatchEvent(new Event('input'))
    await nextTick()
  }

  it('botão só aparece quando há diagrama', async () => {
    const none = await mountSuspended(AdminMarkdownEditor, { props: { modelValue: 'Sem diagrama.' } })
    expect(none.find('[data-testid="edit-diagrams"]').exists()).toBe(false)
    const one = await mountSuspended(AdminMarkdownEditor, { props: { modelValue: ONE } })
    expect(one.find('[data-testid="edit-diagrams"]').text()).toContain('Editar diagramas')
  })

  it('edita um rótulo e Aplicar emite só aquele bloco trocado', async () => {
    const w = await open(ONE)
    const box = q<HTMLInputElement>('input[aria-label="Texto da caixa 2"]')
    expect(box.value).toBe('Venda')
    await type(box, 'Fechamento "VIP"')
    expect(q('[data-testid="diagram-count"]').textContent).toBe('2/12 itens')
    await clickText('Aplicar')
    const out = w.emitted('update:modelValue')!.at(-1)![0] as string
    expect(out).toBe(ONE.replace('  A["Lead"] --> B["Venda"]', '  A["Lead"]\n  B["Fechamento #quot;VIP#quot;"]\n  A --> B'))
  })

  it('com 2 diagramas, lista antes e edita o escolhido', async () => {
    const w = await open(TWO)
    const items = qa<HTMLElement>('[data-diagram]')
    expect(items).toHaveLength(2)
    expect(items[0]!.textContent).toContain('Fluxograma')
    expect(items[1]!.textContent).toContain('Gráfico de pizza')
    expect(items[1]!.textContent).toContain('Indicação')
    items[1]!.click()
    await nextTick()
    await type(q<HTMLInputElement>('input[aria-label="Valor da fatia 1"]'), '60')
    await clickText('Aplicar')
    const out = w.emitted('update:modelValue')!.at(-1)![0] as string
    expect(out).toBe(TWO.replace('"Indicação" : 45', '"Indicação" : 60'))
  })

  it('Cancelar não emite nada', async () => {
    const w = await open(ONE)
    await type(q<HTMLInputElement>('input[aria-label="Texto da caixa 1"]'), 'Outro')
    await clickText('Cancelar')
    expect(w.emitted('update:modelValue')).toBeUndefined()
  })

  it('trava a adição no limite de 12 itens', async () => {
    const nodes = Array.from({ length: 12 }, (_, i) => `  N${i}["Etapa ${i}"]`).join('\n')
    const w = await open(`Intro.\n\n\`\`\`mermaid\nflowchart TD\n${nodes}\n\`\`\`\n`)
    expect(q('[data-testid="diagram-count"]').textContent).toBe('12/12 itens')
    const add = qa<HTMLButtonElement>('button').find((b) => b.textContent!.includes('Adicionar caixa'))!
    expect(add.disabled).toBe(true)
    await clickText('Remover caixa 1')
    expect(add.disabled).toBe(false)
    expect(q('[data-testid="diagram-count"]').textContent).toBe('11/12 itens')
  })

  it('avisa rótulos longos e permite adicionar e ligar em sequência', async () => {
    const w = await open(ONE)
    await type(q<HTMLInputElement>('input[aria-label="Texto da caixa 1"]'), 'um dois três quatro cinco seis')
    expect(dlg().textContent).toContain('mais de 5 palavras')
    await clickText('Adicionar caixa')
    await clickText('Ligar em sequência')
    expect(qa('[data-testid="flow-edge"]')).toHaveLength(2)
  })

  it('sintaxe avançada mostra aviso e o editor de código', async () => {
    const w = await open('Intro.\n\n```mermaid\nflowchart TD\n  subgraph X\n  A --> B\n  end\n```\n')
    expect(q('[data-testid="diagram-notice"]').textContent).toContain('Este diagrama usa recursos avançados; edite pelo código')
    const area = q<HTMLTextAreaElement>('textarea')
    expect(area.value).toContain('subgraph X')
    await type(area, 'flowchart TD\n  A --> B')
    await clickText('Aplicar')
    expect(w.emitted('update:modelValue')!.at(-1)![0]).toBe('Intro.\n\n```mermaid\nflowchart TD\n  A --> B\n```\n')
  })

  it('alterna para o código sem reescrever o que não foi editado', async () => {
    const w = await open(ONE)
    await clickText('Código')
    expect(q<HTMLTextAreaElement>('textarea').value).toBe('flowchart LR\n  A["Lead"] --> B["Venda"]')
  })
})
