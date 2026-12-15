import type { AvatarFocus, PersonaSummary } from './personas'

// Espelho dos schemas do backend (apps/articles/schemas.py e apps/users/schemas.py).

export interface Author {
  id: number
  name: string
  /** Campos de persona: ausentes em backends antigos (tratar como vazios). */
  slug?: string | null
  role?: string
  avatar_url?: string | null
  avatar_focus?: AvatarFocus | null
  bio?: string
  kind?: 'persona' | 'user'
}

export interface Category {
  id: number
  name: string
  slug: string
  description: string
}

export interface Tag {
  id: number
  name: string
  slug: string
}

export interface ArticleListItem {
  id: number
  title: string
  slug: string
  excerpt: string
  /** `null` quando o artigo não tem capa. */
  cover_image_url: string | null
  reading_time: number
  status: 'draft' | 'review' | 'published' | 'archived'
  origin: 'human' | 'ai'
  published_at: string | null
  created_at: string
  updated_at: string
  author: Author
  category: Category | null
  tags: Tag[]
}

export interface Paginated<T> {
  items: T[]
  count: number
}

export interface ArticleDetail extends ArticleListItem {
  content: string
  meta_description: string
  /** URLs consultadas pelo agente de IA. */
  sources: string[]
  /** Última atualização editorial por um fluxo de refresh. */
  refreshed_at?: string | null
  /** Só no admin: persona que assina o artigo. */
  persona?: PersonaSummary | null
}

export interface Testimonial {
  id: number
  customer_name: string
  /** Pode ser vazio. */
  role: string
  /** Pode ser vazio. */
  company: string
  quote: string
  photo_url: string | null
  /** Resultado curto, ex.: "+38%". Vazio quando não há número a mostrar. */
  highlight: string
  /** Complemento do destaque, ex.: "em conversão de propostas". */
  highlight_label: string
  status: 'draft' | 'published'
  position: number
  published_at: string | null
  slug: string
  /** Manchete do case; pode ser vazio. */
  title: string
  cover_image_url: string | null
  /** Minutos; 0 quando não há história. */
  reading_time: number
  /** True quando o case tem conteúdo completo em Markdown. */
  has_story: boolean
}

export interface TestimonialDetail extends Testimonial {
  /** Markdown com subtítulos `##`; pode ser vazio. */
  content: string
  created_at: string
  updated_at: string
}
