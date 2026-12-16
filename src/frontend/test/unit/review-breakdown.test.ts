import { describe, expect, it } from 'vitest'
import { reviewIssues, reviewScoreBreakdown } from '../../app/utils/review-queue'

describe('decomposição da nota da revisão', () => {
  it('mostra a nota da IA e cada desconto', () => {
    expect(reviewScoreBreakdown({ score: 48, issues: [], llm_score: 78, penalties: { fact_check: 25, competitors: 5 } }))
      .toBe('IA 78 − 25 por afirmações sem fonte − 5 por concorrentes')
  })

  it('fica vazia sem desconto ou sem nota da IA', () => {
    expect(reviewScoreBreakdown({ score: 80, issues: [], llm_score: 80, penalties: {} })).toBe('')
    expect(reviewScoreBreakdown({ score: 53, issues: [] })).toBe('')
  })

  it('tira a linha agregada de afirmações quando há lista própria', () => {
    const review = { score: 53, issues: ['Faltou FAQ', 'Afirmações sem fonte: a; b'], unsupported_claims: ['a', 'b'] }
    expect(reviewIssues(review)).toEqual(['Faltou FAQ'])
    expect(reviewIssues({ score: 53, issues: ['Afirmações sem fonte: a'] })).toEqual(['Afirmações sem fonte: a'])
  })
})
