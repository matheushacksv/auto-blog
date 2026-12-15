// Disjuntor: textos do selo, do banner e do aviso discreto (puro, testável em Node).

export interface BreakerState {
  consecutive_failures?: number
  paused_at?: string | null
  paused_reason?: string
  paused_link?: string
}

export const isPaused = (s: BreakerState): boolean => !!s.paused_at

const plural = (n: number) => (n === 1 ? '1 falha' : `${n} falhas`)

/** "Pausado: 3 falhas seguidas". */
export function pausedBadge(s: BreakerState): string {
  const n = s.consecutive_failures ?? 0
  return n > 0 ? `Pausado: ${plural(n)} seguidas` : 'Pausado'
}

/** "1 falha recente" para quem ainda não pausou; vazio sem falhas ou se já pausou. */
export function recentFailures(s: BreakerState): string {
  const n = s.consecutive_failures ?? 0
  return !isPaused(s) && n > 0 ? `${plural(n)} recente${n === 1 ? '' : 's'}` : ''
}
