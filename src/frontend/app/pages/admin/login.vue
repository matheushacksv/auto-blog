<script setup lang="ts">
import type { AdminUser } from '~~/shared/types/admin'
import { safeNext } from '~/utils/admin'
import { parseApiError } from '~/utils/admin-errors'

// Sem sidebar: cartão centrado no fundo escuro da marca.
definePageMeta({ layout: false })
useHead({ title: 'Entrar', titleTemplate: (t) => `${t} · Admin GE`, meta: [{ name: 'robots', content: 'noindex, nofollow' }] })

const route = useRoute()
const user = useState<AdminUser | null>('adminUser', () => null)
const email = ref('')
const password = ref('')
const error = ref('')
const submitting = ref(false)

async function submit() {
  if (submitting.value) return
  error.value = ''
  submitting.value = true
  try {
    // $fetch direto (não useAdminApi): aqui 401 é "senha errada", não "sessão expirada".
    user.value = await $fetch<AdminUser>('/admin-api/auth/login', {
      method: 'POST',
      body: { email: email.value.trim(), password: password.value },
    })
    await navigateTo(user.value.must_change_password ? '/admin/trocar-senha' : safeNext(route.query.next))
  } catch (e) {
    const err = e as { response?: { status: number }; statusCode?: number; data?: unknown }
    error.value = parseApiError(err.response?.status ?? err.statusCode ?? 0, err.data).message
    password.value = ''
  } finally {
    submitting.value = false
  }
}
</script>

<template>
  <main id="conteudo" class="login">
    <img src="/logo-completo.webp" alt="Grupo Enriquecedor" width="200" height="26" class="logo">
    <div class="card">
      <span class="tag">Admin</span>
      <h1>Entrar</h1>
      <form novalidate @submit.prevent="submit">
        <div v-if="error" class="alert" role="alert">{{ error }}</div>
        <AdminField label="E-mail" required>
          <AdminInput v-model="email" type="email" autocomplete="username" name="email" />
        </AdminField>
        <AdminField label="Senha" required>
          <AdminInput v-model="password" type="password" autocomplete="current-password" name="password" />
        </AdminField>
        <button class="btn" type="submit" :disabled="submitting || !email || !password">
          {{ submitting ? 'Entrando…' : 'Entrar' }}
        </button>
      </form>
    </div>
  </main>
</template>

<style src="~/assets/css/admin.css"></style>
<style scoped>
.login { min-height: 100vh; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 28px; padding: 24px; background: radial-gradient(1200px 600px at 50% -10%, #12261a 0%, var(--black) 60%); }
.card { width: min(420px, 100%); padding: 36px 32px; border-radius: 18px; background: var(--white); box-shadow: 0 30px 80px rgba(0, 0, 0, 0.5); }
.logo { width: 200px; height: auto; }
.tag { display: block; color: var(--forest); font-size: 12px; font-weight: 700; letter-spacing: 0.115em; text-transform: uppercase; }
h1 { margin: 6px 0 22px; font-size: 28px; font-weight: 650; letter-spacing: -0.03em; }
form { display: grid; gap: 16px; }
.alert { padding: 10px 14px; border-radius: 10px; background: var(--a-danger-bg); color: var(--a-danger); font-size: 14px; font-weight: 600; }
</style>
