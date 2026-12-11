/**
 * Sessão do admin no servidor (usa h3/Nitro): cookies httpOnly e chamadas ao
 * Django com Bearer + refresh automático. Regras de segurança em
 * server/utils/admin-security.ts. Nunca devolva nem logue tokens.
 */
import type { H3Event } from 'h3'
import { ACCESS_COOKIE, REFRESH_COOKIE, COOKIE_PATH, sessionCookieOptions } from './admin-security'
import { upstreamUrl } from './upstream'

/** Erro no formato `{detail}`, o mesmo do Django Ninja: o front trata os dois igual. */
export function adminError(statusCode: number, detail: string) {
  return createError({ statusCode, message: detail, data: { detail } })
}

function useSecureCookies(event: H3Event): boolean {
  return process.env.NODE_ENV === 'production' || getRequestProtocol(event, { xForwardedProto: true }) === 'https'
}

export interface Tokens {
  access: string
  refresh?: string
}

export function setSessionCookies(event: H3Event, tokens: Tokens) {
  const secure = useSecureCookies(event)
  setCookie(event, ACCESS_COOKIE, tokens.access, sessionCookieOptions(tokens.access, 'access', secure))
  if (tokens.refresh) setCookie(event, REFRESH_COOKIE, tokens.refresh, sessionCookieOptions(tokens.refresh, 'refresh', secure))
}

export function clearSessionCookies(event: H3Event) {
  for (const name of [ACCESS_COOKIE, REFRESH_COOKIE]) {
    deleteCookie(event, name, { path: COOKIE_PATH, httpOnly: true, sameSite: 'strict', secure: useSecureCookies(event) })
  }
}

// Refresh em andamento por refresh token: requisições paralelas (a SPA dispara
// várias de uma vez) dividem uma única renovação, senão com rotação de refresh
// a segunda usaria um token já queimado e derrubaria a sessão.
const refreshing = new Map<string, Promise<Tokens | null>>()

async function refreshTokens(event: H3Event, refresh: string): Promise<Tokens | null> {
  let pending = refreshing.get(refresh)
  if (!pending) {
    const { apiBase } = useRuntimeConfig(event)
    pending = $fetch<{ access?: string; refresh?: string }>(upstreamUrl(apiBase, '/api/token/refresh'), {
      method: 'POST',
      body: { refresh },
    })
      .then((r) => (r.access ? { access: r.access, refresh: r.refresh ?? refresh } : null))
      .catch(() => null)
      .finally(() => setTimeout(() => refreshing.delete(refresh), 10_000))
    refreshing.set(refresh, pending)
  }
  return pending
}

/** Põe o refresh na blacklist do Django. Nunca lança: o logout não pode falhar por isso. */
export async function revokeRefreshToken(event: H3Event, refresh: string): Promise<boolean> {
  const { apiBase } = useRuntimeConfig(event)
  return $fetch(upstreamUrl(apiBase, '/api/token/blacklist'), { method: 'POST', body: { refresh } })
    .then(() => true)
    .catch(() => false)
}

export interface DjangoRequest {
  /** Caminho no Django, ex.: `/api/me` ou `/api/articles?status=draft`. */
  path: string
  method?: string
  headers?: Record<string, string>
  body?: Buffer | string
  /** Token recém-emitido (login): os cookies acabaram de ser setados e ainda não estão na requisição. */
  accessToken?: string
}

/**
 * Chama o Django com o Bearer da sessão. Sem access (cookie expirou) ou com
 * 401, renova uma vez com o refresh e repete; se a renovação falhar, limpa os
 * cookies e responde 401. O corpo é um Buffer justamente para poder repetir.
 */
export async function djangoFetch(event: H3Event, req: DjangoRequest): Promise<Response> {
  const { apiBase } = useRuntimeConfig(event)
  const url = upstreamUrl(apiBase, req.path)
  let access = req.accessToken ?? getCookie(event, ACCESS_COOKIE)
  const refresh = getCookie(event, REFRESH_COOKIE)

  const renew = async () => {
    const tokens = refresh ? await refreshTokens(event, refresh) : null
    if (!tokens) {
      clearSessionCookies(event)
      throw adminError(401, 'Sessão expirada. Entre novamente.')
    }
    setSessionCookies(event, tokens)
    return tokens.access
  }

  if (!access) access = await renew()

  const send = (token: string) =>
    fetch(url, {
      method: req.method ?? 'GET',
      headers: { ...req.headers, authorization: `Bearer ${token}` },
      body: req.body as BodyInit | undefined,
      redirect: 'manual',
    }).catch(() => {
      throw adminError(502, 'Backend indisponível')
    })

  let res = await send(access)
  if (res.status === 401 && refresh) {
    res = await send(await renew())
  } else if (res.status === 401) {
    clearSessionCookies(event)
  }
  return res
}
