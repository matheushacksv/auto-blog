// Personas: autores que assinam os artigos. Contrato: docs/personas.md (seção Backend).

export interface PersonaCategoryRef {
  id: number
  name: string
  slug: string
}

/** `GET /personas` e `GET /personas/{id}` (admin). */
export interface Persona {
  id: number
  name: string
  slug: string
  role: string
  bio: string
  avatar_url: string | null
  linkedin_url: string | null
  categories: PersonaCategoryRef[]
  is_active: boolean
  article_count: number
  created_at: string
  updated_at: string
}

/** Corpo de `POST /personas` (e do PATCH, parcial). */
export interface PersonaInput {
  name: string
  slug?: string
  role?: string
  bio?: string
  avatar_url?: string | null
  linkedin_url?: string | null
  category_ids?: number[]
  is_active?: boolean
}

/** Resumo em artigos (admin) e fluxos. */
export interface PersonaSummary {
  id: number
  name: string
  slug: string
  avatar_url: string | null
}

/** Resumo na execução do fluxo (`WorkflowRunOut.persona`). */
export interface RunPersona extends PersonaSummary {
  role: string
}

export type PersonaMode = 'none' | 'fixed' | 'random'

/** `GET /api/authors/{slug}` (público). */
export interface PublicAuthor {
  id: number
  name: string
  slug: string
  role: string
  bio: string
  avatar_url: string | null
  linkedin_url: string | null
}

/** `GET /api/authors` (público, para o sitemap). */
export interface AuthorSitemapItem {
  slug: string
  name: string
  updated_at: string | null
}
