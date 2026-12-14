import { describe, expect, it } from 'vitest'
import { formatCtr, formatSearchNumber, refreshReasonLabel, searchPercentChange, signedSearchNumber } from '../../app/utils/search-console'

const metrics = { clicks_now: 58, clicks_prev: 100, position_now: 12.2, position_prev: 9 }

describe('Search Console: formatação', () => {
  it('formata o motivo de queda de cliques', () => {
    expect(refreshReasonLabel('clicks_drop', metrics)).toBe('Cliques caíram 42%')
    expect(refreshReasonLabel('clicks_drop')).toBe('Cliques em queda')
  })

  it('formata posição e artigo desatualizado', () => {
    expect(refreshReasonLabel('position_drop', metrics)).toBe('Posição média piorou 3,2 posições')
    expect(refreshReasonLabel('position_drop', { ...metrics, position_now: 10 })).toBe('Posição média piorou 1 posição')
    expect(refreshReasonLabel('manual')).toBe('Atualização pedida manualmente')
    expect(refreshReasonLabel('position_drop', { ...metrics, position_now: null })).toBe('Posição média em queda')
    expect(refreshReasonLabel('stale')).toBe('Artigo desatualizado')
  })

  it('não inventa variação quando o período anterior não tem base', () => {
    expect(searchPercentChange(120, 80)).toBe(50)
    expect(searchPercentChange(10, 0)).toBeNull()
    expect(searchPercentChange(10, -1)).toBeNull()
  })

  it('usa formato pt-BR para CTR, decimais e sinal', () => {
    expect(formatCtr(0.0532)).toBe('5,3%')
    expect(formatSearchNumber(12.34)).toBe('12,3')
    expect(signedSearchNumber(1.2)).toBe('+1,2')
    expect(signedSearchNumber(-2)).toBe('-2')
  })
})
