/**
 * Capa ilustrada para artigo sem imagem. Determinística pelo slug: o mesmo
 * artigo tem sempre a mesma capa (no SSR e no navegador), e artigos vizinhos
 * tendem a variar de desenho e de cor.
 */

export const COVER_MOTIFS = ['bars', 'funnel', 'target', 'pipeline'] as const
export type CoverMotif = (typeof COVER_MOTIFS)[number]

export interface CoverPalette {
  bg: string
  primary: string
  accent: string
  soft: string
}

// Só cores do design system: mint/forest/green em fundo claro e escuro.
export const COVER_PALETTES: readonly CoverPalette[] = [
  { bg: '#d9f3e5', primary: '#286136', accent: '#17b867', soft: '#ffffff' },
  { bg: '#286136', primary: '#17b867', accent: '#b4f3cb', soft: '#d9f3e5' },
  { bg: '#191c19', primary: '#17b867', accent: '#91e9b7', soft: '#344337' },
  { bg: '#e7f7ed', primary: '#17b867', accent: '#286136', soft: '#ffffff' },
]

/** FNV-1a 32 bits: rápido, sem dependência e estável entre Node e navegador. */
export function hashString(value: string): number {
  let hash = 0x811c9dc5
  for (let i = 0; i < value.length; i++) {
    hash ^= value.charCodeAt(i)
    hash = Math.imul(hash, 0x01000193)
  }
  return hash >>> 0
}

export function coverFor(slug: string): { motif: CoverMotif; palette: CoverPalette } {
  const hash = hashString(slug)
  return {
    motif: COVER_MOTIFS[hash % COVER_MOTIFS.length]!,
    palette: COVER_PALETTES[Math.floor(hash / COVER_MOTIFS.length) % COVER_PALETTES.length]!,
  }
}
