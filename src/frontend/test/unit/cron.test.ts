import { describe, expect, it } from 'vitest'
import { buildCron, cronProblem, defaultCronConfig, describeCron, nextOccurrences, parseCron, shortestIntervalMs, wallToInstant, zoneOffsetMs } from '../../app/utils/cron'

// Sexta-feira, 11/12/2026 09:00 em São Paulo (UTC-3, sem horário de verão desde 2019).
const NOW = new Date('2026-12-11T12:00:00Z')
const cfg = (over: Partial<ReturnType<typeof defaultCronConfig>>) => ({ ...defaultCronConfig(), ...over })

describe('buildCron', () => {
  it('gera a expressão de cada preset', () => {
    expect(buildCron(cfg({ preset: 'off' }))).toBe('')
    expect(buildCron(cfg({ preset: 'daily', time: '09:30' }))).toBe('30 9 * * *')
    expect(buildCron(cfg({ preset: 'weekdays', time: '08:00' }))).toBe('0 8 * * 1-5')
    expect(buildCron(cfg({ preset: 'weekly', time: '09:00', days: [3, 1] }))).toBe('0 9 * * 1,3')
    expect(buildCron(cfg({ preset: 'monthly', time: '07:15', monthDay: 15 }))).toBe('15 7 15 * *')
    expect(buildCron(cfg({ preset: 'custom', raw: '  0 */2 * * *  ' }))).toBe('0 */2 * * *')
  })
  it('semanal com todos os dias vira diário', () => {
    expect(buildCron(cfg({ preset: 'weekly', days: [0, 1, 2, 3, 4, 5, 6] }))).toBe('0 9 * * *')
  })
})

describe('parseCron', () => {
  it.each(['0 9 * * *', '30 18 * * 1-5', '0 9 * * 1', '0 9 * * 1,3,5', '0 9 15 * *'])('%s faz ida e volta', (expr) => {
    expect(buildCron(parseCron(expr))).toBe(expr)
    expect(parseCron(expr).preset).not.toBe('custom')
  })
  it('detecta o preset e o horário', () => {
    expect(parseCron('')).toMatchObject({ preset: 'off' })
    expect(parseCron('5 7 * * 1-5')).toMatchObject({ preset: 'weekdays', time: '07:05' })
    expect(parseCron('0 9 * * 1,3')).toMatchObject({ preset: 'weekly', days: [1, 3] })
    expect(parseCron('0 9 10 * *')).toMatchObject({ preset: 'monthly', monthDay: 10 })
  })
  it('o que não é preset vira avançado, preservando a expressão', () => {
    for (const e of ['0 */2 * * *', '0 9,15 * * *', '0 9 31 * *', '0 9 * 6 *', '*/30 * * * *', '0 9 * * 1-3']) {
      expect(parseCron(e)).toMatchObject({ preset: 'custom', raw: e })
    }
  })
})

describe('describeCron', () => {
  it('descreve os presets em português', () => {
    expect(describeCron('')).toBe('Desligado')
    expect(describeCron('0 9 * * *')).toBe('Todos os dias às 09:00')
    expect(describeCron('0 9 * * 1-5')).toBe('De segunda a sexta às 09:00')
    expect(describeCron('0 9 * * 1')).toBe('Toda segunda às 09:00')
    expect(describeCron('0 9 * * 1,3,5')).toBe('Toda segunda, quarta e sexta às 09:00')
    expect(describeCron('0 9 * * 0')).toBe('Todo domingo às 09:00')
    expect(describeCron('0 9 15 * *')).toBe('Todo dia 15 às 09:00')
  })
  it('descreve casos comuns e cai no texto cru no resto', () => {
    expect(describeCron('0 */2 * * *')).toBe('A cada 2 horas, no minuto 0')
    expect(describeCron('30 9,15 * * *')).toBe('Todos os dias às 09:30 e às 15:30')
    expect(describeCron('0 9 * 6 1')).toBe('Expressão cron: 0 9 * 6 1')
  })
})

describe('fuso de São Paulo', () => {
  it('offset é -3h e wallToInstant converte o relógio de parede', () => {
    expect(zoneOffsetMs(NOW.getTime())).toBe(-3 * 3_600_000)
    expect(new Date(wallToInstant(Date.UTC(2026, 11, 14, 9, 0))).toISOString()).toBe('2026-12-14T12:00:00.000Z')
  })
})

describe('nextOccurrences', () => {
  it('semanal: próximas segundas às 09:00 de Brasília', () => {
    const r = nextOccurrences('0 9 * * 1', 3, NOW).map((d) => d.toISOString())
    expect(r).toEqual(['2026-12-14T12:00:00.000Z', '2026-12-21T12:00:00.000Z', '2026-12-28T12:00:00.000Z'])
  })
  it('é estritamente depois de `after` (o minuto exato não conta)', () => {
    expect(nextOccurrences('0 9 * * *', 2, NOW).map((d) => d.toISOString())).toEqual(['2026-12-12T12:00:00.000Z', '2026-12-13T12:00:00.000Z'])
  })
  it('usa o relógio de SP, não o do navegador: 22:30 SP já é o dia seguinte em UTC', () => {
    const r = nextOccurrences('0 23 * * *', 1, new Date('2026-12-11T01:30:00Z')) // 22:30 de quinta em SP
    expect(r[0]!.toISOString()).toBe('2026-12-11T02:00:00.000Z')
  })
  it('dias úteis pulam o fim de semana', () => {
    const r = nextOccurrences('0 9 * * 1-5', 2, NOW).map((d) => d.toISOString())
    expect(r).toEqual(['2026-12-14T12:00:00.000Z', '2026-12-15T12:00:00.000Z'])
  })
  it('mensal, virando o ano', () => {
    expect(nextOccurrences('0 9 5 * *', 2, NOW).map((d) => d.toISOString())).toEqual(['2027-01-05T12:00:00.000Z', '2027-02-05T12:00:00.000Z'])
  })
  it('listas, intervalos, passos e nomes', () => {
    expect(nextOccurrences('0 9,15 * * *', 3, NOW).map((d) => d.toISOString())).toEqual([
      '2026-12-11T18:00:00.000Z', '2026-12-12T12:00:00.000Z', '2026-12-12T18:00:00.000Z',
    ])
    expect(nextOccurrences('0 */6 * * *', 2, NOW).map((d) => d.toISOString())).toEqual(['2026-12-11T15:00:00.000Z', '2026-12-11T21:00:00.000Z'])
    expect(nextOccurrences('0 9 * * mon', 1, NOW)[0]!.toISOString()).toBe('2026-12-14T12:00:00.000Z')
    expect(nextOccurrences('0 9 * * 7', 1, NOW)[0]!.toISOString()).toBe('2026-12-13T12:00:00.000Z') // 7 = domingo
  })
  it('dia do mês e dia da semana juntos valem por OU, como no cron', () => {
    const r = nextOccurrences('0 9 14 * 1', 2, NOW).map((d) => d.toISOString())
    expect(r).toEqual(['2026-12-14T12:00:00.000Z', '2026-12-21T12:00:00.000Z'])
  })
  it('expressão inválida ou impossível devolve vazio', () => {
    expect(nextOccurrences('x y z', 3, NOW)).toEqual([])
    expect(nextOccurrences('0 9 31 2 *', 3, NOW)).toEqual([])
    expect(nextOccurrences('0 9 * *', 3, NOW)).toEqual([])
    expect(nextOccurrences('60 9 * * *', 3, NOW)).toEqual([])
  })
})

describe('intervalo mínimo', () => {
  it('mede o menor intervalo', () => {
    expect(shortestIntervalMs('0 */2 * * *', NOW)).toBe(2 * 3_600_000)
    expect(shortestIntervalMs('*/30 * * * *', NOW)).toBe(30 * 60_000)
  })
  it('cronProblem: vazio e ok passam; menos de 1h e inválidas não', () => {
    expect(cronProblem('')).toBeNull()
    expect(cronProblem('0 9 * * 1', NOW)).toBeNull()
    expect(cronProblem('0 * * * *', NOW)).toBeNull() // exatamente 1 hora
    expect(cronProblem('*/30 * * * *', NOW)).toMatch(/1 hora/)
    expect(cronProblem('* * * * *', NOW)).toMatch(/1 hora/)
    expect(cronProblem('0 9 * *', NOW)).toMatch(/5 campos/)
    expect(cronProblem('0 99 * * *', NOW)).toMatch(/inválida/)
  })
})
