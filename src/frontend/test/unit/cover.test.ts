import { describe, expect, it } from 'vitest'
import { COVER_MOTIFS, COVER_PALETTES, coverFor, hashString } from '../../app/utils/cover'

describe('hashString', () => {
  it('é estável (FNV-1a de referência)', () => {
    expect(hashString('')).toBe(0x811c9dc5)
    expect(hashString('a')).toBe(0xe40c292c)
  })

  it('sempre devolve inteiro sem sinal de 32 bits', () => {
    for (const s of ['x', 'artigo-longo-com-acentuação', '🚀'.repeat(20)]) {
      const h = hashString(s)
      expect(Number.isInteger(h)).toBe(true)
      expect(h).toBeGreaterThanOrEqual(0)
      expect(h).toBeLessThan(2 ** 32)
    }
  })
})

describe('coverFor', () => {
  it('é determinística pelo slug', () => {
    expect(coverFor('follow-up')).toEqual(coverFor('follow-up'))
  })

  it('só usa motivos e paletas conhecidos', () => {
    const { motif, palette } = coverFor('qualquer-coisa')
    expect(COVER_MOTIFS).toContain(motif)
    expect(COVER_PALETTES).toContain(palette)
  })

  it('espalha os slugs por todos os motivos e paletas', () => {
    const motifs = new Map<string, number>()
    const palettes = new Map<string, number>()
    for (let i = 0; i < 2000; i++) {
      const c = coverFor(`artigo-${i}`)
      motifs.set(c.motif, (motifs.get(c.motif) ?? 0) + 1)
      palettes.set(c.palette.bg, (palettes.get(c.palette.bg) ?? 0) + 1)
    }
    expect(motifs.size).toBe(COVER_MOTIFS.length)
    expect(palettes.size).toBe(COVER_PALETTES.length)
    // Nenhum motivo com menos da metade da fatia justa.
    for (const n of motifs.values()) expect(n).toBeGreaterThan(2000 / COVER_MOTIFS.length / 2)
  })
})
