import { describe, expect, it } from 'vitest'
import { buildPreviewPayload, PREVIEW_TTL_MS, previewArticle, previewKey, prunePreviews, readPreview, writePreview } from '~/utils/blog-preview'

class MemStorage {
  private m = new Map<string, string>()
  get length() { return this.m.size }
  key(i: number) { return [...this.m.keys()][i] ?? null }
  getItem(k: string) { return this.m.get(k) ?? null }
  setItem(k: string, v: string) { this.m.set(k, v) }
  removeItem(k: string) { this.m.delete(k) }
}

const input = { title: 'T', excerpt: 'E', meta_description: 'M', content: 'palavra '.repeat(450), tags: ['Vendas B2B'], cover_image_url: null, category: null, sources: [] }

describe('blog-preview', () => {
  it('monta o payload com autor padrão e data', () => {
    const p = buildPreviewPayload({ ...input, author_name: '  ' }, Date.parse('2026-12-15T10:00:00Z'))
    expect(p.author_name).toBe('Grupo Enriquecedor')
    expect(p.created_at).toBe('2026-12-15T10:00:00.000Z')
    expect(buildPreviewPayload({ ...input, author_name: 'Ana' }).author_name).toBe('Ana')
  })

  it('grava, lê e poda chaves com mais de 24h', () => {
    const s = new MemStorage()
    const now = Date.parse('2026-12-15T10:00:00Z')
    s.setItem(previewKey('velha'), JSON.stringify({ saved_at: now - PREVIEW_TTL_MS - 1, payload: {} }))
    s.setItem(previewKey('quebrada'), '{nope')
    s.setItem('outra-coisa', 'x')
    writePreview('run-1', buildPreviewPayload(input, now), s as unknown as Storage, now)
    expect(s.getItem(previewKey('velha'))).toBeNull()
    expect(s.getItem(previewKey('quebrada'))).toBeNull()
    expect(s.getItem('outra-coisa')).toBe('x')
    expect(readPreview('run-1', s as unknown as Storage, now)?.title).toBe('T')
    expect(readPreview('run-1', s as unknown as Storage, now + PREVIEW_TTL_MS + 1)).toBeNull()
    expect(readPreview('nao-existe', s as unknown as Storage, now)).toBeNull()
    prunePreviews(s, now + PREVIEW_TTL_MS + 1)
    expect(s.getItem(previewKey('run-1'))).toBeNull()
  })

  it('previewArticle calcula tempo de leitura e tags', () => {
    const a = previewArticle(buildPreviewPayload(input))
    expect(a.reading_time).toBe(3)
    expect(a.tags[0]).toMatchObject({ name: 'Vendas B2B', slug: 'vendas-b2b' })
  })
})

describe('prévia com persona', () => {
  const input = { title: 'T', excerpt: '', meta_description: '', content: 'c', tags: [], cover_image_url: null, category: null, sources: [] }
  it('leva cargo e avatar da persona para o autor da prévia', () => {
    const p = buildPreviewPayload({ ...input, author_name: 'Ana', author_role: ' CEO ', author_avatar_url: 'https://x/a.png', author_avatar_focus: { x: 20, y: 70, zoom: 2 } })
    expect(previewArticle(p).author).toEqual({ id: 0, name: 'Ana', role: 'CEO', avatar_url: 'https://x/a.png', avatar_focus: { x: 20, y: 70, zoom: 2 } })
  })
  it('sem persona, cargo e avatar ficam vazios', () => {
    expect(previewArticle(buildPreviewPayload(input)).author).toEqual({ id: 0, name: 'Grupo Enriquecedor', role: '', avatar_url: null, avatar_focus: null })
  })
})
