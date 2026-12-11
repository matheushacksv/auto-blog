import { describe, expect, it } from 'vitest'
import { mountSuspended } from '@nuxt/test-utils/runtime'
import { flushPromises } from '@vue/test-utils'
import { h, nextTick } from 'vue'
import AdminDataTable from '~/components/admin/AdminDataTable.vue'
import AdminTagsInput from '~/components/admin/AdminTagsInput.vue'
import AdminConfirmDialog from '~/components/admin/AdminConfirmDialog.vue'
import AdminToggle from '~/components/admin/AdminToggle.vue'
import AdminField from '~/components/admin/AdminField.vue'
import AdminInput from '~/components/admin/AdminInput.vue'
import AdminTextarea from '~/components/admin/AdminTextarea.vue'
import AdminSelect from '~/components/admin/AdminSelect.vue'
import AdminStatusBadge from '~/components/admin/AdminStatusBadge.vue'
import AdminPagination from '~/components/admin/AdminPagination.vue'
import AdminToasts from '~/components/admin/AdminToasts.vue'
import AdminStat from '~/components/admin/AdminStat.vue'
import AdminEmptyState from '~/components/admin/AdminEmptyState.vue'
import AdminPageHeader from '~/components/admin/AdminPageHeader.vue'

const columns = [
  { key: 'title', label: 'Título', sortable: true },
  { key: 'status', label: 'Status' },
]

describe('AdminDataTable', () => {
  it('mostra linhas, slot de célula e slot de ações', async () => {
    const w = await mountSuspended(AdminDataTable, {
      props: { columns, rows: [{ id: 1, title: 'A', status: 'draft' }, { id: 2, title: 'B', status: 'published' }] },
      slots: {
        'cell-status': ({ row }: { row: Record<string, any> }) => h('i', { class: 'st' }, `s:${row.status}`),
        actions: ({ row }: { row: Record<string, any> }) => h('button', { class: 'act' }, `x${row.id}`),
      },
    })
    expect(w.findAll('tbody tr')).toHaveLength(2)
    expect(w.findAll('.st').map((e) => e.text())).toEqual(['s:draft', 's:published'])
    expect(w.findAll('.act')).toHaveLength(2)
    expect(w.findAll('th')).toHaveLength(3)
  })

  it('estado vazio usa o slot empty (ou o padrão)', async () => {
    const w = await mountSuspended(AdminDataTable, { props: { columns, rows: [] }, slots: { empty: () => 'Sem artigos' } })
    expect(w.find('tbody').text()).toBe('Sem artigos')
    const d = await mountSuspended(AdminDataTable, { props: { columns, rows: [] } })
    expect(d.text()).toContain('Nada por aqui ainda')
  })

  it('loading mostra esqueleto, marca aria-busy e esconde o vazio', async () => {
    const w = await mountSuspended(AdminDataTable, { props: { columns, rows: [], loading: true } })
    expect(w.find('table').attributes('aria-busy')).toBe('true')
    expect(w.findAll('tr.skeleton')).toHaveLength(5)
    expect(w.text()).not.toContain('Nada por aqui')
  })

  it('clickable: clique e Enter emitem row-click; ações não', async () => {
    const rows = [{ id: 7, title: 'A', status: 'draft' }]
    const w = await mountSuspended(AdminDataTable, {
      props: { columns, rows, clickable: true },
      slots: { actions: () => h('button', { class: 'act' }, 'x') },
    })
    const tr = w.find('tbody tr')
    expect(tr.attributes('tabindex')).toBe('0')
    await tr.trigger('click')
    await tr.trigger('keydown', { key: 'Enter' })
    expect(w.emitted('row-click')).toHaveLength(2)
    expect(w.emitted('row-click')![0]).toEqual([rows[0]])
    await w.find('.act').trigger('click')
    expect(w.emitted('row-click')).toHaveLength(2)
  })

  it('cabeçalho sortable cicla asc, desc e sem ordem, com aria-sort', async () => {
    const w = await mountSuspended(AdminDataTable, { props: { columns, rows: [{ id: 1, title: 'A', status: 'x' }] } })
    expect(w.find('th').attributes('aria-sort')).toBe('none')
    await w.find('th button').trigger('click')
    expect(w.emitted('update:sort')![0]).toEqual([{ key: 'title', dir: 'asc' }])
    await w.setProps({ sort: { key: 'title', dir: 'asc' } })
    expect(w.find('th').attributes('aria-sort')).toBe('ascending')
    await w.find('th button').trigger('click')
    expect(w.emitted('update:sort')![1]).toEqual([{ key: 'title', dir: 'desc' }])
    await w.setProps({ sort: { key: 'title', dir: 'desc' } })
    await w.find('th button').trigger('click')
    expect(w.emitted('update:sort')![2]).toEqual([null])
  })
})

describe('AdminTagsInput', () => {
  const setup = async (modelValue: string[] = [], extra = {}) => {
    const w = await mountSuspended(AdminTagsInput, { props: { modelValue, ...extra } })
    return { w, input: w.find('input'), last: () => w.emitted('update:modelValue')?.at(-1)?.[0] }
  }

  it('Enter e vírgula adicionam, com trim', async () => {
    const { w, input, last } = await setup(['a'])
    await input.setValue('  nova ')
    await input.trigger('keydown', { key: 'Enter' })
    expect(last()).toEqual(['a', 'nova'])
    await input.setValue('outra')
    await input.trigger('keydown', { key: ',' })
    expect(last()).toEqual(['a', 'outra'])
    expect(w.find('input').element.value).toBe('')
  })

  it('ignora vazias e duplicadas (sem diferenciar caixa)', async () => {
    const { input, w } = await setup(['Vendas'])
    await input.setValue('vendas')
    await input.trigger('keydown', { key: 'Enter' })
    await input.setValue('   ')
    await input.trigger('keydown', { key: 'Enter' })
    expect(w.emitted('update:modelValue')).toBeUndefined()
  })

  it('colar "a, b, c" adiciona as três; max respeitado', async () => {
    const { input, last } = await setup([], { max: 2 })
    await input.setValue('a, b, c')
    expect(last()).toEqual(['a', 'b'])
  })

  it('Backspace com campo vazio remove a última; o X remove a escolhida', async () => {
    const { w, input, last } = await setup(['a', 'b', 'c'])
    await input.trigger('keydown', { key: 'Backspace' })
    expect(last()).toEqual(['a', 'b'])
    await w.findAll('button.x')[0]!.trigger('click')
    expect(last()).toEqual(['b', 'c'])
    expect(w.find('button.x').attributes('aria-label')).toBe('Remover a')
  })

  it('Backspace com texto digitado não remove tag', async () => {
    const { input, w } = await setup(['a'])
    await input.setValue('x')
    await input.trigger('keydown', { key: 'Backspace' })
    expect(w.emitted('update:modelValue')).toBeUndefined()
  })
})

describe('AdminConfirmDialog', () => {
  it('wide alarga o diálogo (formulários); o padrão é estreito', async () => {
    const narrow = await mountSuspended(AdminConfirmDialog, { props: { open: false, title: 'X' } })
    expect(narrow.find('dialog').classes()).not.toContain('wide')
    const wide = await mountSuspended(AdminConfirmDialog, { props: { open: false, title: 'X', wide: true } })
    expect(wide.find('dialog').classes()).toContain('wide')
  })

  it('abre como modal, confirma e cancela', async () => {
    const w = await mountSuspended(AdminConfirmDialog, {
      props: { open: false, title: 'Excluir?', message: 'Sem volta', confirmLabel: 'Excluir', destructive: true },
      attachTo: document.body,
    })
    const dlg = w.find('dialog').element as HTMLDialogElement
    expect(dlg.open).toBe(false)
    await w.setProps({ open: true })
    await flushPromises()
    expect(dlg.open).toBe(true)
    expect(w.text()).toContain('Excluir?')
    expect(w.text()).toContain('Sem volta')
    // Destrutivo: foco inicial no Cancelar.
    expect(document.activeElement?.textContent).toBe('Cancelar')
    expect(w.find('.btn-danger').text()).toBe('Excluir')

    await w.find('.btn-danger').trigger('click')
    expect(w.emitted('confirm')).toHaveLength(1)

    await w.find('.btn-ghost').trigger('click')
    expect(w.emitted('cancel')).toHaveLength(1)
    expect(w.emitted('update:open')![0]).toEqual([false])
    w.unmount()
  })

  it('Esc (evento cancel nativo) cancela; loading trava os botões', async () => {
    const w = await mountSuspended(AdminConfirmDialog, { props: { open: true, title: 'T' }, attachTo: document.body })
    await w.find('dialog').trigger('cancel')
    expect(w.emitted('cancel')).toHaveLength(1)
    await w.setProps({ loading: true })
    expect(w.findAll('button').every((b) => b.attributes('disabled') !== undefined)).toBe(true)
    w.unmount()
  })
})

describe('AdminToggle', () => {
  it('alterna com role switch e aria-checked', async () => {
    const w = await mountSuspended(AdminToggle, { props: { modelValue: false, label: 'Ativo' } })
    const b = w.find('button')
    expect(b.attributes('role')).toBe('switch')
    expect(b.attributes('aria-checked')).toBe('false')
    expect(w.find('label').attributes('for')).toBe(b.attributes('id'))
    await b.trigger('click')
    expect(w.emitted('update:modelValue')![0]).toEqual([true])
    await w.setProps({ modelValue: true })
    expect(b.attributes('aria-checked')).toBe('true')
  })
  it('desabilitado não alterna', async () => {
    const w = await mountSuspended(AdminToggle, { props: { modelValue: false, disabled: true } })
    await w.find('button').trigger('click')
    expect(w.emitted('update:modelValue')).toBeUndefined()
  })
})

describe('AdminField (ligação ARIA)', () => {
  it('liga label, hint e erro ao controle', async () => {
    const w = await mountSuspended({
      components: { AdminField, AdminInput },
      template: `<AdminField label="Título" hint="Até 120" error="Campo obrigatório." required><AdminInput model-value="" /></AdminField>`,
    })
    const input = w.find('input')
    const label = w.find('label')
    expect(label.attributes('for')).toBe(input.attributes('id'))
    expect(label.text()).toContain('Título')
    expect(w.find('.req').exists()).toBe(true)
    expect(input.attributes('aria-invalid')).toBe('true')
    expect(input.attributes('aria-required')).toBe('true')
    const ids = input.attributes('aria-describedby')!.split(' ')
    expect(ids).toHaveLength(2)
    expect(w.find(`#${ids[0]}`).text()).toBe('Até 120')
    expect(w.find(`#${ids[1]}`).text()).toBe('Campo obrigatório.')
    expect(w.find(`#${ids[1]}`).attributes('role')).toBe('alert')
  })

  it('sem erro nem hint não há aria-invalid/describedby', async () => {
    const w = await mountSuspended({ components: { AdminField, AdminInput }, template: `<AdminField label="X"><AdminInput model-value="" /></AdminField>` })
    expect(w.find('input').attributes('aria-invalid')).toBeUndefined()
    expect(w.find('input').attributes('aria-describedby')).toBeUndefined()
  })

  it('funciona com textarea, select e tags', async () => {
    const w = await mountSuspended({
      components: { AdminField, AdminTextarea, AdminSelect, AdminTagsInput },
      template: `
        <AdminField label="A" error="e1"><AdminTextarea model-value="" /></AdminField>
        <AdminField label="B" error="e2"><AdminSelect :options="[{value:1,label:'um'}]" /></AdminField>
        <AdminField label="C" error="e3"><AdminTagsInput :model-value="[]" /></AdminField>`,
    })
    for (const sel of ['textarea', 'select', 'input']) {
      const el = w.find(sel)
      expect(el.attributes('aria-invalid')).toBe('true')
      expect(el.attributes('aria-describedby')).toBeTruthy()
    }
  })
})

describe('AdminInput / AdminSelect / AdminTextarea', () => {
  it('input number emite número ou null', async () => {
    const w = await mountSuspended(AdminInput, { props: { type: 'number', modelValue: null } })
    await w.find('input').setValue('42')
    await w.find('input').setValue('')
    expect(w.emitted('update:modelValue')).toEqual([[42], [null]])
  })

  it('select preserva o tipo do valor e placeholder emite null', async () => {
    const w = await mountSuspended(AdminSelect, {
      props: { modelValue: null, placeholder: 'Escolha', options: [{ value: 1, label: 'Um' }, { value: 'b', label: 'Bê' }] },
    })
    await w.find('select').setValue('1')
    await w.find('select').setValue('b')
    await w.find('select').setValue('')
    expect(w.emitted('update:modelValue')).toEqual([[1], ['b'], [null]])
  })

  it('textarea emite o texto', async () => {
    const w = await mountSuspended(AdminTextarea, { props: { modelValue: '' } })
    await w.find('textarea').setValue('olá')
    expect(w.emitted('update:modelValue')![0]).toEqual(['olá'])
  })
})

describe('AdminStatusBadge', () => {
  it.each([
    ['draft', 'Rascunho'], ['review', 'Em revisão'], ['published', 'Publicado'], ['archived', 'Arquivado'], ['scheduled', 'Agendado'],
    ['pending', 'Na fila'], ['running', 'Em execução'], ['succeeded', 'Concluído'], ['failed', 'Falhou'], ['cancelled', 'Cancelado'],
  ])('%s -> %s', async (status, label) => {
    const w = await mountSuspended(AdminStatusBadge, { props: { status } })
    expect(w.text()).toBe(label)
  })
  it('status desconhecido aparece cru', async () => {
    expect((await mountSuspended(AdminStatusBadge, { props: { status: 'zzz' } })).text()).toBe('zzz')
  })
})

describe('AdminPagination', () => {
  it('não renderiza com uma página só', async () => {
    const w = await mountSuspended(AdminPagination, { props: { page: 1, totalPages: 1 } })
    expect(w.find('nav').exists()).toBe(false)
  })
  it('navega, marca a atual e desabilita os extremos', async () => {
    const w = await mountSuspended(AdminPagination, { props: { page: 1, totalPages: 10, total: 95 } })
    expect(w.find('[aria-current="page"]').text()).toBe('1')
    expect(w.find('[aria-label="Página anterior"]').attributes('disabled')).toBeDefined()
    expect(w.text()).toContain('95 itens')
    expect(w.text()).toContain('…')
    await w.find('[aria-label="Próxima página"]').trigger('click')
    await w.find('[aria-label="Página 10"]').trigger('click')
    expect(w.emitted('update:page')).toEqual([[2], [10]])
    await w.find('[aria-current="page"]').trigger('click')
    expect(w.emitted('update:page')).toHaveLength(2)
  })
})

describe('toasts', () => {
  it('useToast empilha, anuncia em região polite e fecha', async () => {
    const toast = useToast()
    toast.toasts.value = []
    const w = await mountSuspended(AdminToasts)
    expect(w.find('[aria-live="polite"]').exists()).toBe(true)
    toast.success('Salvo')
    toast.error('Falhou')
    await nextTick()
    expect(w.findAll('.toast').map((t) => t.text())).toEqual(['Salvo', 'Falhou'])
    expect(w.find('.k-error').exists()).toBe(true)
    await w.find('.close').trigger('click')
    expect(w.findAll('.toast')).toHaveLength(1)
    toast.toasts.value = []
  })
  it('some sozinho após o timeout', async () => {
    const toast = useToast()
    toast.toasts.value = []
    toast.push({ message: 'efêmero', timeout: 10 })
    expect(toast.toasts.value).toHaveLength(1)
    await new Promise((r) => setTimeout(r, 40))
    expect(toast.toasts.value).toHaveLength(0)
  })
})

describe('AdminStat / AdminEmptyState / AdminPageHeader', () => {
  it('AdminStat mostra número e rótulo; vazio vira traço; com to vira link', async () => {
    const w = await mountSuspended(AdminStat, { props: { label: 'Publicados', value: 12, to: '/admin/artigos' } })
    expect(w.text()).toContain('12')
    expect(w.text()).toContain('Publicados')
    expect(w.find('a').attributes('href')).toBe('/admin/artigos')
    expect((await mountSuspended(AdminStat, { props: { label: 'x', value: null } })).text()).toContain('–')
  })
  it('AdminEmptyState renderiza título, descrição e ação', async () => {
    const w = await mountSuspended(AdminEmptyState, { props: { title: 'Nada', description: 'Crie o primeiro' }, slots: { default: () => h('button', 'Novo') } })
    expect(w.text()).toContain('Nada')
    expect(w.text()).toContain('Crie o primeiro')
    expect(w.find('button').text()).toBe('Novo')
  })
  it('AdminPageHeader tem h1 e slot de ações', async () => {
    const w = await mountSuspended(AdminPageHeader, { props: { title: 'Artigos', subtitle: 'Gerencie' }, slots: { actions: () => h('button', 'Novo') } })
    expect(w.find('h1').text()).toBe('Artigos')
    expect(w.text()).toContain('Gerencie')
    expect(w.find('.actions button').exists()).toBe(true)
  })
})

