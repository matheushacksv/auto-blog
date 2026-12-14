<script setup lang="ts">
import type { Credential, ProviderCatalog, ProviderName } from '~~/shared/types/agents'
import { formatDateTime } from '~/utils/admin'

definePageMeta({ layout: 'admin' })
useHead({ title: 'Chaves de API' })

const api = useAdminApi()
const toast = useToast()

const { data, status, error, refresh } = await useAsyncData(
  'admin-credentials',
  async () => {
    const [providers, credentials] = await Promise.all([
      api.get<ProviderCatalog[]>('/agents/providers'),
      api.get<Credential[]>('/credentials'),
    ])
    return { providers, credentials }
  },
  { server: false, default: () => null },
)

const credentialOf = (p: ProviderName) => data.value?.credentials.find((c) => c.provider === p) ?? null

// A chave só existe no campo e na requisição: nunca vai para o store, a URL ou o log.
const drafts = reactive<Record<string, string>>({})
const shown = reactive<Record<string, boolean>>({})
const errors = reactive<Record<string, string>>({})
const saving = ref<string | null>(null)

async function save(p: ProviderName) {
  const key = (drafts[p] ?? '').trim()
  errors[p] = ''
  if (!key) {
    errors[p] = 'Cole a chave de API.'
    return
  }
  saving.value = p
  try {
    await api.post('/credentials', { provider: p, api_key: key })
    drafts[p] = ''
    shown[p] = false
    toast.success('Chave salva')
    await refresh()
  } catch (e) {
    const err = e as AdminApiError
    // Não repete a chave em lugar nenhum: só a mensagem traduzida.
    errors[p] = err.fields.api_key ?? err.message
  } finally {
    saving.value = null
  }
}

const toDelete = ref<ProviderCatalog | null>(null)
const deleting = ref(false)
const askDelete = computed({ get: () => !!toDelete.value, set: (v: boolean) => { if (!v) toDelete.value = null } })

async function remove() {
  if (!toDelete.value) return
  deleting.value = true
  try {
    await api.del(`/credentials/${toDelete.value.provider}`)
    toast.success('Chave removida')
    toDelete.value = null
    await refresh()
  } catch (e) {
    toast.error((e as AdminApiError).message)
  } finally {
    deleting.value = false
  }
}
</script>

<template>
  <div>
    <AdminPageHeader title="Chaves de API" subtitle="Uma chave por provedor para o blog todo, compartilhada por todos os agentes da equipe." />

    <p class="security"><AppIcon name="info" :size="18" /> A chave é guardada criptografada e nunca é exibida de novo. Para trocá-la, cadastre uma nova.</p>

    <div v-if="error && !data" class="notice" role="alert">
      <p>Não foi possível carregar as chaves. {{ error.message }}</p>
      <button type="button" class="btn btn-ghost btn-sm" @click="refresh()">Tentar de novo</button>
    </div>
    <p v-else-if="status === 'pending' && !data" class="muted">Carregando…</p>

    <div v-else class="grid">
      <AdminCard v-for="p in data?.providers" :key="p.provider" :title="p.label">
        <template #actions>
          <span class="state" :class="{ ok: credentialOf(p.provider) }" :data-testid="`state-${p.provider}`">
            {{ credentialOf(p.provider) ? 'Configurada' : 'Não configurada' }}
          </span>
        </template>

        <p v-if="credentialOf(p.provider)" class="current">
          Chave atual: <code>…{{ credentialOf(p.provider)!.key_hint.replace(/^…/, '') }}</code>
          <span class="muted"> · atualizada em {{ formatDateTime(credentialOf(p.provider)!.updated_at) }}</span>
        </p>
        <p v-else class="current muted">Os agentes deste provedor não conseguem gerar artigos até você cadastrar uma chave.</p>

        <form class="form" autocomplete="off" @submit.prevent="save(p.provider)">
          <AdminField :label="credentialOf(p.provider) ? 'Nova chave (substitui a atual)' : 'Chave de API'" :error="errors[p.provider]">
            <div class="keyrow">
              <AdminInput
                v-model="drafts[p.provider]"
                :type="shown[p.provider] ? 'text' : 'password'"
                autocomplete="off"
                :placeholder="p.provider === 'anthropic' ? 'sk-ant-…' : 'sk-…'"
                :name="`key-${p.provider}`"
              />
              <button
                type="button"
                class="btn btn-ghost btn-sm eye"
                :aria-label="shown[p.provider] ? 'Ocultar chave' : 'Mostrar chave'"
                :aria-pressed="!!shown[p.provider]"
                @click="shown[p.provider] = !shown[p.provider]"
              >
                <AppIcon :name="shown[p.provider] ? 'eye-off' : 'eye'" :size="18" />
              </button>
            </div>
          </AdminField>
          <div class="actions">
            <button type="submit" class="btn btn-sm" :disabled="saving === p.provider" :aria-busy="saving === p.provider">
              {{ saving === p.provider ? 'Salvando…' : credentialOf(p.provider) ? 'Substituir chave' : 'Salvar chave' }}
            </button>
            <button v-if="credentialOf(p.provider)" type="button" class="btn btn-ghost btn-sm" @click="toDelete = p">
              <AppIcon name="trash" :size="16" /> Remover
            </button>
          </div>
        </form>
      </AdminCard>
    </div>

    <AdminSearchConsole />

    <AdminConfirmDialog
      v-model:open="askDelete"
      :title="`Remover a chave de ${toDelete?.label ?? ''}?`"
      destructive
      confirm-label="Remover"
      :loading="deleting"
      @confirm="remove"
    >
      Os agentes que usam este provedor deixam de gerar artigos até uma nova chave ser cadastrada. Execuções agendadas vão falhar.
    </AdminConfirmDialog>
  </div>
</template>

<style scoped>
.security { display: flex; align-items: center; gap: 8px; margin-bottom: 20px; padding: 12px 16px; border-radius: var(--radius); background: var(--a-info-bg); color: var(--a-info); font-size: 14px; }
.grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(340px, 1fr)); gap: 20px; align-items: start; }
.state { padding: 4px 10px; border-radius: 999px; font-size: 12px; font-weight: 700; background: #eef0ed; color: var(--muted); }
.state.ok { background: #e1f3e6; color: #17653a; }
.current { margin-bottom: 16px; font-size: 14px; }
.current code { font-family: ui-monospace, monospace; padding: 2px 6px; background: #f0f2ef; border-radius: 4px; }
.keyrow { display: flex; gap: 8px; align-items: stretch; }
.eye { padding-inline: 12px; }
.actions { display: flex; gap: 10px; margin-top: 16px; flex-wrap: wrap; }
.muted { color: var(--muted); font-size: 14px; }
.notice { display: flex; align-items: center; gap: 12px; padding: 14px 18px; border-radius: var(--radius); background: var(--white); border: 1px solid var(--line); }
</style>
