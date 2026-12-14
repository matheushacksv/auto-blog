import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { mountSuspended, registerEndpoint } from '@nuxt/test-utils/runtime'
import { flushPromises } from '@vue/test-utils'
import { getQuery } from 'h3'
import CalendarPage from '~/pages/admin/calendario.vue'
import type { CalendarEvent } from '~~/shared/types/editor'
import { eventFactory } from '../editor-fixtures'

let queries: Record<string, unknown>[] = []
let events: CalendarEvent[] = []
let failWith: ReturnType<typeof createError> | null = null

registerEndpoint('/admin-api/calendar', (event) => {
  queries.push(getQuery(event))
  if (failWith) throw failWith
  return { events }
})

const NOW = new Date('2026-12-14T15:00:00Z')
const mounted: { unmount: () => void }[] = []
async function mnt(width = 1300) {
  Object.defineProperty(window, 'innerWidth', { value: width, configurable: true })
  const w = await mountSuspended(CalendarPage, { route: '/admin/calendario', attachTo: document.body } as never)
  mounted.push(w)
  await flushPromises()
  return w
}
const click = (w: Awaited<ReturnType<typeof mnt>>, sel: string) => w.find(sel).trigger('click')

beforeAll(() => {
  useRouter().addRoute({ path: '/admin/:rest(.*)*', component: { render: () => null } })
})
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: NOW })
  clearNuxtData()
  useState('adminUser').value = { id: 1, email: 'a@b.c', name: 'Ana', is_staff: true }
  queries = []
  failWith = null
  events = [
    eventFactory({ id: 'published:1', kind: 'published', at: '2026-12-10T15:00:00Z', title: 'Funil de vendas' }),
    eventFactory({ id: 'scheduled:2', kind: 'scheduled', at: '2026-12-20T13:00:00Z', title: 'Artigo agendado', link: '/admin/artigos/agendado' }),
    eventFactory({ id: 'agent_run:3:2026-12-15T12:00:00Z', kind: 'agent_run', at: '2026-12-15T12:00:00Z', title: 'Agente SEO', projected: true, link: '/admin/agentes/3' }),
    eventFactory({ id: 'workflow_run:4', kind: 'workflow_run', at: '2026-12-16T12:00:00Z', title: 'Fluxo semanal', subtitle: 'Fluxo semanal · Atualização', status: 'succeeded', link: '/admin/fluxos/execucoes/4' }),
    eventFactory({ id: 'waiting_approval:5', kind: 'waiting_approval', at: '2026-12-14T15:00:00Z', title: 'Aguardando', link: '/admin/revisao?run=5' }),
  ]
})
afterEach(() => {
  mounted.splice(0).forEach((w) => w.unmount())
  vi.useRealTimers()
})

describe('calendário: mês', () => {
  it('pede o intervalo visível, com os dias de borda', async () => {
    await mnt()
    expect(queries).toEqual([{ start: '2026-11-29', end: '2027-01-02' }])
  })

  it('grade de 7 colunas dom–sáb com os dias do mês e o título em pt-BR', async () => {
    const w = await mnt()
    expect(w.find('[data-testid="month-title"]').text()).toBe('Dezembro de 2026')
    expect(w.findAll('[role="columnheader"]').map((h) => h.text())).toEqual(['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'])
    const cells = w.findAll('[role="gridcell"]')
    expect(cells).toHaveLength(35)
    expect(cells[0]!.attributes('data-day')).toBe('2026-11-29')
    expect(cells[0]!.classes()).toContain('out')
    expect(w.find('[data-day="2026-12-14"]').classes()).toContain('today')
  })

  it('põe cada evento no dia certo, com ícone e cor por tipo, e o clique leva ao link', async () => {
    const w = await mnt()
    const chip = w.find('[data-day="2026-12-10"] a.chip')
    expect(chip.attributes('data-kind')).toBe('published')
    expect(chip.attributes('href')).toBe('/admin/artigos/funil-de-vendas')
    expect(chip.find('svg').exists()).toBe(true)
    expect(chip.text()).toContain('Funil de vendas')
    expect(w.find('[data-day="2026-12-20"] a.chip').attributes('data-kind')).toBe('scheduled')
    expect(w.find('[data-day="2026-12-16"] a.chip').attributes('data-kind')).toBe('workflow_run')
    expect(w.find('[data-day="2026-12-14"] a.chip').attributes('href')).toBe('/admin/revisao?run=5')
  })

  it('evento projetado fica tracejado e diz "previsto"; o real não', async () => {
    const w = await mnt()
    const projected = w.find('[data-day="2026-12-15"] a.chip')
    expect(projected.classes()).toContain('projected')
    expect(projected.attributes('data-projected')).toBe('true')
    expect(projected.text()).toContain('previsto')
    const real = w.find('[data-day="2026-12-10"] a.chip')
    expect(real.classes()).not.toContain('projected')
    expect(real.text()).not.toContain('previsto')
  })

  it('no máximo 3 chips por dia; "+N" abre a lista completa do dia', async () => {
    events = Array.from({ length: 5 }, (_, i) =>
      eventFactory({ id: `agent_run:${i}`, kind: 'agent_run', at: `2026-12-18T1${i}:00:00Z`, title: `Rodada ${i}`, projected: true }))
    const w = await mnt()
    const day = w.find('[data-day="2026-12-18"]')
    expect(day.findAll('a.chip')).toHaveLength(3)
    const more = day.find('button.more')
    expect(more.text()).toBe('+2')
    await more.trigger('click')
    const drawer = w.find('[data-testid="day-drawer"]')
    expect(drawer.findAll('a.chip')).toHaveLength(5)
    expect(drawer.text()).toContain('Rodada 4')
    await drawer.find('button[aria-label="Fechar"]').trigger('click')
    expect(w.find('[data-testid="day-drawer"]').exists()).toBe(false)
  })

  it('um dia com exatamente 3 eventos não mostra "+N"', async () => {
    events = [0, 1, 2].map((i) => eventFactory({ id: `p:${i}`, at: `2026-12-18T1${i}:00:00Z`, title: `P${i}` }))
    const w = await mnt()
    expect(w.find('[data-day="2026-12-18"] button.more').exists()).toBe(false)
  })

  it('o horário usa America/Sao_Paulo (02:30Z de 11/12 ainda é 10/12 às 23:30)', async () => {
    events = [eventFactory({ id: 'p:1', at: '2026-12-11T02:30:00Z' })]
    const w = await mnt()
    expect(w.find('[data-day="2026-12-10"] a.chip .time').text()).toBe('23:30')
    expect(w.find('[data-day="2026-12-11"] a.chip').exists()).toBe(false)
  })
})

describe('calendário: navegação, filtros e legenda', () => {
  it('‹ e › trocam o mês e pedem o novo intervalo; "Hoje" volta', async () => {
    const w = await mnt()
    await click(w, 'button[aria-label="Próximo mês"]')
    await vi.waitFor(() => expect(queries).toHaveLength(2))
    expect(w.find('[data-testid="month-title"]').text()).toBe('Janeiro de 2027')
    expect(queries[1]).toEqual({ start: '2026-12-27', end: '2027-02-06' })
    await click(w, 'button[aria-label="Mês anterior"]')
    await click(w, 'button[aria-label="Mês anterior"]')
    await vi.waitFor(() => expect(w.find('[data-testid="month-title"]').text()).toBe('Novembro de 2026'))
    await w.findAll('button').find((b) => b.text() === 'Hoje')!.trigger('click')
    await vi.waitFor(() => expect(w.find('[data-testid="month-title"]').text()).toBe('Dezembro de 2026'))
  })

  it('filtros por tipo escondem e mostram os eventos', async () => {
    const w = await mnt()
    expect(w.findAll('.filter')).toHaveLength(5)
    expect(w.findAll('a.chip').length).toBe(5)
    const f = w.find('.filter[data-kind="agent_run"]')
    expect(f.attributes('aria-pressed')).toBe('true')
    await f.trigger('click')
    expect(f.attributes('aria-pressed')).toBe('false')
    expect(w.find('a.chip[data-kind="agent_run"]').exists()).toBe(false)
    expect(w.findAll('a.chip')).toHaveLength(4)
    await f.trigger('click')
    expect(w.find('a.chip[data-kind="agent_run"]').exists()).toBe(true)
  })

  it('legenda com os 5 tipos e a explicação do tracejado', async () => {
    const w = await mnt()
    const legend = w.find('.legend').text()
    for (const t of ['Publicado', 'Agendado', 'Execução de agente', 'Execução de fluxo', 'Aguardando aprovação', 'previsto']) expect(legend).toContain(t)
  })

  it('erro de carga mostra aviso com "Tentar de novo"', async () => {
    failWith = createError({ statusCode: 422, data: { detail: [{ type: 'invalid_range', loc: ['query'], msg: 'x' }] } })
    const w = await mnt()
    expect(w.find('[role="alert"]').text()).toContain('Não foi possível carregar o calendário')
    failWith = null
    await w.find('[role="alert"] button').trigger('click')
    await flushPromises()
    expect(w.find('[role="alert"]').exists()).toBe(false)
  })
})

describe('calendário: mobile (< 768 px)', () => {
  it('lista agrupada por dia, sem grade', async () => {
    const w = await mnt(500)
    expect(w.find('[role="grid"]').exists()).toBe(false)
    const days = w.findAll('.day')
    expect(days.map((d) => d.attributes('data-day'))).toEqual(['2026-12-10', '2026-12-14', '2026-12-15', '2026-12-16', '2026-12-20'])
    expect(days[1]!.classes()).toContain('today')
    expect(days[1]!.find('h3').text()).toContain('segunda, 14 de dezembro')
    expect(days[3]!.text()).toContain('Fluxo semanal · Atualização')
    expect(days[2]!.find('a.chip').classes()).toContain('projected')
  })

  it('sem eventos mostra o estado vazio', async () => {
    events = []
    const w = await mnt(500)
    expect(w.text()).toContain('Nenhum evento neste período.')
  })
})
