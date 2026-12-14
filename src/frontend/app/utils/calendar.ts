import type { CalendarEvent, CalendarEventKind } from '~~/shared/types/editor'
import type { IconName } from '~/utils/icons'

export const CALENDAR_TZ = 'America/Sao_Paulo'

export interface CalKindMeta {
  kind: CalendarEventKind
  label: string
  icon: IconName
}

/** Ordem da legenda e dos filtros. A cor de cada tipo está no CSS (`data-kind`). */
export const CAL_KINDS: CalKindMeta[] = [
  { kind: 'published', label: 'Publicado', icon: 'circle-check' },
  { kind: 'scheduled', label: 'Agendado', icon: 'clock' },
  { kind: 'agent_run', label: 'Execução de agente', icon: 'bot' },
  { kind: 'workflow_run', label: 'Execução de fluxo', icon: 'workflow' },
  { kind: 'waiting_approval', label: 'Aguardando aprovação', icon: 'user-check' },
]
export const CAL_KIND_BY_NAME = Object.fromEntries(CAL_KINDS.map((m) => [m.kind, m])) as Record<CalendarEventKind, CalKindMeta>

export const WEEKDAYS = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb']
const MONTHS = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro']

const dayFmt = new Intl.DateTimeFormat('en-CA', { timeZone: CALENDAR_TZ, year: 'numeric', month: '2-digit', day: '2-digit' })
const timeFmt = new Intl.DateTimeFormat('pt-BR', { timeZone: CALENDAR_TZ, hour: '2-digit', minute: '2-digit' })

/** `YYYY-MM-DD` do instante, no fuso de Brasília. */
export function dayKey(iso: string | Date): string {
  return dayFmt.format(typeof iso === 'string' ? new Date(iso) : iso)
}

export function timeLabel(iso: string): string {
  return timeFmt.format(new Date(iso))
}

const pad = (n: number) => String(n).padStart(2, '0')
export const ymd = (y: number, m: number, d: number) => `${y}-${pad(m + 1)}-${pad(d)}`

export interface MonthCursor {
  year: number
  /** 0–11. */
  month: number
}

export function cursorOf(day: string): MonthCursor {
  return { year: Number(day.slice(0, 4)), month: Number(day.slice(5, 7)) - 1 }
}
export function shiftMonth(c: MonthCursor, delta: number): MonthCursor {
  const idx = c.year * 12 + c.month + delta
  return { year: Math.floor(idx / 12), month: ((idx % 12) + 12) % 12 }
}
export function monthTitle(c: MonthCursor): string {
  const m = MONTHS[c.month]!
  return `${m.charAt(0).toUpperCase()}${m.slice(1)} de ${c.year}`
}

export interface DayCell {
  key: string
  day: number
  inMonth: boolean
}

/** Grade do mês: semanas completas de domingo a sábado, com os dias de borda dos meses vizinhos. */
export function monthGrid(c: MonthCursor): DayCell[] {
  const first = new Date(Date.UTC(c.year, c.month, 1))
  const lead = first.getUTCDay()
  const total = Math.ceil((lead + new Date(Date.UTC(c.year, c.month + 1, 0)).getUTCDate()) / 7) * 7
  const cells: DayCell[] = []
  for (let i = 0; i < total; i++) {
    const d = new Date(Date.UTC(c.year, c.month, 1 - lead + i))
    cells.push({
      key: ymd(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()),
      day: d.getUTCDate(),
      inMonth: d.getUTCMonth() === c.month,
    })
  }
  return cells
}

/** Intervalo a consultar: do primeiro ao último dia da grade (sempre ≤ 42 dias). */
export function gridRange(c: MonthCursor): { start: string; end: string } {
  const g = monthGrid(c)
  return { start: g[0]!.key, end: g[g.length - 1]!.key }
}

export function groupByDay(events: CalendarEvent[]): Map<string, CalendarEvent[]> {
  const map = new Map<string, CalendarEvent[]>()
  for (const e of [...events].sort((a, b) => a.at.localeCompare(b.at))) {
    const k = dayKey(e.at)
    const list = map.get(k)
    if (list) list.push(e)
    else map.set(k, [e])
  }
  return map
}

/** "segunda, 14 de dezembro" a partir de `YYYY-MM-DD`. */
export function dayHeading(key: string): string {
  const d = new Date(`${key}T12:00:00Z`)
  const week = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'][d.getUTCDay()]
  return `${week}, ${d.getUTCDate()} de ${MONTHS[d.getUTCMonth()]}`
}

export const MAX_CHIPS_PER_DAY = 3
