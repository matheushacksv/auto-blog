<script setup lang="ts">
import { parseApiError } from '~/utils/admin-errors'
definePageMeta({ layout: false })
useHead({ title: 'Redefinir senha', meta: [{ name: 'robots', content: 'noindex, nofollow' }, { name: 'referrer', content: 'no-referrer' }] })
const password = ref('')
const repeat = ref('')
const error = ref('')
const done = ref(false)
const saving = ref(false)
const uid = ref('')
const token = ref('')
onMounted(() => {
  const parts = window.location.hash.slice(1).split('/')
  if (parts.length === 2) {
    try { uid.value = decodeURIComponent(parts[0]!); token.value = decodeURIComponent(parts[1]!) } catch { error.value = 'Link inválido.' }
  }
  history.replaceState(null, '', window.location.pathname)
  if (!uid.value || !token.value) error.value = 'Link inválido ou expirado. Solicite outro link.'
})
async function submit() {
  if (password.value !== repeat.value) { error.value = 'As senhas precisam ser iguais.'; return }
  saving.value = true
  try {
    await $fetch('/api/password-reset', { method: 'POST', body: { uid: uid.value, token: token.value, password: password.value, repeat_password: repeat.value } })
    password.value = ''
    repeat.value = ''
    token.value = ''
    done.value = true
  } catch (e) {
    const err = e as { statusCode?: number; data?: unknown }
    error.value = parseApiError(err.statusCode ?? 0, err.data).message
  } finally { saving.value = false }
}
</script>
<template>
  <main class="page"><div class="card">
    <h1>Redefinir senha</h1>
    <p v-if="done">Senha alterada. Entre com a nova senha.</p>
    <form v-else class="fields" @submit.prevent="submit">
      <p v-if="error" role="alert">{{ error }}</p>
      <AdminField label="Nova senha" required><AdminInput v-model="password" type="password" :maxlength="128" autocomplete="new-password" /></AdminField>
      <AdminField label="Confirme a senha" required><AdminInput v-model="repeat" type="password" :maxlength="128" autocomplete="new-password" /></AdminField>
      <button class="btn" type="submit" :disabled="saving || !uid || !token || !password || !repeat">Salvar senha</button>
    </form>
    <NuxtLink to="/admin/login">Voltar ao login</NuxtLink>
  </div></main>
</template>
<style src="~/assets/css/admin.css"></style>
<style scoped>
.page { min-height: 100vh; display: grid; place-items: center; padding: 24px; background: var(--black); }
.card { width: min(440px, 100%); padding: 32px; background: var(--white); border-radius: 18px; }
h1 { font-size: 24px; margin-bottom: 20px; }
.fields { display: grid; gap: 16px; margin-bottom: 20px; }
</style>
