import { describe, expect, it } from 'vitest'
import { buildSourcePayload, diffSourcePayload, emptySourceForm, formatCompetitors, validateSource } from '../../app/utils/sources'

describe('utils de fontes', () => {
  it('valida nome e domínios', () => {
    expect(validateSource(emptySourceForm())).toEqual({ name: 'Informe o nome.', domains: 'Informe ao menos um domínio.' })
    expect(validateSource({ ...emptySourceForm(), name: 'X', domains: ['x.com'] })).toEqual({})
  })
  it('monta o payload e o diff', () => {
    const f = { name: ' A ', domains: ['a.com'], aliases: [], is_active: true }
    expect(buildSourcePayload(f)).toEqual({ name: 'A', domains: ['a.com'], aliases: [], is_active: true })
    expect(diffSourcePayload({ ...f, name: 'A', is_active: false }, { name: 'A', domains: ['a.com'], aliases: [], is_active: true })).toEqual({ is_active: false })
  })
  it('formata concorrentes', () => {
    expect(formatCompetitors([{ name: 'Growth Machine', count: 2 }, { name: 'MKT4EDU', count: 6 }])).toBe('Growth Machine (2×), MKT4EDU (6×)')
  })
})
