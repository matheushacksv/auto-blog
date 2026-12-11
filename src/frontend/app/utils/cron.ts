// Cron de 5 campos (min hora dia mês dia-da-semana) interpretado em America/Sao_Paulo,
// igual ao backend (croniter + TIME_ZONE). Puro: sem auto-imports, testável em Node.

export const CRON_TZ = 'America/Sao_Paulo'
const MIN_INTERVAL_MS = 60 * 60 * 1000

export type CronPreset = 'off' | 'daily' | 'weekdays' | 'weekly' | 'monthly' | 'custom'

export interface CronConfig {
  preset: CronPreset
  /** "HH:MM" */
  time: string
  /** 0 = domingo ... 6 = sábado (só no preset semanal). */
  days: number[]
  /** 1..28 (só no mensal; 28 para existir em todos os meses). */
  monthDay: number
  /** Expressão crua (só no modo avançado). */
  raw: string
}

export const WEEKDAY_NAMES = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado']
export const WEEKDAY_SHORT = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb']

const pad = (n: number) => String(n).padStart(2, '0')

export function defaultCronConfig(): CronConfig {
  return { preset: 'off', time: '09:00', days: [1], monthDay: 1, raw: '' }
}

/** Preset + horário -> expressão. Preset desligado devolve "" (agente sem recorrência). */
export function buildCron(cfg: CronConfig): string {
  if (cfg.preset === 'off') return ''
  if (cfg.preset === 'custom') return cfg.raw.trim()
  const [h, m] = cfg.time.split(':').map((n) => Number(n))
  const hh = Number.isFinite(h) ? h : 9
  const mm = Number.isFinite(m) ? m : 0
  const head = `${mm} ${hh}`
  switch (cfg.preset) {
    case 'daily': return `${head} * * *`
    case 'weekdays': return `${head} * * 1-5`
    case 'weekly': {
      const days = [...new Set(cfg.days)].filter((d) => d >= 0 && d <= 6).sort((a, b) => a - b)
      if (!days.length || days.length === 7) return `${head} * * *`
      return `${head} * * ${days.join(',')}`
    }
    case 'monthly': return `${head} ${cfg.monthDay} * *`
  }
}

/** Expressão -> preset quando ela tem exatamente a forma que o construtor gera; senão "custom". */
export function parseCron(expr: string | null | undefined): CronConfig {
  const base = defaultCronConfig()
  const e = (expr ?? '').trim().replace(/\s+/g, ' ')
  if (!e) return base
  const custom: CronConfig = { ...base, preset: 'custom', raw: e }
  const m = /^(\d{1,2}) (\d{1,2}) (\S+) (\S+) (\S+)$/.exec(e)
  if (!m) return custom
  const minute = Number(m[1]), hour = Number(m[2])
  if (minute > 59 || hour > 23 || m[4] !== '*') return custom
  const time = `${pad(hour)}:${pad(minute)}`
  const [dom, dow] = [m[3]!, m[5]!]
  if (dom === '*' && dow === '*') return { ...base, preset: 'daily', time }
  if (dom === '*' && dow === '1-5') return { ...base, preset: 'weekdays', time }
  if (dom === '*' && /^[0-6](,[0-6])*$/.test(dow)) {
    const days = [...new Set(dow.split(',').map(Number))].sort((a, b) => a - b)
    if (days.join(',') === dow) return { ...base, preset: 'weekly', time, days }
  }
  if (dow === '*' && /^\d{1,2}$/.test(dom) && Number(dom) >= 1 && Number(dom) <= 28) {
    return { ...base, preset: 'monthly', time, monthDay: Number(dom) }
  }
  return custom
}

// ---------- Parser do subconjunto padrão (listas, intervalos, passos, nomes) ----------

interface Field { values: Set<number>; star: boolean }
interface Parsed { minute: Field; hour: Field; dom: Field; month: Field; dow: Field }

const MONTH_NAMES = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']
const DOW_NAMES = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat']

function parseField(src: string, min: number, max: number, names?: string[], nameBase = 0): Field | null {
  const num = (s: string): number | null => {
    const i = names?.indexOf(s.toLowerCase()) ?? -1
    if (i >= 0) return i + nameBase
    return /^\d+$/.test(s) ? Number(s) : null
  }
  const values = new Set<number>()
  let star = false
  for (const part of src.split(',')) {
    const [range, stepRaw, extra] = part.split('/')
    if (extra !== undefined || range === undefined || range === '') return null
    let step = 1
    if (stepRaw !== undefined) {
      if (!/^\d+$/.test(stepRaw) || Number(stepRaw) < 1) return null
      step = Number(stepRaw)
    }
    let lo: number | null, hi: number | null
    if (range === '*') {
      lo = min
      hi = max
      if (stepRaw === undefined) star = true
    } else if (range.includes('-')) {
      const [a, b, c] = range.split('-')
      if (c !== undefined) return null
      lo = num(a!)
      hi = num(b!)
    } else {
      lo = num(range)
      // "5/10" = a partir de 5 até o fim, como no croniter
      hi = stepRaw !== undefined ? max : lo
    }
    if (lo === null || hi === null || lo < min || hi > max + (max === 6 ? 1 : 0) || lo > hi) return null
    for (let v = lo; v <= hi; v += step) values.add(max === 6 && v === 7 ? 0 : v) // domingo = 0 ou 7
  }
  return values.size ? { values, star } : null
}

function parseExpr(expr: string): Parsed | null {
  const p = expr.trim().split(/\s+/)
  if (p.length !== 5) return null
  const minute = parseField(p[0]!, 0, 59)
  const hour = parseField(p[1]!, 0, 23)
  const dom = parseField(p[2]!, 1, 31)
  const month = parseField(p[3]!, 1, 12, MONTH_NAMES, 1)
  const dow = parseField(p[4]!, 0, 6, DOW_NAMES, 0)
  return minute && hour && dom && month && dow ? { minute, hour, dom, month, dow } : null
}

// ---------- Fuso: sem depender do fuso do navegador ----------

const partsFmt = new Intl.DateTimeFormat('en-US', {
  timeZone: CRON_TZ, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric',
})

/** Relógio de parede em São Paulo de um instante, como ms "UTC fictício". */
function wallMs(instant: number): number {
  const p = Object.fromEntries(partsFmt.formatToParts(new Date(instant)).map((x) => [x.type, Number(x.value)]))
  return Date.UTC(p.year!, p.month! - 1, p.day!, p.hour!, p.minute!, p.second!)
}

/** Deslocamento (ms) de São Paulo em relação ao UTC naquele instante (negativo: UTC-3). */
export function zoneOffsetMs(instant: number): number {
  return wallMs(Math.floor(instant / 1000) * 1000) - Math.floor(instant / 1000) * 1000
}

/** Relógio de parede (fictício-UTC) -> instante real; refaz o cálculo caso o offset mude no meio. */
export function wallToInstant(wall: number): number {
  let guess = wall - zoneOffsetMs(wall)
  guess = wall - zoneOffsetMs(guess)
  return guess
}

const DAY = 86_400_000

/** Próximas `count` execuções (instantes UTC) estritamente depois de `after`. Vazio se a expressão não for suportada. */
export function nextOccurrences(expr: string, count: number, after: Date = new Date()): Date[] {
  const f = parseExpr(expr)
  if (!f) return []
  const out: Date[] = []
  const startWall = wallMs(after.getTime())
  const startDay = Math.floor(startWall / DAY) * DAY
  const hours = [...f.hour.values].sort((a, b) => a - b)
  const minutes = [...f.minute.values].sort((a, b) => a - b)
  // 5 anos cobrem cron como "29 de fevereiro"; o corte evita laço infinito em expressões impossíveis (31 de fevereiro).
  for (let d = 0; d < 366 * 5 && out.length < count; d++) {
    const day = new Date(startDay + d * DAY)
    if (!f.month.values.has(day.getUTCMonth() + 1)) continue
    const domOk = f.dom.values.has(day.getUTCDate())
    const dowOk = f.dow.values.has(day.getUTCDay())
    // Regra do cron: com dia do mês E dia da semana restritos, vale qualquer um dos dois.
    const dayOk = !f.dom.star && !f.dow.star ? domOk || dowOk : domOk && dowOk
    if (!dayOk) continue
    for (const h of hours) {
      for (const m of minutes) {
        const wall = startDay + d * DAY + (h * 60 + m) * 60_000
        if (wall <= startWall) continue
        out.push(new Date(wallToInstant(wall)))
        if (out.length >= count) return out
      }
    }
  }
  return out
}

/** Menor intervalo (ms) entre as próximas 48 execuções, como o backend; null se não der para calcular. */
export function shortestIntervalMs(expr: string, after: Date = new Date()): number | null {
  const runs = nextOccurrences(expr, 48, after)
  if (runs.length < 2) return null
  let min = Infinity
  for (let i = 1; i < runs.length; i++) min = Math.min(min, runs[i]!.getTime() - runs[i - 1]!.getTime())
  return min
}

/** Mensagem de erro em pt-BR, ou null se a expressão está ok (vazia = sem recorrência = ok). */
export function cronProblem(expr: string, after: Date = new Date()): string | null {
  const e = expr.trim()
  if (!e) return null
  if (e.split(/\s+/).length !== 5) return 'Use 5 campos: minuto, hora, dia do mês, mês e dia da semana.'
  if (!parseExpr(e)) return 'Expressão inválida. Confira os valores de cada campo.'
  const interval = shortestIntervalMs(e, after)
  if (interval === null) return 'Esta expressão não tem próximas execuções.'
  if (interval < MIN_INTERVAL_MS) return 'O intervalo mínimo entre execuções é de 1 hora.'
  return null
}

// ---------- Descrição em português ----------

function listPt(items: string[]): string {
  return items.length <= 1 ? (items[0] ?? '') : `${items.slice(0, -1).join(', ')} e ${items[items.length - 1]}`
}

/** "Toda segunda às 09:00", "Todos os dias às 09:00"... ou o texto cru quando não há descrição amigável. */
export function describeCron(expr: string | null | undefined): string {
  const e = (expr ?? '').trim()
  if (!e) return 'Desligado'
  const cfg = parseCron(e)
  const at = `às ${cfg.time}`
  switch (cfg.preset) {
    case 'daily': return `Todos os dias ${at}`
    case 'weekdays': return `De segunda a sexta ${at}`
    case 'weekly': return `Toda ${listPt(cfg.days.map((d) => WEEKDAY_NAMES[d]!))} ${at}`.replace('Toda domingo', 'Todo domingo')
    case 'monthly': return `Todo dia ${cfg.monthDay} ${at}`
  }
  const f = parseExpr(e)
  if (!f) return `Expressão cron: ${e}`
  // Casos comuns fora dos presets: horários fixos em dias simples e "a cada N horas".
  const [pm, ph, pdom, pmon, pdow] = e.split(/\s+/)
  if (pm && /^\d+$/.test(pm) && pdom === '*' && pmon === '*' && pdow === '*') {
    if (/^\*\/\d+$/.test(ph!)) return `A cada ${ph!.slice(2)} horas, no minuto ${pm}`
    if (/^\d+(,\d+)*$/.test(ph!)) return `Todos os dias ${listPt(ph!.split(',').map((h) => `às ${pad(Number(h))}:${pad(Number(pm))}`))}`
  }
  return `Expressão cron: ${e}`
}
