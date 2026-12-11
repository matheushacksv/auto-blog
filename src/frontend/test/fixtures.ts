import type { ArticleListItem, Category, Testimonial } from '../shared/types/api'

export const categoryFactory = (over: Partial<Category> = {}): Category => ({
  id: 1,
  name: 'Processo comercial',
  slug: 'processo-comercial',
  description: '',
  ...over,
})

let seq = 0
export const articleFactory = (over: Partial<ArticleListItem> = {}): ArticleListItem => {
  seq += 1
  return {
    id: seq,
    title: `Artigo ${seq}`,
    slug: `artigo-${seq}`,
    excerpt: `Resumo do artigo ${seq}.`,
    cover_image_url: null,
    reading_time: 4,
    status: 'published',
    origin: 'ai',
    published_at: '2026-12-11T15:00:00Z',
    created_at: '2026-12-01T12:00:00Z',
    updated_at: '2026-12-10T12:00:00Z',
    author: { id: 1, name: 'Equipe' },
    category: categoryFactory(),
    tags: [],
    ...over,
  }
}

let tSeq = 0
export const testimonialFactory = (over: Partial<Testimonial> = {}): Testimonial => {
  tSeq += 1
  return {
    id: tSeq,
    customer_name: `Cliente ${tSeq}`,
    role: 'Diretor comercial',
    company: 'Empresa Exemplo',
    quote: `Depoimento número ${tSeq}.`,
    photo_url: null,
    highlight: '',
    highlight_label: '',
    status: 'published',
    position: tSeq,
    published_at: '2026-12-11T15:00:00Z',
    slug: `cliente-${tSeq}`,
    title: '',
    cover_image_url: null,
    reading_time: 0,
    has_story: false,
    ...over,
  }
}
