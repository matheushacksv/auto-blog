/**
 * Peças PURAS da segurança do admin (sem Nitro/h3, testáveis em Node).
 *
 * Por que existe: as páginas públicas são SSR com SWR de 5 min. Se uma
 * sessão de admin vazasse para um fetch público do SSR, a visão de um staff
 * (rascunhos) poderia ser cacheada e servida a todos. Por isso:
 *   1. o proxy público /api/** NUNCA leva credenciais (`stripCredentialHeaders`);
 *   2. o token vive só em cookie httpOnly, Path=/admin-api, e só o BFF
 *      /admin-api/** o lê e injeta como Bearer no Django;
 *   3. o BFF exige Origin/Referer do mesmo host em métodos que escrevem
 *      (`isSameOrigin`), além de SameSite=Strict.
 */
import type { IncomingHttpHeaders } from 'node:http'

export const ACCESS_COOKIE = 'ge_admin_access'
export const REFRESH_COOKIE = 'ge_admin_refresh'
export const COOKIE_PATH = '/admin-api'

/** Valores usados quando o JWT não traz `exp` legível. */
const FALLBACK_ACCESS_SECONDS = 5 * 60
const FALLBACK_REFRESH_SECONDS = 7 * 24 * 3600

/**
 * Remove credenciais da requisição ANTES de encaminhar ao Django pelo proxy
 * público. Muta e devolve o próprio objeto (é o `req.headers` do Node, que o
 * h3 lê no proxyRequest).
 */
export function stripCredentialHeaders<T extends IncomingHttpHeaders | Record<string, unknown>>(headers: T): T {
  for (const name of ['authorization', 'cookie', 'proxy-authorization']) delete (headers as Record<string, unknown>)[name]
  return headers
}

/** `exp` (segundos epoch) do JWT, SEM verificar assinatura: quem valida é o Django. */
export function jwtExp(token: string): number | null {
  try {
    const payload = token.split('.')[1]
    if (!payload) return null
    const json = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as { exp?: unknown }
    return typeof json.exp === 'number' && Number.isFinite(json.exp) ? json.exp : null
  } catch {
    return null
  }
}

export interface SessionCookieOptions {
  httpOnly: true
  sameSite: 'strict'
  secure: boolean
  path: string
  maxAge: number
}

/** Opções do cookie de um token: a vida do cookie acompanha a do JWT. */
export function sessionCookieOptions(
  token: string,
  kind: 'access' | 'refresh',
  secure: boolean,
  nowSeconds = Math.floor(Date.now() / 1000),
): SessionCookieOptions {
  const exp = jwtExp(token)
  const fallback = kind === 'access' ? FALLBACK_ACCESS_SECONDS : FALLBACK_REFRESH_SECONDS
  return {
    httpOnly: true,
    sameSite: 'strict',
    secure,
    path: COOKIE_PATH,
    maxAge: exp ? Math.max(0, exp - nowSeconds) : fallback,
  }
}

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS'])

/**
 * Defesa em profundidade contra CSRF: em métodos que alteram estado, o host
 * de `Origin` (ou, na falta, de `Referer`) deve ser o host da requisição.
 * Sem nenhum dos dois, recusa.
 */
export function isSameOrigin(
  method: string,
  h: { origin?: string | null; referer?: string | null; host?: string | null },
): boolean {
  if (SAFE_METHODS.has(method.toUpperCase())) return true
  const source = h.origin || h.referer
  if (!source || !h.host) return false
  try {
    return new URL(source).host.toLowerCase() === h.host.toLowerCase()
  } catch {
    return false // inclui Origin: "null"
  }
}

/** Caminhos do Django que o BFF nunca expõe: devolveriam tokens ao JS do navegador. */
export function isBlockedAdminPath(path: string): boolean {
  const p = path.split('?')[0]!.toLowerCase()
  return /^\/admin-api\/token(\/|$)/.test(p) || /^\/admin-api\/auth(\/|$)/.test(p)
}
