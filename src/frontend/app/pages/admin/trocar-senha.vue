<script setup lang="ts">
definePageMeta({ layout: 'admin' })
const api = useAdminApi()
const password = ref('')
const repeat = ref('')
const error = ref('')
const saving = ref(false)
async function submit() {
  if (password.value !== repeat.value) { error.value = 'As senhas precisam ser iguais.'; return }
  saving.value = true
  try {
    await api.post('/me/password', { password: password.value, repeat_password: repeat.value })
    await adminLogout()
  } catch (e) { error.value = e instanceof Error ? e.message : 'Não foi possível alterar a senha.' }
  finally { saving.value = false }
}
</script>
<template>
  <div class="password-page">
    <AdminPageHeader title="Altere sua senha" subtitle="Escolha uma nova senha para continuar." />
    <AdminCard><form class="fields" @submit.prevent="submit">
      <p v-if="error" role="alert">{{ error }}</p>
      <AdminField label="Nova senha" required hint="Use pelo menos 8 caracteres e evite palavras comuns."><AdminInput v-model="password" type="password" :maxlength="128" autocomplete="new-password" /></AdminField>
      <AdminField label="Confirme a senha" required><AdminInput v-model="repeat" type="password" :maxlength="128" autocomplete="new-password" /></AdminField>
      <button class="btn" :disabled="saving || !password || !repeat" type="submit">Salvar e entrar novamente</button>
    </form></AdminCard>
  </div>
</template>
<style scoped>
.password-page { max-width: 560px; }
.fields { display: grid; gap: 16px; }
</style>
