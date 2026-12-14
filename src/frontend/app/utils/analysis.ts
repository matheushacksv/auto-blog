import type { CheckStatus } from '~~/shared/types/editor'

export type Tone = 'neutral' | 'ok' | 'warn' | 'fail'

/** Cor da nota circular: verde de 80 para cima, âmbar de 50 a 79, vermelho abaixo. */
export function scoreTone(score: number): Exclude<Tone, 'neutral'> {
  if (score >= 80) return 'ok'
  if (score >= 50) return 'warn'
  return 'fail'
}

export const CHECK_ICON: Record<CheckStatus, 'circle-check' | 'triangle-alert' | 'circle-x'> = {
  ok: 'circle-check',
  warn: 'triangle-alert',
  fail: 'circle-x',
}
export const CHECK_STATUS_LABEL: Record<CheckStatus, string> = { ok: 'Ok', warn: 'Atenção', fail: 'Falhou' }

/**
 * Faixa do contador de caracteres: vazio é neutro; dentro de [min, max] é ok; fora, até 25%
 * de distância do limite, é atenção; mais longe que isso, falha.
 */
export function counterTone(length: number, min: number, max: number): Tone {
  if (length === 0) return 'neutral'
  if (length >= min && length <= max) return 'ok'
  const gap = length < min ? (min - length) / min : (length - max) / max
  return gap <= 0.25 ? 'warn' : 'fail'
}

/** Posição da primeira ocorrência de `phrase` (sem diferenciar maiúsculas), ou null. */
export function findPhrase(text: string, phrase: string): { start: number; end: number } | null {
  const needle = phrase.trim()
  if (!needle) return null
  const start = text.toLocaleLowerCase('pt-BR').indexOf(needle.toLocaleLowerCase('pt-BR'))
  return start < 0 ? null : { start, end: start + needle.length }
}
