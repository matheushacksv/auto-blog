import { isBlockedAdminPath } from '../../utils/admin-security'

// Uploads passam por memória (precisam ser reenviáveis após um refresh).
const MAX_BODY_BYTES = 25 * 1024 * 1024
// Só estes cabeçalhos do navegador seguem ao Django; cookie e auth nunca.
const FORWARDED = ['content-type', 'accept', 'accept-language']
// Cabeçalhos que o fetch já resolveu (corpo vem decodificado) ou que são hop-by-hop.
const DROP_RESPONSE = new Set(['content-encoding', 'content-length', 'transfer-encoding', 'connection', 'set-cookie'])

/**
 * BFF: /admin-api/<x> -> Django /api/<x> com `Authorization: Bearer` tirado do
 * cookie httpOnly. Serve JSON e multipart (o corpo é repassado cru, com o
 * boundary original no content-type).
 */
export default defineEventHandler(async (event) => {
  if (isBlockedAdminPath(event.path)) throw adminError(404, 'Não encontrado')

  const method = event.method.toUpperCase()
  let body: Buffer | undefined
  if (!['GET', 'HEAD'].includes(method)) {
    const length = Number(getRequestHeader(event, 'content-length') ?? 0)
    if (length > MAX_BODY_BYTES) throw adminError(413, 'Arquivo grande demais.')
    body = (await readRawBody(event, false)) ?? undefined
    if (body && body.length > MAX_BODY_BYTES) throw adminError(413, 'Arquivo grande demais.')
  }

  const headers: Record<string, string> = {}
  for (const name of FORWARDED) {
    const v = getRequestHeader(event, name)
    if (v) headers[name] = v
  }

  const res = await djangoFetch(event, { path: event.path.replace(/^\/admin-api/, '/api'), method, headers, body })

  const out = new Headers({ 'cache-control': 'no-store' })
  res.headers.forEach((value, key) => {
    if (!DROP_RESPONSE.has(key.toLowerCase())) out.set(key, value)
  })
  out.set('cache-control', 'no-store')
  const noBody = res.status === 204 || res.status === 304 || method === 'HEAD'
  return new Response(noBody ? null : res.body, { status: res.status, headers: out })
})
