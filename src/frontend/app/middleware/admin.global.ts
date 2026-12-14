/**
 * Protege /admin/**: sem sessão de staff vai para /admin/login?next=...
 * (exceto a própria tela de login). Roda no navegador: /admin é SPA.
 */
export default defineNuxtRouteMiddleware(async (to) => {
  const inAdmin = to.path === '/admin' || to.path.startsWith('/admin/')
  if (!inAdmin || to.path === '/admin/login' || to.path === '/admin/redefinir-senha') return
  const redirect = await ensureAdminSession(to.fullPath)
  if (redirect) return navigateTo(redirect)
  const user = useState<import('~~/shared/types/admin').AdminUser | null>('adminUser')
  if (user.value?.must_change_password && to.path !== '/admin/trocar-senha') return navigateTo('/admin/trocar-senha')
})
