// Utilitários puros das telas de conteúdo do admin (sem auto-imports: testáveis em Node).
import { slugify } from './markdown'
import { wordCount } from './seo'

const SP = 'America/Sao_Paulo'

const partsFormatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: SP,
  hourCycle: 'h23',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
})

function spParts(d: Date): Record<string, number> {
  const out: Record<string, number> = {}
  for (const p of partsFormatter.formatToParts(d)) if (p.type !== 'literal') out[p.type] = Number(p.value)
  return out
}

/** Diferença (ms) entre o relógio de São Paulo e UTC num instante: negativa a oeste de Greenwich. */
function spOffsetMs(d: Date): number {
  const p = spParts(d)
  const asUtc = Date.UTC(p.year!, p.month! - 1, p.day!, p.hour!, p.minute!, p.second!)
  return asUtc - Math.floor(d.getTime() / 1000) * 1000
}

const pad = (n: number) => String(n).padStart(2, '0')

/** ISO (UTC) -> valor de `<input type="datetime-local">` no horário de São Paulo; '' se vazio/inválido. */
export function isoToLocalInput(iso: string | null | undefined): string {
  if (!iso) return ''
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  const p = spParts(d)
  return `${p.year}-${pad(p.month!)}-${pad(p.day!)}T${pad(p.hour!)}:${pad(p.minute!)}`
}

/**
 * Valor de `datetime-local` (horário de São Paulo) -> ISO UTC. O input não
 * carrega fuso e o navegador do editor pode estar em outro: a conversão é
 * explícita, não depende do fuso da máquina.
 */
export function localInputToIso(local: string | null | undefined): string | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec((local ?? '').trim())
  if (!m) return null
  const [y, mo, d, h, mi] = m.slice(1).map(Number) as [number, number, number, number, number]
  const naive = Date.UTC(y, mo - 1, d, h, mi)
  if (new Date(naive).getUTCMonth() !== mo - 1) return null // 31/02 etc.
  // Duas passadas cobrem a troca de horário de verão (hoje o Brasil não a usa).
  let ts = naive - spOffsetMs(new Date(naive))
  ts = naive - spOffsetMs(new Date(ts))
  return new Date(ts).toISOString()
}

export type ArticleStatus = 'draft' | 'review' | 'published' | 'archived'

/** Status exibido: publicado com data futura é "agendado" (o blog público ainda não o mostra). */
export function displayStatus(status: string, publishedAt: string | null | undefined, now = Date.now()): string {
  if (status !== 'published' || !publishedAt) return status
  const t = new Date(publishedAt).getTime()
  return Number.isFinite(t) && t > now ? 'scheduled' : status
}

/** Slug sugerido a partir do título (o backend ainda normaliza e garante unicidade). */
export function slugFromTitle(title: string): string {
  return slugify(title).slice(0, 80).replace(/-+$/, '')
}

export const articlePath = (slug: string) => `/artigos/${slug}`
export const casePath = (slug: string) => `/clientes/${slug}`

/** Mesma conta do backend (200 palavras por minuto, mínimo 1). */
export function readingMinutes(markdown: string): number {
  return Math.max(1, Math.ceil(wordCount(markdown) / 200))
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`
  return `${(bytes / 1024 / 1024).toFixed(1).replace('.', ',')} MB`
}

/** Diferença rasa entre dois objetos de formulário: só as chaves cujo valor mudou (compara por JSON). */
export function changedKeys<T extends object>(base: T, current: T): (keyof T)[] {
  return (Object.keys(current) as (keyof T)[]).filter((k) => JSON.stringify(base[k]) !== JSON.stringify(current[k]))
}

// ---------- Artigo: formulário <-> payload ----------

export interface ArticleFormState {
  title: string
  slug: string
  excerpt: string
  meta_description: string
  cover_image_url: string
  category_id: number | null
  /** Persona que assina; `null` = usuário (padrão). */
  persona_id: number | null
  tags: string[]
  status: ArticleStatus
  /** Valor de datetime-local (horário de São Paulo); '' = sem data. */
  published_at: string
  content: string
}

export const emptyArticleForm = (): ArticleFormState => ({
  title: '',
  slug: '',
  excerpt: '',
  meta_description: '',
  cover_image_url: '',
  category_id: null,
  persona_id: null,
  tags: [],
  status: 'draft',
  published_at: '',
  content: '',
})

/**
 * Corpo do POST/PATCH. Com `base`, só o que mudou (PATCH). Regras do backend:
 * `published_at` só é aceito com status "published"; apagar a data de um artigo publicado envia `null`;
 * imagem e categoria removidas vão como `null`; slug vazio na criação é omitido
 * para o backend gerar a partir do título.
 */
export function buildArticlePayload(form: ArticleFormState, base?: ArticleFormState): Record<string, unknown> {
  const keys = base ? changedKeys(base, form) : (Object.keys(form) as (keyof ArticleFormState)[])
  const out: Record<string, unknown> = {}
  for (const k of keys) {
    switch (k) {
      case 'cover_image_url':
        out[k] = form.cover_image_url.trim() || null
        break
      case 'slug':
        if (form.slug.trim() || base) out[k] = form.slug.trim()
        break
      case 'published_at': {
        const iso = localInputToIso(form.published_at)
        if (form.status === 'published' && iso) out[k] = iso
        // Data apagada num artigo publicado: `null` limpa (volta a valer "agora", cancelando o agendamento).
        else if (form.status === 'published' && base && !form.published_at.trim()) out[k] = null
        break
      }
      case 'status':
        out[k] = form.status
        break
      case 'persona_id':
        // Na criação, sem persona é o padrão: não precisa ir no corpo.
        if (base || form.persona_id != null) out[k] = form.persona_id
        break
      default:
        out[k] = form[k]
    }
  }
  // Status mudou para publicado: o backend precisa receber a data escolhida junto.
  if (form.status === 'published' && 'status' in out) {
    const iso = localInputToIso(form.published_at)
    if (iso) out.published_at = iso
  }
  return out
}

// ---------- Case ----------

export interface CaseFormState {
  customer_name: string
  role: string
  company: string
  photo_url: string
  quote: string
  highlight: string
  highlight_label: string
  title: string
  slug: string
  cover_image_url: string
  content: string
  status: 'draft' | 'published'
  position: number
}

export const emptyCaseForm = (): CaseFormState => ({
  customer_name: '',
  role: '',
  company: '',
  photo_url: '',
  quote: '',
  highlight: '',
  highlight_label: '',
  title: '',
  slug: '',
  cover_image_url: '',
  content: '',
  status: 'draft',
  position: 0,
})

/** Erro local antes de enviar (espelha as regras do backend). */
export function validateCase(f: CaseFormState): Record<string, string> {
  const e: Record<string, string> = {}
  if (!f.customer_name.trim()) e.customer_name = 'Informe o nome do cliente.'
  if (!f.quote.trim()) e.quote = 'Informe o depoimento.'
  else if (f.quote.trim().length > 600) e.quote = 'Máximo de 600 caracteres.'
  if (f.highlight_label.trim() && !f.highlight.trim()) e.highlight = 'O complemento só vale com um destaque (ex.: +38%).'
  if (!Number.isInteger(f.position) || f.position < 0) e.position = 'Use um número inteiro a partir de 0.'
  return e
}

export function buildCasePayload(form: CaseFormState, base?: CaseFormState): Record<string, unknown> {
  const keys = base ? changedKeys(base, form) : (Object.keys(form) as (keyof CaseFormState)[])
  const out: Record<string, unknown> = {}
  for (const k of keys) {
    if (k === 'photo_url' || k === 'cover_image_url') out[k] = form[k].trim() || null
    else if (k === 'slug') {
      if (form.slug.trim() || base) out[k] = form.slug.trim()
    } else out[k] = form[k]
  }
  return out
}

// ---------- Lista: estado <-> query da URL ----------

export interface ListState {
  page: number
  search: string
  status: string
  origin: string
  category: string
  /** Chave do backend, ex.: `-updated_at`. */
  ordering: string
}

export const DEFAULT_ORDERING = '-updated_at'

const first = (v: unknown): string => (Array.isArray(v) ? String(v[0] ?? '') : typeof v === 'string' ? v : '')

export function parseListQuery(q: Record<string, unknown>): ListState {
  const page = Number.parseInt(first(q.page), 10)
  const ordering = first(q.ordering)
  return {
    page: page >= 1 ? page : 1,
    search: first(q.search).trim(),
    status: first(q.status),
    origin: first(q.origin),
    category: first(q.category),
    ordering: ['-published_at', '-updated_at', '-created_at', 'title'].includes(ordering) ? ordering : DEFAULT_ORDERING,
  }
}

/** Query enxuta: omite o que é padrão, para URLs curtas e compartilháveis. */
export function listStateToQuery(s: ListState): Record<string, string> {
  const q: Record<string, string> = {}
  if (s.page > 1) q.page = String(s.page)
  if (s.search) q.search = s.search
  if (s.status) q.status = s.status
  if (s.origin) q.origin = s.origin
  if (s.category) q.category = s.category
  if (s.ordering !== DEFAULT_ORDERING) q.ordering = s.ordering
  return q
}
