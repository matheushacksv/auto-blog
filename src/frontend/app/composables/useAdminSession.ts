import type { AdminUser } from '~~/shared/types/admin'
import { loginLocation } from '~/utils/admin'

/**
 * Garante a sessão de staff para uma rota do admin. Devolve `null` quando
 * está tudo certo, ou o destino do redirecionamento (login com `?next=`).
 * O usuário fica em `useState('adminUser')` para não consultar o BFF a cada
 * navegação; o 401 de qualquer chamada da API (useAdminApi) o zera.
 */
export async function ensureAdminSession(fullPath: string): Promise<string | null> {
  const user = useState<AdminUser | null>('adminUser', () => null)
  if (user.value) return null
  try {
    // useRequestFetch repassa cookies se algum dia isto rodar no servidor.
    user.value = await useRequestFetch()<AdminUser>('/admin-api/auth/me')
    return null
  } catch {
    user.value = null
    return loginLocation(fullPath)
  }
}

/** Encerra a sessão (limpa cookies no BFF e o estado local) e vai para o login. */
export async function adminLogout() {
  const user = useState<AdminUser | null>('adminUser', () => null)
  try {
    await $fetch('/admin-api/auth/logout', { method: 'POST' })
  } finally {
    user.value = null
    await navigateTo('/admin/login')
  }
}
