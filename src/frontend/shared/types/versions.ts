// Histórico de versões do artigo (espelha /api/articles/{slug}/versions). Contrato: docs/disjuntor-e-versoes.md.

export type VersionSource = 'human' | 'ai_job' | 'workflow' | 'refresh' | 'approval' | 'restore'

export interface ArticleVersionItem {
  number: number
  created_at: string
  created_by: { name: string } | null
  source: VersionSource
  note: string
  title: string
  word_count: number
  status: string
}

export interface ArticleVersionDetail extends ArticleVersionItem {
  excerpt: string
  meta_description: string
  content: string
  tags: string[]
  cover_url: string | null
}

export interface VersionDiffField {
  field: string
  before: string | string[] | null
  after: string | string[] | null
}

export type VersionDiffLine =
  | { op: 'equal' | 'insert' | 'delete'; text: string }
  | { op: 'skip'; count: number }

export interface VersionDiff {
  from: number
  to: number | 'current'
  fields: VersionDiffField[]
  lines: VersionDiffLine[]
  stats: { added: number; removed: number }
}
