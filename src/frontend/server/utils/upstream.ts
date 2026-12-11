import { joinURL } from 'ufo'

/**
 * URL no Django para um caminho recebido em /api/**. Mantém a query intacta
 * e recusa subir de diretório: `/api/../admin` não pode virar `/admin`.
 */
export function upstreamUrl(apiBase: string, requestPath: string): string {
  const [pathname = '', search = ''] = requestPath.split(/\?(.*)/s, 2)
  const rest = pathname.replace(/^\/api(?=\/|$)/, '')
  const segments = rest.split('/').filter((s) => s && s !== '.' && s !== '..' && decodeURIComponent(s) !== '..')
  const url = joinURL(apiBase, '/api', ...segments)
  return search ? `${url}?${search}` : url
}
