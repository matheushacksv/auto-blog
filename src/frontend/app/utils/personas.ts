// Utilitários puros das personas (sem auto-imports: testáveis em Node).
import type { Author } from '~~/shared/types/api'
import type { AvatarFocus, Persona, PersonaMode, PublicAuthor } from '~~/shared/types/personas'
import { authorPath } from '../../shared/utils/url'
import { changedKeys, slugFromTitle } from './admin-content'

export const PERSONA_BIO_MAX = 800
export const DEFAULT_AVATAR_FOCUS: AvatarFocus = { x: 50, y: 50, zoom: 1 }

// ---------- Compatibilidade ----------

type Restricted = Pick<Persona, 'categories' | 'is_active'>

/** Lista vazia = qualquer categoria. Artigo sem categoria só aceita persona sem restrição. */
export function personaAllowsCategory(p: Pick<Persona, 'categories'>, categoryId: number | null | undefined): boolean {
  if (!p.categories.length) return true
  return categoryId != null && p.categories.some((c) => c.id === categoryId)
}

/** Opções do artigo e da persona fixa: ativas e compatíveis com a categoria. */
export function compatiblePersonas<T extends Restricted>(personas: T[], categoryId: number | null | undefined): T[] {
  return personas.filter((p) => p.is_active && personaAllowsCategory(p, categoryId))
}

/** Sorteio: só ativas ligadas explicitamente à categoria (sem restrição não entram). */
export function randomPoolPersonas<T extends Restricted>(personas: T[], categoryId: number | null | undefined): T[] {
  if (categoryId == null) return []
  return personas.filter((p) => p.is_active && p.categories.some((c) => c.id === categoryId))
}

/** Categoria efetiva do sorteio: a escolhida ou, vazia, a do fluxo. */
export const effectivePersonaCategory = (personaCategoryId: number | null, categoryId: number | null) => personaCategoryId ?? categoryId

// ---------- Formulário da persona ----------

export interface PersonaFormState {
  name: string
  slug: string
  role: string
  bio: string
  avatar_url: string
  avatar_focus: AvatarFocus
  linkedin_url: string
  category_ids: number[]
  is_active: boolean
}

export const emptyPersonaForm = (): PersonaFormState => ({
  name: '',
  slug: '',
  role: '',
  bio: '',
  avatar_url: '',
  avatar_focus: { ...DEFAULT_AVATAR_FOCUS },
  linkedin_url: '',
  category_ids: [],
  is_active: true,
})

export const personaToForm = (p: Persona): PersonaFormState => ({
  name: p.name,
  slug: p.slug,
  role: p.role ?? '',
  bio: p.bio ?? '',
  avatar_url: p.avatar_url ?? '',
  avatar_focus: { ...DEFAULT_AVATAR_FOCUS, ...p.avatar_focus },
  linkedin_url: p.linkedin_url ?? '',
  category_ids: p.categories.map((c) => c.id),
  is_active: p.is_active,
})

export function validatePersona(f: PersonaFormState): Record<string, string> {
  const e: Record<string, string> = {}
  if (!f.name.trim()) e.name = 'Informe o nome.'
  else if (f.name.trim().length > 80) e.name = 'Máximo de 80 caracteres.'
  if (f.role.trim().length > 100) e.role = 'Máximo de 100 caracteres.'
  if (f.bio.trim().length > PERSONA_BIO_MAX) e.bio = `Máximo de ${PERSONA_BIO_MAX} caracteres.`
  const url = f.linkedin_url.trim()
  if (url && !/^https?:\/\/\S+$/i.test(url)) e.linkedin_url = 'Informe um endereço começando com https://.'
  return e
}

/** Corpo do POST/PATCH. Com `base`, só o que mudou. URLs vazias vão como `null`. */
export function buildPersonaPayload(form: PersonaFormState, base?: PersonaFormState): Record<string, unknown> {
  const keys = base ? changedKeys(base, form) : (Object.keys(form) as (keyof PersonaFormState)[])
  const out: Record<string, unknown> = {}
  for (const k of keys) {
    if (k === 'avatar_url' || k === 'linkedin_url') out[k] = form[k].trim() || null
    else if (k === 'slug') {
      if (form.slug.trim() || base) out[k] = form.slug.trim()
    } else if (k === 'name' || k === 'role' || k === 'bio') out[k] = form[k].trim()
    else out[k] = form[k]
  }
  return out
}

export const personaSlugFromName = (name: string) => slugFromTitle(name)

/** "Nenhum artigo", "1 artigo", "N artigos". */
export const articleCountLabel = (n: number) => (n === 0 ? 'Nenhum artigo' : n === 1 ? '1 artigo' : `${n} artigos`)

/** Texto do aviso ao excluir. */
export function deletePersonaWarning(n: number): string {
  if (!n) return 'Nenhum artigo é assinado por esta persona.'
  return n === 1
    ? '1 artigo ficará sem persona e voltará a mostrar o usuário como autor.'
    : `${n} artigos ficarão sem persona e voltarão a mostrar o usuário como autor.`
}

// ---------- Assinatura do fluxo ----------

export const PERSONA_MODE_OPTIONS: { value: PersonaMode; label: string }[] = [
  { value: 'none', label: 'Sem persona' },
  { value: 'fixed', label: 'Persona fixa' },
  { value: 'random', label: 'Sortear entre personas da categoria' },
]

// ---------- Byline pública ----------

/** Link da página do autor; só persona com slug tem página. */
export function authorLink(author: Pick<Author, 'kind' | 'slug'> | null | undefined): string | null {
  return author?.kind === 'persona' && author.slug ? authorPath(author.slug) : null
}

/** JSON-LD `Person` do autor de um artigo. `absolute` converte caminho em URL absoluta. */
export function authorPersonLd(author: Author, absolute: (path: string) => string): Record<string, unknown> {
  const link = authorLink(author)
  return {
    '@type': author.kind !== 'persona' && author.name === 'Grupo Enriquecedor' ? 'Organization' : 'Person',
    name: author.name,
    ...(link ? { url: absolute(link) } : {}),
    ...(author.avatar_url ? { image: author.avatar_url } : {}),
    ...(author.role ? { jobTitle: author.role } : {}),
  }
}

/** JSON-LD `ProfilePage` da página do autor. */
export function profilePageLd(author: PublicAuthor, absolute: (path: string) => string): Record<string, unknown> {
  const url = absolute(authorPath(author.slug))
  return {
    '@context': 'https://schema.org',
    '@type': 'ProfilePage',
    url,
    mainEntity: {
      '@type': 'Person',
      name: author.name,
      url,
      ...(author.role ? { jobTitle: author.role } : {}),
      ...(author.bio ? { description: author.bio } : {}),
      ...(author.avatar_url ? { image: author.avatar_url } : {}),
      ...(author.linkedin_url ? { sameAs: [author.linkedin_url] } : {}),
    },
  }
}

// ---------- Enquadramento da foto ----------

export const AVATAR_ZOOM_MIN = 1
export const AVATAR_ZOOM_MAX = 3

const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n))

/** Normaliza o enquadramento: ausente/inválido vira o padrão; x/y ficam em 0–100 e o zoom em 1–3. */
export function normalizeFocus(f?: Partial<AvatarFocus> | null): AvatarFocus {
  const num = (v: unknown, d: number) => (typeof v === 'number' && Number.isFinite(v) ? v : d)
  return {
    x: clamp(num(f?.x, 50), 0, 100),
    y: clamp(num(f?.y, 50), 0, 100),
    zoom: clamp(num(f?.zoom, 1), AVATAR_ZOOM_MIN, AVATAR_ZOOM_MAX),
  }
}

/** Estilo da `<img>` dentro do círculo (o pai tem overflow hidden). */
export function avatarImageStyle(f?: Partial<AvatarFocus> | null) {
  const { x, y, zoom } = normalizeFocus(f)
  return { objectPosition: `${x}% ${y}%`, transform: `scale(${zoom})`, transformOrigin: `${x}% ${y}%` }
}

/**
 * Arrasto: o ponteiro move a foto junto, então x/y (posição do enquadramento) andam no sentido
 * contrário. `dx`/`dy` em px; `rangeX`/`rangeY` é quanto a foto sobra do círculo em cada eixo
 * (0–100% de object-position cobre esse trecho). Sem sobra conhecida, usa o diâmetro do círculo.
 */
export function dragFocus(start: AvatarFocus, dx: number, dy: number, rangeX: number, rangeY = rangeX): AvatarFocus {
  const kx = rangeX > 0 ? 100 / rangeX : 0
  const ky = rangeY > 0 ? 100 / rangeY : 0
  return normalizeFocus({ ...start, x: start.x - dx * kx, y: start.y - dy * ky })
}
