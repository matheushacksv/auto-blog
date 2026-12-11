import { describe, expect, it } from 'vitest'
import { upstreamUrl } from '../../server/utils/upstream'

const BASE = 'http://api:8000'

describe('upstreamUrl', () => {
  it.each([
    ['/api/articles', 'http://api:8000/api/articles'],
    ['/api/articles/meu-artigo/related', 'http://api:8000/api/articles/meu-artigo/related'],
    ['/api/articles?category=vendas&page=2', 'http://api:8000/api/articles?category=vendas&page=2'],
    ['/api', 'http://api:8000/api'],
    ['/api/token/pair', 'http://api:8000/api/token/pair'],
  ])('%s -> %s', (path, url) => {
    expect(upstreamUrl(BASE, path)).toBe(url)
  })

  it('aceita base com barra no fim', () => {
    expect(upstreamUrl('http://localhost:8000/', '/api/tags')).toBe('http://localhost:8000/api/tags')
  })

  it.each(['/api/../admin', '/api/%2e%2e/admin', '/api/./../admin'])('não sai de /api: %s', (path) => {
    expect(upstreamUrl(BASE, path)).toBe('http://api:8000/api/admin')
  })

  it('não confunde prefixo parecido', () => {
    expect(upstreamUrl(BASE, '/apiary')).toBe('http://api:8000/api/apiary')
  })

  it('preserva query com "?" no valor', () => {
    expect(upstreamUrl(BASE, '/api/articles?search=por que?')).toBe('http://api:8000/api/articles?search=por que?')
  })
})
