import { isSameOrigin } from '../utils/admin-security'

/**
 * Guarda de TODO o /admin-api: nunca cacheável e, em métodos que escrevem,
 * Origin/Referer precisam bater com o host (CSRF; ver admin-security.ts).
 */
export default defineEventHandler((event) => {
  if (!/^\/admin-api(\/|\?|$)/.test(event.path)) return
  setResponseHeader(event, 'cache-control', 'no-store')
  const host = getRequestHost(event, { xForwardedHost: true })
  const ok = isSameOrigin(event.method, {
    origin: getRequestHeader(event, 'origin'),
    referer: getRequestHeader(event, 'referer'),
    host,
  })
  if (!ok) throw adminError(403, 'Origem da requisição não permitida.')
})
