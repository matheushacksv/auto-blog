import type { ArticleAnalysis, CalendarEvent } from '../shared/types/editor'

export function analysisFactory(over: Partial<ArticleAnalysis> = {}): ArticleAnalysis {
  return {
    score: 72,
    word_count: 640,
    reading_minutes: 4,
    checks: [
      { key: 'title_length', label: 'Título com 30–60 caracteres', status: 'ok', detail: '47 caracteres.', weight: 8 },
      { key: 'meta_length', label: 'Meta description com 120–155 caracteres', status: 'warn', detail: '98 caracteres: aumente.', weight: 8 },
      { key: 'internal_links', label: 'Pelo menos 2 links internos', status: 'fail', detail: 'Nenhum link para /artigos/.', weight: 6 },
    ],
    slop: { hits: [{ phrase: 'no mundo atual', count: 2 }], penalty: 4 },
    focus_keyword: 'funil de vendas',
    faq: [{ question: 'O que é um funil de vendas?' }],
    links: { internal: 0, external: 1, broken_internal: ['/artigos/nao-existe'] },
    ...over,
  }
}

export function eventFactory(over: Partial<CalendarEvent> = {}): CalendarEvent {
  return {
    id: 'published:1',
    kind: 'published',
    at: '2026-12-10T15:00:00Z',
    title: 'Funil de vendas',
    subtitle: null,
    status: null,
    link: '/admin/artigos/funil-de-vendas',
    projected: false,
    ...over,
  }
}
