<script setup lang="ts">
import type { WorkflowRunDetail, WorkflowStepRun } from '~~/shared/types/workflows'
import { formatDateTime } from '~/utils/admin'
import { formatDuration } from '~/utils/agents'
import { refreshReasonLabel } from '~/utils/search-console'
import {
  canCancelWorkflowRun, canRetryWorkflowRun, defaultRunStepKey, describeWorkflowError, groupStepRuns,
  isWorkflowRunActive, OUTCOME_LABEL, pollDelay, runCostLabel,
} from '~/utils/workflows'

definePageMeta({ layout: 'admin' })

const route = useRoute()
const id = computed(() => String(route.params.id))
const api = useAdminApi()
const toast = useToast()

const { data, error, refresh } = await useAsyncData(
  () => `admin-workflow-run-${id.value}`,
  () => api.get<WorkflowRunDetail>(`/workflow-runs/${id.value}`),
  { server: false, default: () => null },
)
useHead({ title: computed(() => (data.value ? `Execução #${data.value.id}` : 'Execução do fluxo')) })

const narrow = useNarrowScreen()
const inlineOutputEl = ref<HTMLElement | null>(null)
const run = computed(() => data.value)
const stepRuns = computed<Record<string, WorkflowStepRun[]>>(() => groupStepRuns(run.value?.steps ?? []))
const workflowSteps = computed(() => run.value?.workflow_steps ?? [])
const selectedKey = ref<string | null>(null)
const selectedStep = computed(() => workflowSteps.value.find((s) => s.key === selectedKey.value) ?? null)
const selectedRuns = computed<WorkflowStepRun[]>(() => (selectedKey.value ? (stepRuns.value[selectedKey.value] ?? []) : []))
const runError = computed(() => describeWorkflowError(run.value?.error, run.value?.error_code))
const refreshInfo = computed(() => run.value?.refresh ?? null)
const refreshReason = computed(() => (refreshInfo.value ? refreshReasonLabel(refreshInfo.value.reason, refreshInfo.value.metrics) : ''))

// Abre já na etapa que interessa: a que falhou, senão a que está rodando.
let selectionInitialized = false
watch(
  run,
  (detail) => {
    if (!detail || selectionInitialized) return
    selectionInitialized = true
    const key = defaultRunStepKey(detail)
    selectedKey.value = key && detail.workflow_steps.some((s) => s.key === key) ? key : null
  },
  { immediate: true },
)

function selectStep(key: string) {
  selectedKey.value = key
  if (narrow.value) {
    nextTick(() => inlineOutputEl.value?.scrollIntoView?.({ block: 'start', behavior: 'smooth' }))
  }
}

const TRIGGER_LABEL: Record<string, string> = { manual: 'Manual', scheduled: 'Agendada', recurring: 'Recorrente' }

// ---------- Atualização automática com backoff ----------

const polling = ref(false)
let timer: ReturnType<typeof setTimeout> | null = null
let attempt = 0

function stopPolling() {
  if (timer) clearTimeout(timer)
  timer = null
  polling.value = false
}
function schedulePolling() {
  stopPolling()
  if (!import.meta.client || !run.value || !isWorkflowRunActive(run.value)) return
  polling.value = true
  timer = setTimeout(async () => {
    try {
      await refresh()
    } finally {
      attempt += 1
      schedulePolling()
    }
  }, pollDelay(attempt))
}

onMounted(schedulePolling)
watch(
  () => run.value?.status,
  (status) => {
    if (!status) return
    if (isWorkflowRunActive({ status })) {
      if (!timer) schedulePolling()
    } else {
      stopPolling()
    }
  },
)
onBeforeUnmount(stopPolling)

// ---------- Cancelar / repetir ----------

const action = ref<'cancel' | 'retry' | null>(null)
const askOpen = computed({ get: () => action.value !== null, set: (v: boolean) => { if (!v) action.value = null } })
const acting = ref(false)

async function runAction() {
  if (!action.value) return
  const kind = action.value
  acting.value = true
  try {
    const updated = await api.post<WorkflowRunDetail>(`/workflow-runs/${id.value}/${kind}`)
    data.value = updated
    action.value = null
    attempt = 0
    toast.success(kind === 'cancel' ? 'Execução cancelada' : 'Execução reenviada para a fila')
    schedulePolling()
  } catch (e) {
    toast.error((e as AdminApiError).message)
    action.value = null
    refresh()
  } finally {
    acting.value = false
  }
}
</script>

<template>
  <div>
    <AdminPageHeader
      :title="run ? `Execução #${run.id}` : 'Execução do fluxo'"
      :subtitle="run ? `${run.workflow.name} · ${TRIGGER_LABEL[run.trigger] ?? run.trigger}` : 'Detalhe da execução do fluxo.'"
    >
      <template #actions>
        <NuxtLink v-if="run" :to="`/admin/fluxos/${run.workflow.id}`" class="btn btn-ghost btn-sm"><AppIcon name="arrow-left" :size="16" /> Fluxo</NuxtLink>
        <NuxtLink to="/admin/fluxos/execucoes" class="btn btn-ghost btn-sm"><AppIcon name="activity" :size="16" /> Execuções</NuxtLink>
        <button v-if="run && canCancelWorkflowRun(run)" type="button" class="btn btn-ghost btn-sm" @click="action = 'cancel'"><AppIcon name="ban" :size="14" /> Cancelar</button>
        <button v-if="run && canRetryWorkflowRun(run)" type="button" class="btn btn-sm" @click="action = 'retry'"><AppIcon name="refresh-cw" :size="14" /> Tentar de novo</button>
      </template>
    </AdminPageHeader>

    <div v-if="error && !data" class="notice" role="alert">
      <p>Não foi possível carregar a execução. {{ error.message }}</p>
      <button type="button" class="btn btn-ghost btn-sm" @click="refresh()">Tentar de novo</button>
    </div>
    <p v-else-if="!run" class="muted">Carregando…</p>

    <template v-else>
      <div class="summary">
        <AdminStatusBadge :status="run.status" />
        <span v-if="run.outcome" class="outcome">{{ OUTCOME_LABEL[run.outcome] ?? run.outcome }}</span>
        <span v-if="run.final_score !== null && run.final_score !== undefined" class="outcome">nota final {{ run.final_score }}</span>
        <span v-if="run.cost_usd != null" class="outcome cost" data-testid="run-cost">{{ runCostLabel(run.cost_usd, run.cost_partial) }}</span>
        <span v-if="polling" class="live" role="status"><span class="pulse" aria-hidden="true" /> Atualizando automaticamente</span>
        <NuxtLink v-if="run.status === 'waiting'" :to="`/admin/revisao?run=${run.id}`" class="btn btn-sm review-now"><AppIcon name="user-check" :size="14" /> Revisar agora</NuxtLink>
        <NuxtLink v-if="run.article" :to="`/admin/artigos/${run.article.slug}`" class="article-link"><AppIcon name="file-text" :size="15" /> {{ run.article.title }}</NuxtLink>
      </div>

      <AdminCard title="Resumo" class="facts-card">
        <dl class="facts">
          <dt>Fluxo</dt><dd><NuxtLink :to="`/admin/fluxos/${run.workflow.id}`" class="link">{{ run.workflow.name }}</NuxtLink></dd>
          <dt>Tema</dt><dd>{{ run.topic || '-' }}</dd>
          <template v-if="run.target_article">
            <dt>Artigo alvo</dt>
            <dd data-testid="refresh-target"><NuxtLink :to="`/admin/artigos/${run.target_article.slug}`" class="link">{{ run.target_article.title }}</NuxtLink></dd>
          </template>
          <template v-if="refreshReason"><dt>Motivo</dt><dd data-testid="refresh-reason">{{ refreshReason }}</dd></template>
          <dt>Origem</dt><dd>{{ TRIGGER_LABEL[run.trigger] ?? run.trigger }}</dd>
          <dt>Status</dt><dd><AdminStatusBadge :status="run.status" /></dd>
          <dt>Resultado</dt><dd>{{ run.outcome ? OUTCOME_LABEL[run.outcome] ?? run.outcome : '-' }}</dd>
          <template v-if="run.scheduled_for"><dt>Agendada para</dt><dd>{{ formatDateTime(run.scheduled_for) }}</dd></template>
          <dt>Criada</dt><dd>{{ formatDateTime(run.created_at) }}</dd>
          <dt>Início</dt><dd>{{ formatDateTime(run.started_at) || '-' }}</dd>
          <dt>Fim</dt><dd>{{ formatDateTime(run.finished_at) || '-' }}</dd>
          <dt>Duração</dt><dd>{{ formatDuration(run.started_at, run.finished_at) || '-' }}</dd>
          <dt>Tokens</dt><dd>{{ run.input_tokens ?? 0 }} entrada / {{ run.output_tokens ?? 0 }} saída</dd>
          <dt>Artigo</dt>
          <dd>
            <NuxtLink v-if="run.article" :to="`/admin/artigos/${run.article.slug}`" class="link">{{ run.article.title }}</NuxtLink>
            <template v-else>-</template>
          </dd>
          <template v-if="run.created_by?.name"><dt>Criada por</dt><dd>{{ run.created_by.name }}</dd></template>
        </dl>
        <div v-if="run.error || run.error_code" class="errbox">
          <strong>Erro</strong>
          <p class="errmessage" data-testid="run-error">{{ runError?.message }}</p>
          <NuxtLink v-if="runError?.link" :to="runError.link.href" class="error-link">{{ runError.link.label }}</NuxtLink>
          <details v-if="run.error" class="tech">
            <summary>Detalhes técnicos</summary>
            <pre>{{ run.error }}</pre>
          </details>
        </div>
      </AdminCard>

      <div class="layout" :class="{ withDetail: !!selectedStep }">
        <section class="flow-panel" aria-label="Diagrama da execução">
          <h2 class="panel-title">Etapas</h2>
          <p class="hint">Clique em uma etapa para ver as notas, as versões do artigo, a capa e a revisão.</p>
          <AdminWorkflowDiagram
            :steps="workflowSteps"
            mode="read"
            :selected-key="selectedKey"
            :step-runs="stepRuns"
            :run-status="run.status"
            :current-step="run.current_step"
            @select="selectStep"
          >
            <template #step-after="{ step }">
              <div v-if="narrow && selectedKey === step.key && selectedStep" ref="inlineOutputEl" class="inline-output">
                <AdminRunStepPanel :step="selectedStep" :runs="selectedRuns" :run-id="run.id" @close="selectedKey = null" />
              </div>
            </template>
          </AdminWorkflowDiagram>
        </section>

        <aside v-if="!narrow && selectedStep" class="output" aria-label="Saída da etapa">
          <AdminRunStepPanel :step="selectedStep" :runs="selectedRuns" :run-id="run.id" @close="selectedKey = null" />
        </aside>
        <p v-else-if="!narrow" class="hint no-detail">Selecione uma etapa para ver a saída.</p>
      </div>
    </template>

    <AdminConfirmDialog
      v-model:open="askOpen"
      :title="action === 'cancel' ? 'Cancelar esta execução?' : 'Tentar esta execução de novo?'"
      :confirm-label="action === 'cancel' ? 'Cancelar execução' : 'Tentar de novo'"
      :destructive="action === 'cancel'"
      :loading="acting"
      @confirm="runAction"
    >
      <template v-if="action === 'cancel'">A execução sai da fila e nenhuma etapa será executada.</template>
      <template v-else>A execução recomeça da etapa que falhou, reaproveitando o que já foi gerado, e pode gastar créditos das chaves de API.</template>
    </AdminConfirmDialog>
  </div>
</template>

<style scoped>
.summary { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; margin-bottom: 16px; }
.outcome { padding: 3px 10px; border-radius: 999px; background: #eceeea; color: #4a524c; font-size: 12px; font-weight: 650; }
.cost { background: var(--mint); color: var(--forest); }
.live { display: inline-flex; align-items: center; gap: 8px; font-size: 13px; color: var(--muted); }
.pulse { width: 8px; height: 8px; border-radius: 50%; background: #2e9e5b; animation: pulse 1.4s ease-in-out infinite; }
@keyframes pulse { 50% { opacity: 0.3; } }
@media (prefers-reduced-motion: reduce) { .pulse { animation: none; } }
.article-link { display: inline-flex; align-items: center; gap: 6px; color: var(--forest); font-size: 13px; font-weight: 600; }
.article-link:hover { text-decoration: underline; }
.facts-card { margin-bottom: 20px; }
.facts { display: grid; grid-template-columns: auto 1fr; gap: 8px 14px; margin: 0; font-size: 14px; }
.facts dt { color: var(--muted); }
.facts dd { margin: 0; word-break: break-word; }
.link { color: var(--forest); font-weight: 600; }
.link:hover { text-decoration: underline; }
.errbox { display: grid; gap: 6px; margin-top: 16px; }
.errbox strong { font-size: 13px; }
.errmessage { margin: 0; padding: 10px 12px; border-radius: 8px; background: var(--a-danger-bg); color: var(--a-danger); font-size: 13px; font-weight: 600; }
.error-link { justify-self: start; color: var(--forest); font-size: 12.5px; font-weight: 700; text-decoration: underline; }
.tech { font-size: 11.5px; color: var(--muted); }
.tech summary { cursor: pointer; }
.tech pre { margin: 6px 0 0; padding: 10px; max-height: 220px; overflow: auto; border-radius: 8px; background: #f6f7f5; color: #5c120b; font-family: ui-monospace, monospace; font-size: 11.5px; white-space: pre-wrap; word-break: break-word; }
.layout { display: grid; gap: 20px; align-items: start; }
.layout.withDetail { grid-template-columns: minmax(0, 1fr) minmax(320px, 440px); }
.flow-panel { min-width: 0; padding: 18px; border: 1px solid var(--line); border-radius: var(--radius); background: var(--white); }
.panel-title { margin: 0 0 4px; font-size: 16px; font-weight: 650; }
.hint { margin: 0 0 14px; font-size: 13px; color: var(--muted); }
.no-detail { padding: 18px; border: 1px dashed #c9d0ca; border-radius: var(--radius); text-align: center; }
.output { position: sticky; top: 16px; min-width: 0; padding: 18px; border: 1px solid var(--line); border-radius: var(--radius); background: var(--white); max-height: calc(100vh - 40px); overflow: auto; }
.inline-output { margin-top: 10px; padding: 16px; border: 1px solid var(--line); border-radius: var(--radius); background: var(--white); }
.muted { margin: 0; color: var(--muted); font-size: 14px; }
.notice { display: flex; flex-direction: column; align-items: flex-start; gap: 10px; padding: 14px 18px; border-radius: var(--radius); background: var(--white); border: 1px solid var(--line); }
.notice p { margin: 0; }
@media (max-width: 1100px) {
  .layout.withDetail { grid-template-columns: minmax(0, 1fr); }
  .output { position: static; max-height: none; }
}
</style>
