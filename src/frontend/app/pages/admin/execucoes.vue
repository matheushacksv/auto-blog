<script setup lang="ts">
import type { AdminPage, JobStatus } from '~~/shared/types/admin'
import type { Agent, Execution, Job } from '~~/shared/types/agents'
import type { AdminColumn } from '~/components/admin/AdminDataTable.vue'
import { formatDateTime } from '~/utils/admin'
import { formatUsd } from '~/utils/workflows'
import { canCancelJob, canRetryJob, formatDuration, isExecutionActive, isJobActive, sourcePath, TRIGGER_LABEL } from '~/utils/agents'

definePageMeta({ layout: 'admin' })
useHead({ title: 'Execuções' })

const PAGE_SIZE = 20
const POLL_MS = 5000

const api = useAdminApi()
const route = useRoute()
const router = useRouter()
const toast = useToast()

// ---------- Filtros na URL (?type=&status=&agent_id=&page=&job=) ----------

const one = (v: unknown) => (Array.isArray(v) ? v[0] : v) as string | undefined
const type = computed(() => (['workflow', 'agent'].includes(one(route.query.type) ?? '') ? one(route.query.type)! : ''))
const status = computed(() => one(route.query.status) ?? '')
const agentId = computed(() => one(route.query.agent_id) ?? '')
const page = computed(() => Math.max(1, Number(one(route.query.page)) || 1))
const jobId = computed(() => one(route.query.job) ?? '')

function setQuery(patch: Record<string, string | number | null>) {
  const q: Record<string, string> = {}
  for (const [k, v] of Object.entries({ ...route.query, ...patch })) {
    const val = one(v)
    if (val !== undefined && val !== null && val !== '' && !(k === 'page' && val === '1')) q[k] = String(val)
  }
  return router.push({ path: route.path, query: q })
}
// Mudar filtro volta para a página 1.
const onType = (v: string | number | null) => setQuery({ type: v === null ? null : String(v), agent_id: v === 'agent' ? agentId.value : null, page: null })
const onStatus = (v: string | number | null) => setQuery({ status: v === null ? null : String(v), page: null })
const onAgent = (v: string | number | null) => setQuery({ agent_id: v === null ? null : String(v), page: null })
const openJob = (id: number | null) => setQuery({ job: id === null ? null : id })

const TYPE_OPTIONS = [
  { value: 'workflow', label: 'Fluxos' },
  { value: 'agent', label: 'Agentes' },
]
const STATUS_OPTIONS: { value: JobStatus; label: string }[] = [
  { value: 'pending', label: 'Na fila' },
  { value: 'running', label: 'Em execução' },
  { value: 'waiting', label: 'Aguardando aprovação' },
  { value: 'succeeded', label: 'Concluídas' },
  { value: 'failed', label: 'Falharam' },
  { value: 'cancelled', label: 'Canceladas' },
]

const { data: agents } = await useAsyncData('admin-jobs-agents', () => api.get<Agent[]>('/agents'), { server: false, default: () => [] as Agent[] })
const agentOptions = computed(() => (agents.value ?? []).map((a) => ({ value: String(a.id), label: a.name })))

const { data, status: loadStatus, error, refresh } = await useAsyncData(
  'admin-executions',
  () => api.get<AdminPage<Execution>>('/executions', { query: { type: type.value, status: status.value, agent_id: agentId.value, page: page.value } }),
  { server: false, default: () => null, watch: [type, status, agentId, page] },
)
const items = computed(() => data.value?.items ?? [])
const totalPages = computed(() => Math.max(1, Math.ceil((data.value?.count ?? 0) / PAGE_SIZE)))

// ---------- Detalhe (?job=) ----------

const fetched = ref<Job | null>(null)
const detail = computed(() => (fetched.value && String(fetched.value.id) === jobId.value ? fetched.value : null))
const detailError = ref('')

async function loadDetail() {
  // A lista mistura tipos: o detalhe do job vem sempre de /jobs/{id}.
  if (!jobId.value) return
  try {
    fetched.value = await api.get<Job>(`/jobs/${jobId.value}`)
    detailError.value = ''
  } catch (e) {
    fetched.value = null
    detailError.value = (e as AdminApiError).message
  }
}
watch(jobId, loadDetail, { immediate: true })

// ---------- Atualização automática ----------

const hasActive = computed(() => items.value.some(isExecutionActive) || (!!detail.value && isJobActive(detail.value)))
let timer: ReturnType<typeof setInterval> | null = null
const polling = ref(false) // reativo só para o indicador na tela

async function tick() {
  // Aba escondida não consulta: economiza a API e a bateria.
  if (document.visibilityState === 'hidden') return
  await refresh()
  if (fetched.value && isJobActive(fetched.value)) await loadDetail()
}
function stop() {
  if (timer) clearInterval(timer)
  timer = null
  polling.value = false
}
function onVisible() {
  if (document.visibilityState === 'visible' && timer) tick() // volta à aba: atualiza já, sem esperar 5s
}
watch(
  hasActive,
  (active) => {
    if (!import.meta.client) return
    if (active && !timer) { timer = setInterval(tick, POLL_MS); polling.value = true }
    else if (!active) stop() // nada em andamento: para de consultar
  },
  { immediate: true },
)
onMounted(() => document.addEventListener('visibilitychange', onVisible))
onBeforeUnmount(() => {
  stop()
  document.removeEventListener('visibilitychange', onVisible)
})

// ---------- Ações ----------

const onRow = (r: Execution) => (r.type === 'workflow' ? navigateTo(r.url) : openJob(r.id))
const rowKey = (r: Execution) => `${r.type}-${r.id}`

const confirming = ref<{ job: Pick<Job, 'id'>; kind: 'cancel' | 'retry' } | null>(null)
const askOpen = computed({ get: () => !!confirming.value, set: (v: boolean) => { if (!v) confirming.value = null } })
const acting = ref(false)

async function runAction() {
  if (!confirming.value) return
  const { job, kind } = confirming.value
  acting.value = true
  try {
    const updated = await api.post<Job>(`/jobs/${job.id}/${kind}`)
    if (fetched.value?.id === updated.id) fetched.value = updated
    toast.success(kind === 'cancel' ? 'Execução cancelada' : 'Execução reenviada para a fila')
    confirming.value = null
    await Promise.all([refresh(), loadDetail()])
  } catch (e) {
    toast.error((e as AdminApiError).message)
    confirming.value = null
    await refresh()
  } finally {
    acting.value = false
  }
}

async function copyError(text: string) {
  try {
    await navigator.clipboard.writeText(text)
    toast.success('Erro copiado')
  } catch {
    toast.error('Não foi possível copiar')
  }
}

const columns: AdminColumn[] = [
  { key: 'created_at', label: 'Criada em' },
  { key: 'type', label: 'Tipo' },
  { key: 'source', label: 'Origem' },
  { key: 'topic', label: 'Tema' },
  { key: 'status', label: 'Status' },
  { key: 'tokens', label: 'Tokens (entrada / saída)', align: 'right' },
  { key: 'cost', label: 'Custo', align: 'right' },
  { key: 'duration', label: 'Duração' },
  { key: 'article', label: 'Artigo' },
]
// O backend devolve 0 (não null) antes de a execução começar: mostra traço em vez de "0 / 0".
const fmt = (n: number | null, j?: Pick<Job, 'started_at'>) => (n === null || (n === 0 && j && !j.started_at) ? '-' : n.toLocaleString('pt-BR'))
</script>

<template>
  <div>
    <AdminPageHeader title="Execuções" subtitle="Histórico de tudo que fluxos e agentes executaram, com status, custo em tokens e erros.">
      <div class="filters">
        <AdminField label="Tipo">
          <AdminSelect :model-value="type || null" :options="TYPE_OPTIONS" placeholder="Todos" @update:model-value="onType" />
        </AdminField>
        <AdminField label="Status">
          <AdminSelect :model-value="status || null" :options="STATUS_OPTIONS" placeholder="Todos" @update:model-value="onStatus" />
        </AdminField>
        <AdminField v-if="type === 'agent'" label="Agente">
          <AdminSelect :model-value="agentId || null" :options="agentOptions" placeholder="Todos" @update:model-value="onAgent" />
        </AdminField>
        <span v-if="polling" class="live" role="status"><span class="pulse" aria-hidden="true" /> Atualizando a cada 5 s</span>
      </div>
    </AdminPageHeader>

    <div v-if="error && !data" class="notice" role="alert">
      <p>Não foi possível carregar as execuções. {{ error.message }}</p>
      <button type="button" class="btn btn-ghost btn-sm" @click="refresh()">Tentar de novo</button>
    </div>

    <div v-else class="layout" :class="{ withDetail: !!jobId }">
      <div class="main">
        <AdminDataTable
          :columns="columns"
          :rows="items"
          :loading="loadStatus === 'pending' && !data"
          clickable
          :row-key="rowKey"
          caption="Execuções de fluxos e agentes"
          @row-click="onRow"
        >
          <template #cell-created_at="{ row }">
            {{ formatDateTime(row.created_at) }}
            <small v-if="row.scheduled_for" class="sub">para {{ formatDateTime(row.scheduled_for) }}</small>
          </template>
          <template #cell-type="{ row }"><AdminExecutionTypeChip :type="row.type" /></template>
          <template #cell-source="{ row }">
            <NuxtLink :to="sourcePath(row)" class="link cell-source" @click.stop>{{ row.source_name }}</NuxtLink>
          </template>
          <template #cell-topic="{ row }"><span class="cell-topic">{{ row.topic || '-' }}</span></template>
          <template #cell-status="{ row }">
            <AdminStatusBadge :status="row.status" />
            <small v-if="row.type === 'workflow' && row.current_step && (row.status === 'running' || row.status === 'waiting')" class="sub" data-testid="step">Etapa: {{ row.current_step }}</small>
          </template>
          <template #cell-cost="{ row }"><span class="num">{{ row.cost_usd ? formatUsd(row.cost_usd) : '-' }}</span></template>
          <template #cell-tokens="{ row }"><span class="num">{{ fmt(row.input_tokens, row) }} / {{ fmt(row.output_tokens, row) }}</span></template>
          <template #cell-duration="{ row }">{{ formatDuration(row.started_at, row.finished_at) || '-' }}</template>
          <template #cell-article="{ row }">
            <NuxtLink v-if="row.article" :to="`/admin/artigos/${row.article.slug}`" class="link cell-article" @click.stop>{{ row.article.title }}</NuxtLink>
            <span v-else class="muted">-</span>
          </template>
          <template #actions="{ row }">
            <template v-if="row.type === 'agent'">
              <button v-if="canCancelJob(row)" type="button" class="btn btn-ghost btn-sm" @click="confirming = { job: row, kind: 'cancel' }"><AppIcon name="ban" :size="14" /> Cancelar</button>
              <button v-else-if="canRetryJob(row)" type="button" class="btn btn-ghost btn-sm" @click="confirming = { job: row, kind: 'retry' }"><AppIcon name="refresh-cw" :size="14" /> Tentar de novo</button>
            </template>
          </template>
          <template #empty>
            <AdminEmptyState title="Nenhuma execução" :description="type || status || agentId ? 'Nada com estes filtros.' : 'As execuções aparecem aqui quando um fluxo ou agente rodar.'" icon="activity" />
          </template>
        </AdminDataTable>
        <AdminPagination :page="page" :total-pages="totalPages" :total="data?.count" @update:page="(p) => setQuery({ page: p })" />
      </div>

      <aside v-if="jobId" class="detail" aria-label="Detalhe da execução">
        <AdminCard :title="`Execução #${jobId}`">
          <template #actions><button type="button" class="btn btn-ghost btn-sm" aria-label="Fechar detalhe" @click="openJob(null)"><AppIcon name="x" :size="14" /></button></template>
          <p v-if="detailError" class="err" role="alert">{{ detailError }}</p>
          <p v-else-if="!detail" class="muted">Carregando…</p>
          <template v-else>
            <dl class="facts">
              <dt>Status</dt><dd><AdminStatusBadge :status="detail.status" /></dd>
              <dt>Agente</dt><dd><NuxtLink :to="`/admin/agentes/${detail.agent_id}`" class="link">{{ detail.agent_name }}</NuxtLink></dd>
              <dt>Tema</dt><dd>{{ detail.topic || '-' }}</dd>
              <dt>Origem</dt><dd>{{ TRIGGER_LABEL[detail.trigger] ?? detail.trigger }}</dd>
              <dt>Modelo</dt><dd class="mono">{{ detail.model_used || '-' }}</dd>
              <dt>Tentativas</dt><dd>{{ detail.attempts }}</dd>
              <dt>Tokens</dt><dd>{{ fmt(detail.input_tokens, detail) }} entrada / {{ fmt(detail.output_tokens, detail) }} saída</dd>
              <dt>Criada</dt><dd>{{ formatDateTime(detail.created_at) }}</dd>
              <template v-if="detail.scheduled_for"><dt>Agendada para</dt><dd>{{ formatDateTime(detail.scheduled_for) }}</dd></template>
              <template v-if="detail.publish_at"><dt>Publica em</dt><dd>{{ formatDateTime(detail.publish_at) }}</dd></template>
              <dt>Início</dt><dd>{{ formatDateTime(detail.started_at) || '-' }}</dd>
              <dt>Fim</dt><dd>{{ formatDateTime(detail.finished_at) || '-' }}</dd>
              <dt>Duração</dt><dd>{{ formatDuration(detail.started_at, detail.finished_at) || '-' }}</dd>
              <dt>Artigo</dt>
              <dd>
                <NuxtLink v-if="detail.article" :to="`/admin/artigos/${detail.article.slug}`" class="link">{{ detail.article.title }}</NuxtLink>
                <template v-else>-</template>
              </dd>
              <template v-if="detail.created_by?.name"><dt>Criada por</dt><dd>{{ detail.created_by.name }}</dd></template>
            </dl>
            <div v-if="detail.error" class="errbox">
              <div class="errhead">
                <strong>Erro</strong>
                <button type="button" class="btn btn-ghost btn-sm" @click="copyError(detail.error)"><AppIcon name="copy" :size="14" /> Copiar</button>
              </div>
              <pre class="errtext" data-testid="job-error">{{ detail.error }}</pre>
            </div>
            <div class="dacts">
              <button v-if="canCancelJob(detail)" type="button" class="btn btn-ghost btn-sm" @click="confirming = { job: detail, kind: 'cancel' }">Cancelar execução</button>
              <button v-if="canRetryJob(detail)" type="button" class="btn btn-sm" @click="confirming = { job: detail, kind: 'retry' }">Tentar de novo</button>
            </div>
          </template>
        </AdminCard>
      </aside>
    </div>

    <AdminConfirmDialog
      v-model:open="askOpen"
      :title="confirming?.kind === 'cancel' ? 'Cancelar esta execução?' : 'Tentar esta execução de novo?'"
      :confirm-label="confirming?.kind === 'cancel' ? 'Cancelar execução' : 'Tentar de novo'"
      :destructive="confirming?.kind === 'cancel'"
      :loading="acting"
      @confirm="runAction"
    >
      <template v-if="confirming?.kind === 'cancel'">A execução sai da fila e nenhum artigo será gerado.</template>
      <template v-else>A execução volta para a fila e gasta créditos da chave de API de novo.</template>
    </AdminConfirmDialog>
  </div>
</template>

<style scoped>
.filters { display: flex; flex-wrap: wrap; gap: 16px; align-items: end; margin-top: 16px; }
.filters :deep(.field) { min-width: 200px; }
.live { display: inline-flex; align-items: center; gap: 8px; padding-bottom: 12px; font-size: 13px; color: var(--muted); }
.pulse { width: 8px; height: 8px; border-radius: 50%; background: #2e9e5b; animation: pulse 1.4s ease-in-out infinite; }
@keyframes pulse { 50% { opacity: 0.3; } }
@media (prefers-reduced-motion: reduce) { .pulse { animation: none; } }
.layout { display: grid; grid-template-columns: minmax(0, 1fr); gap: 20px; align-items: start; }
.main { min-width: 0; }
@media (max-width: 900px) {
  .cell-source { display: inline-block; min-width: 130px; }
  .cell-topic { display: inline-block; min-width: 170px; }
  .cell-article { display: inline-block; min-width: 190px; }
}
.layout.withDetail { grid-template-columns: minmax(0, 1fr) 380px; }
.sub { display: block; font-size: 12px; color: var(--muted); }
.link { overflow-wrap: anywhere; color: var(--forest); font-weight: 600; }
.link:hover { text-decoration: underline; }
.num { font-variant-numeric: tabular-nums; white-space: nowrap; }
.muted { color: var(--muted); }
.err { color: var(--a-danger); font-weight: 600; }
.facts { display: grid; grid-template-columns: auto 1fr; gap: 8px 14px; margin: 0; font-size: 14px; }
.facts dt { color: var(--muted); }
.facts dd { margin: 0; word-break: break-word; }
.mono { font-family: ui-monospace, monospace; font-size: 13px; }
.errbox { margin-top: 16px; }
.errhead { display: flex; align-items: center; justify-content: space-between; margin-bottom: 6px; }
.errtext { margin: 0; padding: 12px; max-height: 260px; overflow: auto; border-radius: var(--a-radius); background: var(--a-danger-bg); color: #5c120b; font-family: ui-monospace, monospace; font-size: 12px; white-space: pre-wrap; word-break: break-word; }
.dacts { display: flex; gap: 10px; margin-top: 16px; flex-wrap: wrap; }
.notice { display: flex; align-items: center; gap: 12px; padding: 14px 18px; border-radius: var(--radius); background: var(--white); border: 1px solid var(--line); }
@media (max-width: 600px) { .filters { gap: 12px; } .filters :deep(.field) { min-width: 0; flex: 1 1 100%; } .live { padding-bottom: 0; } }
@media (max-width: 1200px) { .layout.withDetail { grid-template-columns: minmax(0, 1fr); } }
</style>
