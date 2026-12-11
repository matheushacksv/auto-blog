import { describe, expect, it } from 'vitest'
import {
  ACCESS_COOKIE,
  isBlockedAdminPath,
  isSameOrigin,
  jwtExp,
  sessionCookieOptions,
  stripCredentialHeaders,
} from '../../server/utils/admin-security'
import { upstreamUrl } from '../../server/utils/upstream'

const jwt = (payload: object) =>
  `${Buffer.from('{"alg":"HS256"}').toString('base64url')}.${Buffer.from(JSON.stringify(payload)).toString('base64url')}.sig`

describe('stripCredentialHeaders (proxy público)', () => {
  it('remove authorization, cookie e proxy-authorization e mantém o resto', () => {
    const h = { authorization: 'Bearer x', cookie: 'a=b', 'proxy-authorization': 'y', accept: 'application/json', 'content-type': 'x' }
    const out = stripCredentialHeaders(h)
    expect(out).toBe(h)
    expect(out).toEqual({ accept: 'application/json', 'content-type': 'x' })
  })
})

describe('jwtExp / sessionCookieOptions', () => {
  it('lê o exp sem verificar a assinatura', () => {
    expect(jwtExp(jwt({ exp: 1000 }))).toBe(1000)
    expect(jwtExp('lixo')).toBeNull()
    expect(jwtExp(jwt({ sub: 1 }))).toBeNull()
  })

  it('maxAge acompanha o exp; httpOnly, Strict, Path=/admin-api', () => {
    const o = sessionCookieOptions(jwt({ exp: 1300 }), 'access', false, 1000)
    expect(o).toEqual({ httpOnly: true, sameSite: 'strict', secure: false, path: '/admin-api', maxAge: 300 })
  })

  it('Secure é repassado e token expirado não dá maxAge negativo', () => {
    expect(sessionCookieOptions(jwt({ exp: 10 }), 'refresh', true, 1000)).toMatchObject({ secure: true, maxAge: 0 })
  })

  it('sem exp usa o padrão por tipo (access curto, refresh longo)', () => {
    expect(sessionCookieOptions('x', 'access', true).maxAge).toBe(300)
    expect(sessionCookieOptions('x', 'refresh', true).maxAge).toBe(7 * 24 * 3600)
    expect(ACCESS_COOKIE).toBe('ge_admin_access')
  })
})

describe('isSameOrigin (CSRF)', () => {
  const host = 'blog.example.com'
  it('GET/HEAD passam sem Origin', () => {
    expect(isSameOrigin('GET', { host })).toBe(true)
    expect(isSameOrigin('head', { host })).toBe(true)
  })
  it('POST exige Origin ou Referer do mesmo host', () => {
    expect(isSameOrigin('POST', { host })).toBe(false)
    expect(isSameOrigin('POST', { host, origin: 'https://blog.example.com' })).toBe(true)
    expect(isSameOrigin('DELETE', { host, referer: 'https://blog.example.com/admin/artigos' })).toBe(true)
  })
  it('recusa host diferente, subdomínio, porta diferente e Origin "null"', () => {
    expect(isSameOrigin('POST', { host, origin: 'https://evil.com' })).toBe(false)
    expect(isSameOrigin('POST', { host, origin: 'https://blog.example.com.evil.com' })).toBe(false)
    expect(isSameOrigin('PATCH', { host: 'localhost:3000', origin: 'http://localhost:4000' })).toBe(false)
    expect(isSameOrigin('POST', { host, origin: 'null' })).toBe(false)
  })
  it('Origin tem precedência sobre Referer', () => {
    expect(isSameOrigin('POST', { host, origin: 'https://evil.com', referer: 'https://blog.example.com/' })).toBe(false)
  })
})

describe('BFF: caminhos', () => {
  it('nunca expõe token/auth do Django ao navegador', () => {
    expect(isBlockedAdminPath('/admin-api/token/pair')).toBe(true)
    expect(isBlockedAdminPath('/admin-api/token/refresh?x=1')).toBe(true)
    expect(isBlockedAdminPath('/admin-api/auth/qualquer')).toBe(true)
    expect(isBlockedAdminPath('/admin-api/articles')).toBe(false)
    expect(isBlockedAdminPath('/admin-api/tokens-de-api')).toBe(false)
  })
  it('traversal não escapa de /api (mesma regra do proxy público)', () => {
    const rewrite = (p: string) => upstreamUrl('http://dj:8000', p.replace(/^\/admin-api/, '/api'))
    expect(rewrite('/admin-api/articles?status=draft')).toBe('http://dj:8000/api/articles?status=draft')
    expect(rewrite('/admin-api/../../admin/')).toBe('http://dj:8000/api/admin')
    expect(rewrite('/admin-api/%2e%2e/x')).toBe('http://dj:8000/api/x')
  })
})
