// Tipos das telas de conteúdo do admin (espelham apps/media e taxonomia do Django).
import type { Category } from './api'

export interface Media {
  id: number
  url: string
  width: number
  height: number
  size: number
  content_type: string
  original_name: string
  created_at: string
}

export interface CategoryWithCount extends Category {
  article_count: number
}
