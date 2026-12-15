import type { Persona } from '../shared/types/personas'

let seq = 0
export const personaFx = (over: Partial<Persona> = {}): Persona => {
  seq += 1
  return {
    id: seq,
    name: `Persona ${seq}`,
    slug: `persona-${seq}`,
    role: 'Consultora de vendas',
    bio: 'Bio curta.',
    avatar_url: null,
    avatar_focus: { x: 50, y: 50, zoom: 1 },
    linkedin_url: null,
    categories: [],
    is_active: true,
    article_count: 0,
    created_at: '2026-12-01T12:00:00Z',
    updated_at: '2026-12-10T12:00:00Z',
    ...over,
  }
}

export const vendasRef = { id: 1, name: 'Vendas', slug: 'vendas' }
export const marketingRef = { id: 2, name: 'Marketing', slug: 'marketing' }
