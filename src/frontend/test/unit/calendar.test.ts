import { describe, expect, it } from 'vitest'
import { cursorOf, dayKey, groupByDay, gridRange, monthGrid, monthTitle, shiftMonth } from '../../app/utils/calendar'
import { eventFactory } from '../editor-fixtures'

describe('monthGrid', () => {
  it('dezembro de 2026: começa no domingo 29/11 e termina no sábado 02/01', () => {
    const g = monthGrid({ year: 2026, month: 11 })
    expect(g).toHaveLength(35)
    expect(g[0]).toEqual({ key: '2026-11-29', day: 29, inMonth: false })
    expect(g[2]).toMatchObject({ key: '2026-12-01', inMonth: true })
    expect(g.at(-1)).toEqual({ key: '2027-01-02', day: 2, inMonth: false })
    expect(gridRange({ year: 2026, month: 11 })).toEqual({ start: '2026-11-29', end: '2027-01-02' })
  })
  it('sempre semanas completas e no máximo 42 dias (cabe nos 62 do backend)', () => {
    for (let m = 0; m < 12; m++) {
      const n = monthGrid({ year: 2027, month: m }).length
      expect(n % 7).toBe(0)
      expect(n).toBeLessThanOrEqual(42)
    }
  })
})

describe('mês', () => {
  it('navega virando o ano', () => {
    expect(shiftMonth({ year: 2026, month: 11 }, 1)).toEqual({ year: 2027, month: 0 })
    expect(shiftMonth({ year: 2026, month: 0 }, -1)).toEqual({ year: 2025, month: 11 })
    expect(shiftMonth({ year: 2026, month: 5 }, 0)).toEqual({ year: 2026, month: 5 })
  })
  it('cursorOf e título', () => {
    expect(cursorOf('2026-12-14')).toEqual({ year: 2026, month: 11 })
    expect(monthTitle({ year: 2026, month: 2 })).toBe('Março de 2026')
  })
})

describe('dayKey e groupByDay (America/Sao_Paulo)', () => {
  it('23h em Brasília ainda é o mesmo dia, mesmo já sendo o dia seguinte em UTC', () => {
    expect(dayKey('2026-12-11T02:30:00Z')).toBe('2026-12-10')
    expect(dayKey('2026-12-11T03:00:00Z')).toBe('2026-12-11')
  })
  it('agrupa por dia e ordena por horário', () => {
    const m = groupByDay([
      eventFactory({ id: 'b', at: '2026-12-10T18:00:00Z' }),
      eventFactory({ id: 'a', at: '2026-12-10T12:00:00Z' }),
      eventFactory({ id: 'c', at: '2026-12-11T12:00:00Z' }),
    ])
    expect(m.get('2026-12-10')!.map((e) => e.id)).toEqual(['a', 'b'])
    expect([...m.keys()]).toEqual(['2026-12-10', '2026-12-11'])
  })
})
