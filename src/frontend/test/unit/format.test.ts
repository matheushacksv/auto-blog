import { describe, expect, it } from 'vitest'
import { formatDate, readingTimeLabel } from '../../app/utils/format'

describe('formatDate', () => {
  it('formata em pt-BR', () => {
    expect(formatDate('2026-12-11T15:00:00Z')).toBe('11 de dez. de 2026')
  })

  it('usa o fuso de São Paulo, não o do servidor', () => {
    // 01:30 UTC do dia 12 ainda é dia 11 em São Paulo (UTC-3).
    expect(formatDate('2026-12-12T01:30:00Z')).toBe('11 de dez. de 2026')
  })

  it.each([null, undefined, '', 'não é data'])('devolve vazio para %s', (value) => {
    expect(formatDate(value)).toBe('')
  })
})

describe('readingTimeLabel', () => {
  it.each([
    [5, '5 min de leitura'],
    [1, '1 min de leitura'],
    [0, '1 min de leitura'],
    [-3, '1 min de leitura'],
    [2.6, '3 min de leitura'],
  ])('%s -> %s', (minutes, label) => {
    expect(readingTimeLabel(minutes)).toBe(label)
  })
})
