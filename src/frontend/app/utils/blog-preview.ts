import type { ArticleDetail } from '~~/shared/types/api'
import type { AvatarFocus } from '~~/shared/types/personas'
import { readingMinutes } from '~/utils/admin-content'

/** Prévia "como fica no blog": passa da tela de revisão para outra aba pelo localStorage. */
export const PREVIEW_PATH = '/admin/previa'
export const PREVIEW_PREFIX = 'ge-blog-preview:'
export const PREVIEW_TTL_MS = 24 * 60 * 60 * 1000

export interface BlogPreviewPayload {
  title: string
  excerpt: string
  meta_description: string
  content: string
  tags: string[]
  cover_image_url: string | null
  category: { name: string; slug: string } | null
  sources: string[]
  author_name: string
  /** Persona que vai assinar (a prévia só mostra; não linka a página do autor). */
  author_role?: string
  author_avatar_url?: string | null
  author_avatar_focus?: AvatarFocus | null
  /** ISO do momento em que a prévia foi gerada. */
  created_at: string
}

export type BlogPreviewInput = Omit<BlogPreviewPayload, 'created_at' | 'author_name' | 'author_role' | 'author_avatar_url' | 'author_avatar_focus'> & {
  author_name?: string | null
  author_role?: string | null
  author_avatar_url?: string | null
  author_avatar_focus?: AvatarFocus | null
}

interface Stored { saved_at: number; payload: BlogPreviewPayload }

export const previewKey = (id: string) => `${PREVIEW_PREFIX}${id}`

export function buildPreviewPayload(input: BlogPreviewInput, now = Date.now()): BlogPreviewPayload {
  return {
    title: input.title,
    excerpt: input.excerpt,
    meta_description: input.meta_description,
    content: input.content,
    tags: [...input.tags],
    cover_image_url: input.cover_image_url || null,
    category: input.category ?? null,
    sources: [...(input.sources ?? [])],
    author_name: input.author_name?.trim() || 'Grupo Enriquecedor',
    author_role: input.author_role?.trim() || '',
    author_avatar_url: input.author_avatar_url || null,
    author_avatar_focus: input.author_avatar_focus ?? null,
    created_at: new Date(now).toISOString(),
  }
}

/** Remove prévias com mais de 24h. */
export function prunePreviews(storage: Pick<Storage, 'length' | 'key' | 'getItem' | 'removeItem'>, now = Date.now()) {
  const stale: string[] = []
  for (let i = 0; i < storage.length; i++) {
    const k = storage.key(i)
    if (!k?.startsWith(PREVIEW_PREFIX)) continue
    try {
      const saved = (JSON.parse(storage.getItem(k) ?? 'null') as Stored | null)?.saved_at
      if (typeof saved !== 'number' || now - saved > PREVIEW_TTL_MS) stale.push(k)
    } catch {
      stale.push(k)
    }
  }
  for (const k of stale) storage.removeItem(k)
}

export function writePreview(id: string, payload: BlogPreviewPayload, storage: Storage = localStorage, now = Date.now()) {
  prunePreviews(storage, now)
  storage.setItem(previewKey(id), JSON.stringify({ saved_at: now, payload } satisfies Stored))
}

export function readPreview(id: string, storage: Storage = localStorage, now = Date.now()): BlogPreviewPayload | null {
  try {
    const stored = JSON.parse(storage.getItem(previewKey(id)) ?? 'null') as Stored | null
    if (!stored || typeof stored.saved_at !== 'number' || now - stored.saved_at > PREVIEW_TTL_MS) return null
    const p = stored.payload
    return p && typeof p.title === 'string' && typeof p.content === 'string' ? p : null
  } catch {
    return null
  }
}

/** Abre a prévia em outra aba; devolve a URL usada. */
export function openBlogPreview(id: string, payload: BlogPreviewPayload): string {
  writePreview(id, payload)
  const url = `${PREVIEW_PATH}?k=${encodeURIComponent(id)}`
  window.open(url, '_blank')
  return url
}

/** Monta um `ArticleDetail` mínimo para `ArticleView`. */
export function previewArticle(p: BlogPreviewPayload): ArticleDetail {
  return {
    id: 0,
    title: p.title || 'Artigo sem título',
    slug: 'previa',
    excerpt: p.excerpt,
    meta_description: p.meta_description,
    content: p.content,
    cover_image_url: p.cover_image_url,
    reading_time: readingMinutes(p.content),
    status: 'draft',
    origin: 'ai',
    published_at: p.created_at,
    created_at: p.created_at,
    updated_at: p.created_at,
    author: { id: 0, name: p.author_name, role: p.author_role ?? '', avatar_url: p.author_avatar_url ?? null, avatar_focus: p.author_avatar_focus ?? null },
    category: p.category ? { id: 0, name: p.category.name, slug: p.category.slug, description: '' } : null,
    tags: p.tags.map((name, i) => ({ id: i, name, slug: slugify(name) })),
    sources: p.sources,
  }
}
