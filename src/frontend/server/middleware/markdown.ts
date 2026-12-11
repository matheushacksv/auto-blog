import type { H3Event } from 'h3'

// /artigos/slug(.md) e /clientes/slug(.md); o slug nunca tem ponto nem barra.
const CONTENT_PATH = /^\/(artigos|clientes)\/([^/.]+)(\.md)?\/?$/

async function render(event: H3Event, kind: string, slug: string): Promise<string> {
  const api = backend(event)
  try {
    return kind === 'artigos'
      ? articleMarkdown(api.blogUrl, await api.article(slug))
      : testimonialMarkdown(api.blogUrl, await api.testimonial(slug))
  } catch (e) {
    throw upstreamFailure(e)
  }
}

/**
 * Versão em Markdown para agentes de IA, antes do roteamento das páginas Vue:
 * `.md` na URL ou `Accept: text/markdown` preferido ao HTML. Middleware (e não
 * rota) porque a mesma URL `/artigos/slug` precisa responder HTML ou Markdown
 * conforme o Accept.
 */
export default defineEventHandler(async (event) => {
  if (event.method !== 'GET' && event.method !== 'HEAD') return
  const match = CONTENT_PATH.exec(event.path.split('?')[0] ?? '')
  if (!match) return
  const [, kind = '', rawSlug = '', ext] = match
  // O HTML varia conforme o Accept: caches intermediários precisam saber.
  if (!ext) appendResponseHeader(event, 'vary', 'Accept')
  if (!ext && !prefersMarkdown(getRequestHeader(event, 'accept'))) return

  let slug: string
  try {
    slug = decodeURIComponent(rawSlug)
  } catch {
    throw createError({ statusCode: 404, statusMessage: 'Not Found' })
  }
  const body = await render(event, kind, slug)
  setResponseHeaders(event, {
    'content-type': 'text/markdown; charset=utf-8',
    'cache-control': 'public, max-age=300, s-maxage=300',
    ...(ext ? {} : { vary: 'Accept' }),
  })
  return body
})
