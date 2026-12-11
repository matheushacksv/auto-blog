import { describe, expect, it } from 'vitest'
import { breadcrumbList, listingPath, wordCount } from '../../app/utils/seo'

describe('seo utils', () => {
  it('breadcrumbList numera as posições', () => {
    const ld = breadcrumbList([
      { name: 'Blog', url: 'https://x.com/' },
      { name: 'Artigos', url: 'https://x.com/artigos' },
    ])
    expect(ld['@type']).toBe('BreadcrumbList')
    expect(ld.itemListElement.map((i) => [i.position, i.name, i.item])).toEqual([
      [1, 'Blog', 'https://x.com/'],
      [2, 'Artigos', 'https://x.com/artigos'],
    ])
  })
  it('wordCount ignora a sintaxe do Markdown', () => {
    expect(wordCount('## Título\n\nUm **texto** com [link](http://a.b) - ok')).toBe(7)
    expect(wordCount('')).toBe(0)
    expect(wordCount(null)).toBe(0)
  })
  it('listingPath: página 1 não entra na query', () => {
    expect(listingPath()).toBe('/artigos')
    expect(listingPath(undefined, 1)).toBe('/artigos')
    expect(listingPath('gestao', 1)).toBe('/artigos?categoria=gestao')
    expect(listingPath(undefined, 2)).toBe('/artigos?pagina=2')
    expect(listingPath('gestao', 3)).toBe('/artigos?categoria=gestao&pagina=3')
  })
})
