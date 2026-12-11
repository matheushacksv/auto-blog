import type { AdminUser } from '../../../../shared/types/admin'

/**
 * Login do staff: troca e-mail/senha por tokens no Django e os guarda em
 * cookies httpOnly. O navegador só recebe o usuário, nunca os tokens.
 */
export default defineEventHandler(async (event): Promise<AdminUser> => {
  const body = await readBody<{ email?: unknown; password?: unknown }>(event).catch(() => null)
  if (typeof body?.email !== 'string' || typeof body?.password !== 'string' || !body.email || !body.password) {
    throw adminError(422, 'Informe e-mail e senha.')
  }
  const { apiBase } = useRuntimeConfig(event)
  const tokens = await $fetch<{ access: string; refresh: string }>(upstreamUrl(apiBase, '/api/token/pair'), {
    method: 'POST',
    body: { email: body.email, password: body.password },
  }).catch((e: { statusCode?: number; status?: number }) => {
    const status = e.statusCode ?? e.status
    if (status === 401 || status === 400 || status === 422) throw adminError(401, 'E-mail ou senha incorretos.')
    throw adminError(502, 'Backend indisponível. Tente novamente.')
  })

  setSessionCookies(event, tokens)
  const res = await djangoFetch(event, { path: '/api/me', accessToken: tokens.access })
  const user = res.ok ? ((await res.json()) as AdminUser) : null
  if (!user?.is_staff) {
    clearSessionCookies(event)
    throw adminError(403, 'Acesso restrito à equipe')
  }
  return user
})
