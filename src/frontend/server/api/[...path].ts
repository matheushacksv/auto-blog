import { stripCredentialHeaders } from '../utils/admin-security'

/**
 * Encaminha /api/** para o Django. No SSR o useFetch chama este handler
 * direto (sem ida pela rede até o Nuxt) e no navegador é a mesma origem,
 * então o backend não precisa de CORS. Método, corpo e query seguem junto.
 *
 * SEGURANÇA: este proxy é PÚBLICO e alimenta páginas com SWR (cache
 * compartilhado). Authorization e Cookie são removidos para que nenhuma
 * sessão (nem a de um staff) contamine uma resposta cacheável. Chamadas
 * autenticadas só existem em /admin-api/** (server/routes/admin-api).
 */
export default defineEventHandler((event) => {
  const { apiBase } = useRuntimeConfig(event)
  stripCredentialHeaders(event.node.req.headers)
  return proxyRequest(event, upstreamUrl(apiBase, event.path))
})
