// Utilitários puros da fila "Para revisar" (sem auto-imports: testáveis em Node).
// Contrato: docs/revisao-manual-e-backup.md.

const ORIGIN_LABEL: Record<string, string> = {
  agent: 'Agente',
  ai: 'Agente',
  workflow: 'Fluxo',
  human: 'Humano',
}

export function originLabel(origin: string | null | undefined): string {
  if (!origin) return 'Humano'
  return ORIGIN_LABEL[origin] ?? origin
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`

/** "há 3 h 20 min" a partir de um ISO; vazio se inválido. */
export function formatWaitingSince(iso: string | null | undefined, now: number = Date.now()): string {
  if (!iso) return ''
  const t = new Date(iso).getTime()
  if (Number.isNaN(t)) return ''
  const mins = Math.max(0, Math.floor((now - t) / 60_000))
  if (mins < 1) return 'há menos de 1 min'
  if (mins < 60) return `há ${plural(mins, 'min', 'min')}`
  const hours = Math.floor(mins / 60)
  if (hours < 24) {
    const rest = mins % 60
    return rest ? `há ${hours} h ${rest} min` : `há ${hours} h`
  }
  const days = Math.floor(hours / 24)
  const rest = hours % 24
  return rest ? `há ${days} d ${rest} h` : `há ${days} d`
}

/** "faltam 47 h", "sem prazo" ou "prazo vencido". */
export function formatDeadline(until: string | null | undefined, now: number = Date.now()): string {
  if (!until) return 'sem prazo'
  const t = new Date(until).getTime()
  if (Number.isNaN(t)) return 'sem prazo'
  const diff = t - now
  if (diff <= 0) return 'prazo vencido'
  const mins = Math.max(1, Math.ceil(diff / 60_000))
  if (mins < 60) return `faltam ${plural(mins, 'min', 'min')}`
  const hours = Math.floor(mins / 60)
  if (hours < 24) {
    const rest = mins % 60
    return rest ? `faltam ${hours} h ${rest} min` : `faltam ${hours} h`
  }
  const days = Math.floor(hours / 24)
  const rest = hours % 24
  return rest ? `faltam ${days} d ${rest} h` : `faltam ${days} d`
}
