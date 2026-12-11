import { describe, expect, it } from 'vitest'
import {
  canCancelJob, canRetryJob, formatDuration, modelProblem,
} from '../../app/utils/agents'

describe('modelProblem', () => {
  const anthropic = '^claude-[a-z0-9][a-z0-9.\\-]*$' // como o backend envia (regex Python)
  const openai = '^(gpt-|o\\d)[a-z0-9.\\-]*$'
  it('valida com o pattern vindo do backend', () => {
    expect(modelProblem('anthropic', 'claude-sonnet-5-5', anthropic)).toBeNull()
    expect(modelProblem('anthropic', 'gpt-5.4', anthropic)).toMatch(/inválido/)
    expect(modelProblem('openai', 'o3', openai)).toBeNull()
    expect(modelProblem('openai', 'claude-opus-5-5', openai)).toMatch(/inválido/)
    expect(modelProblem('anthropic', '  ', anthropic)).toMatch(/Informe/)
  })
  it('sem pattern (ou inválido) não valida o formato, só o vazio', () => {
    expect(modelProblem('anthropic', 'qualquer-coisa')).toBeNull()
    expect(modelProblem('anthropic', 'qualquer-coisa', '')).toBeNull()
    expect(modelProblem('anthropic', 'x', '[')).toBeNull()
    expect(modelProblem('anthropic', '', undefined)).toMatch(/Informe/)
  })
})

describe('jobs', () => {
  it('formatDuration', () => {
    expect(formatDuration(null, null)).toBe('')
    expect(formatDuration('2026-12-11T12:00:00Z', '2026-12-11T12:00:42Z')).toBe('42 s')
    expect(formatDuration('2026-12-11T12:00:00Z', '2026-12-11T12:02:05Z')).toBe('2 min 05 s')
    expect(formatDuration('2026-12-11T12:00:00Z', null, Date.parse('2026-12-11T12:00:10Z'))).toBe('10 s')
  })
  it('cancelar só na fila; repetir só falha/cancelada (regra do backend)', () => {
    expect(canCancelJob({ status: 'pending' })).toBe(true)
    expect(canCancelJob({ status: 'running' })).toBe(false)
    expect(canRetryJob({ status: 'failed' })).toBe(true)
    expect(canRetryJob({ status: 'cancelled' })).toBe(true)
    expect(canRetryJob({ status: 'succeeded' })).toBe(false)
  })
})
