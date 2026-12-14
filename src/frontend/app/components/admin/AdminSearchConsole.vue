<script setup lang="ts">
import type { EmbeddingStatus, SearchConsoleConfig, SearchConsoleConfigInput } from '~~/shared/types/search-console'
import { formatDateTime } from '~/utils/admin'
import { ERROR_CODE_MESSAGES } from '~/utils/admin-errors'

const api = useAdminApi()
const toast = useToast()

const config = ref<SearchConsoleConfig | null>(null)
const configLoading = ref(true)
const configError = ref('')
const property = ref('')
const serviceAccount = ref('')
const serviceAccountFile = ref<HTMLInputElement>()
const fileName = ref('')
const copied = ref(false)

const embeddings = ref<EmbeddingStatus | null>(null)
const embeddingsLoading = ref(true)
const embeddingsError = ref('')

const saving = ref(false)
const syncing = ref(false)
const removing = ref(false)
const removeOpen = ref(false)
const actionError = ref('')
const fieldErrors = reactive({ property: '', service_account_json: '' })

const syncError = computed(() => {
  const current = config.value
  if (!current?.last_error && !current?.last_error_code) return ''
  return (current.last_error_code && ERROR_CODE_MESSAGES[current.last_error_code]) || current.last_error || ''
})

async function loadConfig(initial = false) {
  configLoading.value = true
  configError.value = ''
  try {
    config.value = await api.get<SearchConsoleConfig>('/search-console/config')
    if (initial) property.value = config.value.property ?? ''
  } catch (e) {
    configError.value = (e as AdminApiError).message
  } finally {
    configLoading.value = false
  }
}

async function loadEmbeddings() {
  embeddingsLoading.value = true
  embeddingsError.value = ''
  try {
    embeddings.value = await api.get<EmbeddingStatus>('/embeddings/status')
  } catch (e) {
    embeddingsError.value = (e as AdminApiError).message
  } finally {
    embeddingsLoading.value = false
  }
}

onMounted(() => {
  void Promise.all([loadConfig(true), loadEmbeddings()])
})

function clearSecret() {
  serviceAccount.value = ''
  fileName.value = ''
  if (serviceAccountFile.value) serviceAccountFile.value.value = ''
}

function clearErrors() {
  actionError.value = ''
  fieldErrors.property = ''
  fieldErrors.service_account_json = ''
}

function showError(e: unknown) {
  const err = e as AdminApiError
  actionError.value = err.message
  fieldErrors.property = err.fields.property ?? (err.code === 'invalid_property' ? err.message : '')
  fieldErrors.service_account_json = err.fields.service_account_json ?? (err.code === 'invalid_service_account' ? err.message : '')
}

async function save() {
  clearErrors()
  property.value = property.value.trim()
  const secret = serviceAccount.value.trim()
  if (!property.value) {
    fieldErrors.property = 'Informe a propriedade do Search Console.'
    return
  }
  if (!config.value?.configured && !secret) {
    fieldErrors.service_account_json = 'Cole o JSON ou envie o arquivo da service account.'
    return
  }

  const body: SearchConsoleConfigInput = { property: property.value }
  if (secret) body.service_account_json = secret
  saving.value = true
  try {
    config.value = await api.put<SearchConsoleConfig>('/search-console/config', body)
    property.value = config.value.property ?? property.value
    clearSecret()
    clearErrors()
    toast.success('Search Console configurado')
  } catch (e) {
    showError(e)
  } finally {
    saving.value = false
  }
}

async function synchronize() {
  clearErrors()
  syncing.value = true
  try {
    config.value = await api.post<SearchConsoleConfig>('/search-console/sync')
    toast.success('Sincronização concluída')
  } catch (e) {
    showError(e)
  } finally {
    syncing.value = false
  }
}

async function remove() {
  clearErrors()
  removing.value = true
  try {
    await api.del('/search-console/config')
    config.value = { configured: false, property: '', client_email: '', last_sync_at: null, last_error: '', last_error_code: '' }
    property.value = ''
    copied.value = false
    clearSecret()
    removeOpen.value = false
    toast.success('Configuração do Search Console removida')
  } catch (e) {
    showError(e)
    removeOpen.value = false
  } finally {
    removing.value = false
  }
}

async function readServiceAccount(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  if (!file) return
  fieldErrors.service_account_json = ''
  try {
    serviceAccount.value = await file.text()
    fileName.value = file.name
  } catch {
    fieldErrors.service_account_json = 'Não foi possível ler o arquivo JSON.'
    clearSecret()
  }
}

async function copyClientEmail() {
  const email = config.value?.client_email
  if (!email) return
  try {
    await navigator.clipboard.writeText(email)
    copied.value = true
  } catch {
    toast.error('Não foi possível copiar o e-mail. Selecione e copie manualmente.')
  }
}
</script>

<template>
  <div class="integrations">
    <AdminCard title="Google Search Console" class="search-console">
      <template #actions>
        <span v-if="config" class="state" :class="{ ok: config.configured }" data-testid="search-console-state">
          {{ config.configured ? 'Configurado' : 'Não configurado' }}
        </span>
      </template>

      <p v-if="configLoading && !config" class="muted">Carregando configuração…</p>
      <div v-else-if="configError && !config" class="notice" role="alert">
        <p>Não foi possível carregar o Search Console. {{ configError }}</p>
        <button type="button" class="btn btn-ghost btn-sm" @click="loadConfig(true)">Tentar de novo</button>
      </div>

      <template v-else-if="config">
        <div class="status-lines">
          <p class="muted">
            Última sincronização:
            <time v-if="config.last_sync_at" :datetime="config.last_sync_at">{{ formatDateTime(config.last_sync_at) }}</time>
            <template v-else>ainda não realizada</template>
          </p>
          <p v-if="syncError" class="sync-error" role="alert" data-testid="search-console-sync-error">{{ syncError }}</p>
        </div>

        <form class="form" autocomplete="off" @submit.prevent="save">
          <AdminField
            label="Propriedade"
            hint="Ex.: sc-domain:grupoenriquecedor.com.br ou a URL completa da propriedade."
            :error="fieldErrors.property"
            required
          >
            <AdminInput v-model="property" placeholder="sc-domain:grupoenriquecedor.com.br" name="search-console-property" />
          </AdminField>

          <AdminField
            :label="config.configured ? 'Novo JSON da service account (substitui o atual)' : 'JSON da service account'"
            hint="O conteúdo é enviado uma única vez e nunca volta a ser exibido."
            :error="fieldErrors.service_account_json"
            :required="!config.configured"
          >
            <AdminTextarea
              v-model="serviceAccount"
              :rows="5"
              placeholder='{"type":"service_account","client_email":"…","private_key":"…"}'
              name="search-console-service-account"
            />
          </AdminField>

          <label class="file-field">
            <span>Ou enviar o arquivo JSON</span>
            <input ref="serviceAccountFile" type="file" accept="application/json,.json" @change="readServiceAccount">
            <small v-if="fileName">{{ fileName }} pronto para envio.</small>
          </label>

          <div v-if="config.client_email" class="client-email">
            <div class="email-row">
              <code data-testid="search-console-client-email">{{ config.client_email }}</code>
              <button type="button" class="btn btn-ghost btn-sm" :aria-label="copied ? 'E-mail copiado' : 'Copiar client_email'" @click="copyClientEmail">
                <AppIcon :name="copied ? 'check' : 'copy'" :size="15" /> {{ copied ? 'Copiado' : 'Copiar' }}
              </button>
            </div>
            <p>No Search Console → Configurações → Usuários e permissões → Adicionar usuário → cole este e-mail → permissão Restrita.</p>
          </div>

          <p v-if="actionError" class="action-error" role="alert" data-testid="search-console-action-error">{{ actionError }}</p>

          <div class="actions">
            <button type="submit" class="btn btn-sm" :disabled="saving || syncing" :aria-busy="saving">
              {{ saving ? 'Salvando…' : 'Salvar' }}
            </button>
            <button v-if="config.configured" type="button" class="btn btn-ghost btn-sm" :disabled="syncing || saving" :aria-busy="syncing" @click="synchronize">
              <AppIcon name="refresh-cw" :size="15" /> {{ syncing ? 'Sincronizando…' : 'Sincronizar agora' }}
            </button>
            <button v-if="config.configured" type="button" class="btn btn-ghost btn-sm remove" :disabled="removing" @click="removeOpen = true">
              <AppIcon name="trash" :size="15" /> Remover
            </button>
          </div>
        </form>
      </template>
    </AdminCard>

    <AdminCard title="Busca semântica" class="embeddings">
      <p v-if="embeddingsLoading && !embeddings" class="muted">Carregando status…</p>
      <template v-else-if="embeddings">
        <p class="embedding-status" :class="{ active: embeddings.enabled }" data-testid="embedding-status">
          <AppIcon :name="embeddings.enabled ? 'circle-check' : 'info'" :size="20" />
          <span v-if="embeddings.enabled">
            Ativa: usa a chave da OpenAI · {{ embeddings.articles_indexed }} de {{ embeddings.articles_total }} artigos indexados
          </span>
          <span v-else>Inativa: cadastre a chave da OpenAI</span>
        </p>
        <p v-if="embeddings.enabled" class="muted">{{ embeddings.cases_indexed }} de {{ embeddings.cases_total }} cases indexados.</p>
        <p class="hint">A busca semântica melhora os links internos, os artigos relacionados e a prevenção de temas duplicados. Sem a chave, o blog continua usando os fallbacks atuais.</p>
      </template>
      <div v-else class="notice" role="alert">
        <p>Não foi possível carregar a busca semântica. {{ embeddingsError }}</p>
        <button type="button" class="btn btn-ghost btn-sm" @click="loadEmbeddings">Tentar de novo</button>
      </div>
    </AdminCard>
  </div>

  <AdminConfirmDialog
    v-model:open="removeOpen"
    title="Remover o Google Search Console?"
    destructive
    confirm-label="Remover"
    :loading="removing"
    @confirm="remove"
  >
    A propriedade e a credencial serão removidas. Os dados já sincronizados deixam de ser atualizados; o restante do blog continua funcionando.
  </AdminConfirmDialog>
</template>

<style scoped>
.integrations { display: grid; grid-template-columns: minmax(0, 1.7fr) minmax(280px, 1fr); gap: 20px; margin-top: 24px; align-items: start; }
.state { flex: 0 0 auto; padding: 4px 10px; border-radius: 999px; background: #eef0ed; color: var(--muted); font-size: 12px; font-weight: 700; }
.state.ok { background: #e1f3e6; color: #17653a; }
.status-lines { display: grid; gap: 8px; margin-bottom: 18px; }
.status-lines p { margin: 0; }
.sync-error, .action-error { margin: 0; padding: 10px 12px; border-radius: 8px; background: var(--a-danger-bg); color: var(--a-danger); font-size: 13px; font-weight: 600; overflow-wrap: anywhere; }
.form { display: grid; gap: 16px; min-width: 0; }
.file-field { display: grid; gap: 7px; margin-top: -6px; color: var(--ink); font-size: 13px; font-weight: 600; }
.file-field input { max-width: 100%; color: var(--muted); font-size: 13px; font-weight: 400; }
.file-field small { color: var(--muted); font-weight: 400; overflow-wrap: anywhere; }
.client-email { display: grid; gap: 9px; padding: 12px; border-radius: 8px; background: var(--a-info-bg); }
.email-row { display: flex; align-items: center; gap: 10px; min-width: 0; }
.email-row code { flex: 1 1 auto; min-width: 0; color: var(--a-info); font-family: ui-monospace, monospace; font-size: 12px; overflow-wrap: anywhere; }
.email-row .btn { flex: 0 0 auto; background: var(--white); }
.client-email p { margin: 0; color: var(--a-info); font-size: 12.5px; line-height: 1.55; }
.actions { display: flex; flex-wrap: wrap; gap: 10px; }
.remove { margin-left: auto; color: var(--a-danger); }
.embedding-status { display: flex; align-items: flex-start; gap: 9px; margin: 0 0 12px; color: var(--muted); font-size: 14px; font-weight: 650; line-height: 1.5; }
.embedding-status.active { color: #17653a; }
.embedding-status :deep(svg) { flex: 0 0 auto; margin-top: 1px; }
.hint { margin: 14px 0 0; padding-top: 14px; border-top: 1px solid var(--line); color: var(--muted); font-size: 13px; line-height: 1.6; }
.muted { margin: 0; color: var(--muted); font-size: 14px; }
.notice { display: grid; gap: 12px; justify-items: start; font-size: 14px; }
.notice p { margin: 0; }
@media (max-width: 1050px) { .integrations { grid-template-columns: minmax(0, 1fr); } }
@media (max-width: 560px) { .email-row { align-items: flex-start; flex-direction: column; } .remove { margin-left: 0; } }
</style>
