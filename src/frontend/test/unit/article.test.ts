import { describe, expect, it } from 'vitest'
import { articleLead, initials, jsonLd, pickRelated, sourceLinks } from '../../app/utils/article'
import { articleFactory } from '../fixtures'

describe('sourceLinks', () => {
  it('só http(s), sem repetição, com domínio sem www', () => {
    expect(
      sourceLinks([
        'https://www.example.com/a',
        'http://blog.example.org/b',
        'https://www.example.com/a',
        'javascript:alert(1)',
        'ftp://example.com/x',
        'não é url',
        42,
        null,
      ]),
    ).toEqual([
      { url: 'https://www.example.com/a', host: 'example.com' },
      { url: 'http://blog.example.org/b', host: 'blog.example.org' },
    ])
  })

  it.each([null, undefined, 'https://x.com', {}])('entrada que não é lista (%j) vira []', (value) => {
    expect(sourceLinks(value)).toEqual([])
  })
})

describe('pickRelated', () => {
  const a = (slug: string) => articleFactory({ slug })

  it('prefere os similares e completa com o fallback', () => {
    expect(pickRelated('atual', [a('s1')], [a('f1'), a('f2'), a('f3')]).map((x) => x.slug)).toEqual(['s1', 'f1', 'f2'])
  })

  it('nunca inclui o próprio artigo nem repete', () => {
    expect(pickRelated('atual', [a('atual'), a('s1')], [a('s1'), a('atual'), a('f1')]).map((x) => x.slug)).toEqual(['s1', 'f1'])
  })

  it('respeita o limite', () => {
    expect(pickRelated('x', [a('1'), a('2'), a('3'), a('4')], [], 2)).toHaveLength(2)
  })
})

describe('jsonLd', () => {
  it('escapa < para o texto não fechar o <script>', () => {
    const out = jsonLd({ headline: '</script><script>alert(1)</script>' })
    expect(out).not.toContain('<')
    expect(JSON.parse(out)).toEqual({ headline: '</script><script>alert(1)</script>' })
  })
})

describe('initials', () => {
  it.each([
    ['Equipe Grupo Enriquecedor', 'EG'],
    ['ana', 'A'],
    ['  maria   souza ', 'MS'],
    ['', '?'],
    [null, '?'],
  ])('%j -> %s', (name, out) => expect(initials(name)).toBe(out))
})

describe('articleLead', () => {
  const content = 'Quando a venda trava depois do primeiro contato, raramente o problema é o preço.\n\n## Depois\n\nMais texto.'

  it('usa meta_description quando existe', () => {
    expect(articleLead({ meta_description: '  Resumo para busca.  ', excerpt: 'x', content })).toBe('Resumo para busca.')
  })

  it('esconde o excerpt automático que só repete o começo do texto', () => {
    expect(articleLead({ meta_description: '', excerpt: 'Quando a venda trava depois do primeiro contato, raramente…', content })).toBe('')
  })

  it('mantém um excerpt escrito à mão', () => {
    expect(articleLead({ meta_description: '', excerpt: 'Um guia curto para gestores.', content })).toBe('Um guia curto para gestores.')
  })

  it('sem nada, vazio', () => {
    expect(articleLead({ content })).toBe('')
  })
})
