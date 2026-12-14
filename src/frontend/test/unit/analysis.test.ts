import { describe, expect, it } from 'vitest'
import { counterTone, findPhrase, scoreTone } from '../../app/utils/analysis'

describe('scoreTone', () => {
  it('verde de 80, âmbar de 50 a 79, vermelho abaixo', () => {
    expect([100, 80, 79, 50, 49, 0].map(scoreTone)).toEqual(['ok', 'ok', 'warn', 'warn', 'fail', 'fail'])
  })
})

describe('counterTone', () => {
  it('vazio é neutro; dentro da faixa é ok', () => {
    expect(counterTone(0, 30, 60)).toBe('neutral')
    expect([30, 47, 60].map((n) => counterTone(n, 30, 60))).toEqual(['ok', 'ok', 'ok'])
  })
  it('perto da faixa é atenção; longe é falha', () => {
    expect(counterTone(25, 30, 60)).toBe('warn')
    expect(counterTone(70, 30, 60)).toBe('warn')
    expect(counterTone(10, 30, 60)).toBe('fail')
    expect(counterTone(90, 30, 60)).toBe('fail')
    expect(counterTone(98, 120, 155)).toBe('warn')
  })
})

describe('findPhrase', () => {
  it('acha a primeira ocorrência sem diferenciar maiúsculas', () => {
    expect(findPhrase('Hoje, No Mundo Atual, e no mundo atual.', 'no mundo atual')).toEqual({ start: 6, end: 20 })
  })
  it('null quando não existe ou a frase é vazia', () => {
    expect(findPhrase('texto', 'outro')).toBeNull()
    expect(findPhrase('texto', '  ')).toBeNull()
  })
})
