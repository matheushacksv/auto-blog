import type { AdminUser } from '../../../../shared/types/admin'

/** Usuário da sessão atual. 401 sem sessão, 403 se a conta deixou de ser staff. */
export default defineEventHandler(async (event): Promise<AdminUser> => {
  const res = await djangoFetch(event, { path: '/api/me' })
  if (!res.ok) throw adminError(res.status === 401 ? 401 : 502, res.status === 401 ? 'Sessão expirada. Entre novamente.' : 'Backend indisponível')
  const user = (await res.json()) as AdminUser
  if (!user.is_staff) {
    clearSessionCookies(event)
    throw adminError(403, 'Acesso restrito à equipe')
  }
  return user
})
