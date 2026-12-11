/**
 * Encerra a sessão: revoga o refresh no Django (blacklist) e limpa os cookies.
 * A revogação é best-effort: se o Django falhar, o logout local acontece mesmo
 * assim e o refresh expira sozinho em até 7 dias.
 */
export default defineEventHandler(async (event) => {
  const refresh = getCookie(event, REFRESH_COOKIE)
  if (refresh) await revokeRefreshToken(event, refresh)
  clearSessionCookies(event)
  setResponseStatus(event, 204)
  return null
})
