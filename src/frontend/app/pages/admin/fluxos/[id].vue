<script setup lang="ts">
import type { AdminPage } from '~~/shared/types/admin'
import type { Agent, AgentCategory } from '~~/shared/types/agents'
import type { WorkflowDetail, WorkflowRunListItem, WorkflowStepKind } from '~~/shared/types/workflows'
import type { AdminColumn } from '~/components/admin/AdminDataTable.vue'
import { formatDateTime } from '~/utils/admin'
import { OUTCOME_LABEL } from '~/utils/workflows'

definePageMeta({ layout: 'admin' })

const route = useRoute()
const router = useRouter()
const id = computed(() => String(route.params.id))
const api = useAdminApi()
const toast = useToast()

const { data, error, refresh } = await useAsyncData(
  () => `admin-workflow-${id.value}`,
  async () => {
    const [workflow, agents, categories, kinds] = await Promise.all([
      api.get<WorkflowDetail>(`/workflows/${id.value}`),
      api.get<Agent[]>('/agents'),
      api.get<AgentCategory[]>('/categories'),
      api.get<WorkflowStepKind[]>('/workflows/step-kinds'),
    ])
    return { workflow, agents, categories, kinds }
  },
  { server: false, default: () => null },
)
useHead({ title: computed(() => data.value?.workflow.name ?? 'Fluxo') })

type Tab = 'editor' | 'execucoes'
const tab = computed<Tab>(() => (one(route.query.tab) === 'execucoes' ? 'execucoes' : 'editor'))
function one(v: unknown): string | undefined {
  return Array.isArray(v) ? (v[0] as string | undefined) : (v as string | undefined)
}
function setTab(next: Tab) {
  router.push({ path: route.path, query: next === 'editor' ? {} : { tab: next } })
}

const runs = useAsyncData(
  () => `admin-workflow-runs-${id.value}`,
  () => api.get<AdminPage<WorkflowRunListItem>>('/workflow-runs', { query: { workflow_id: id.value } }),
  { server: false, default: () => null },
)
watch(tab, (t) => { if (t === 'execucoes') runs.refresh() })

const runColumns: AdminColumn[] = [
  { key: 'created_at', label: 'Criada em' },
  { key: 'trigger', label: 'Origem' },
  { key: 'topic', label: 'Tema' },
  { key: 'status', label: 'Status' },
  { key: 'outcome', label: 'Resultado' },
  { key: 'article', label: 'Artigo' },
]

const runOpen = ref(false)
const created = ref<WorkflowRunListItem | null>(null)
function onCreated(run: WorkflowRunListItem) {
  created.value = run
  toast.success('Execução criada')
  runs.refresh()
  refresh()
}

const runDialogWorkflow = computed(() => {
  const w = data.value?.workflow
  return w ? { id: w.id, name: w.name, topics: w.topics, is_active: w.is_active } : null
})

const TRIGGER_LABEL: Record<string, string> = { manual: 'Manual', scheduled: 'Agendada', recurring: 'Recorrente' }
</script>

<template>
  <div>
    <AdminPageHeader :title="data?.workflow.name ?? 'Fluxo'" subtitle="Editor visual das etapas e histórico de execuções.">
      <template #actions>
        <NuxtLink to="/admin/fluxos" class="btn btn-ghost btn-sm"><AppIcon name="arrow-left" :size="16" /> Fluxos</NuxtLink>
        <button v-if="data" type="button" class="btn btn-sm" @click="runOpen = true"><AppIcon name="play" :size="14" /> Executar agora</button>
      </template>
    </AdminPageHeader>

    <div v-if="error && !data" class="notice" role="alert">
      <p>Não foi possível carregar o fluxo. {{ error.message }}</p>
      <button type="button" class="btn btn-ghost btn-sm" @click="refresh()">Tentar de novo</button>
    </div>
    <p v-else-if="!data" class="muted">Carregando…</p>

    <template v-else>
      <AdminBreakerBanner kind="workflows" :id="data.workflow.id" :item="data.workflow" label="o fluxo" @resumed="refresh()" />
      <AdminBreakerBadge v-if="!data.workflow.paused_at" :item="data.workflow" class="recent" />
      <div class="tabs" role="tablist" aria-label="Seções do fluxo">
        <button type="button" role="tab" :aria-selected="tab === 'editor'" :class="{ on: tab === 'editor' }" @click="setTab('editor')">Editor</button>
        <button type="button" role="tab" :aria-selected="tab === 'execucoes'" :class="{ on: tab === 'execucoes' }" @click="setTab('execucoes')">
          Execuções <span class="badge">{{ runs.data.value?.count ?? 0 }}</span>
        </button>
      </div>

      <p v-if="created" class="notice ok" role="status">
        Execução #{{ created.id }} criada.
        <NuxtLink :to="`/admin/fluxos/execucoes/${created.id}`">Ver execução</NuxtLink>
      </p>

      <div v-show="tab === 'editor'" role="tabpanel" aria-label="Editor do fluxo">
        <AdminWorkflowForm
          :workflow="data.workflow"
          :agents="data.agents"
          :categories="data.categories"
          :step-kinds="data.kinds"
          @saved="refresh()"
        />
      </div>

      <div v-show="tab === 'execucoes'" role="tabpanel" aria-label="Execuções do fluxo">
        <div class="runs-head">
          <p class="hint">Execuções usam o fluxo como ele estava no momento em que começaram.</p>
          <button type="button" class="btn btn-ghost btn-sm" :disabled="runs.status.value === 'pending'" @click="runs.refresh()"><AppIcon name="refresh-cw" :size="14" /> Atualizar</button>
        </div>
        <AdminDataTable
          :columns="runColumns"
          :rows="runs.data.value?.items ?? []"
          :loading="runs.status.value === 'pending' && !runs.data.value"
          clickable
          caption="Execuções do fluxo"
          @row-click="(r) => navigateTo(`/admin/fluxos/execucoes/${r.id}`)"
        >
          <template #cell-created_at="{ row }">
            {{ formatDateTime(row.created_at) }}
            <small v-if="row.scheduled_for" class="sub">para {{ formatDateTime(row.scheduled_for) }}</small>
          </template>
          <template #cell-trigger="{ row }">{{ TRIGGER_LABEL[row.trigger] ?? row.trigger }}</template>
          <template #cell-topic="{ row }">{{ row.topic || '-' }}</template>
          <template #cell-status="{ row }"><AdminStatusBadge :status="row.status" /></template>
          <template #cell-outcome="{ row }">{{ row.outcome ? OUTCOME_LABEL[row.outcome] ?? row.outcome : '-' }}</template>
          <template #cell-article="{ row }">
            <NuxtLink v-if="row.article" :to="`/admin/artigos/${row.article.slug}`" class="link" @click.stop>{{ row.article.title }}</NuxtLink>
            <span v-else class="muted">-</span>
          </template>
          <template #empty><AdminEmptyState title="Nenhuma execução ainda" description="Use Executar agora para rodar o fluxo pela primeira vez." icon="activity" /></template>
        </AdminDataTable>
      </div>

      <AdminRunWorkflowDialog v-if="runDialogWorkflow" v-model:open="runOpen" :workflow="runDialogWorkflow" @created="onCreated" />
    </template>
  </div>
</template>

<style scoped>
.tabs { display: flex; gap: 6px; margin-bottom: 20px; border-bottom: 1px solid var(--line); }
.tabs button { padding: 10px 14px; border: 0; border-bottom: 2px solid transparent; background: transparent; color: var(--muted); font: inherit; font-weight: 650; }
.tabs button:hover { color: var(--ink); }
.tabs button.on { border-bottom-color: var(--green); color: var(--ink); }
.badge { display: inline-block; min-width: 20px; margin-left: 4px; padding: 0 6px; border-radius: 999px; background: #eceeea; color: var(--muted); font-size: 11px; line-height: 20px; text-align: center; }
.notice { display: flex; align-items: center; gap: 12px; margin-bottom: 20px; padding: 14px 18px; border-radius: var(--radius); background: var(--white); border: 1px solid var(--line); }
.notice.ok { background: #e1f3e6; border-color: #b7dcc2; color: #17653a; }
.notice.ok a { font-weight: 700; text-decoration: underline; }
.runs-head { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; margin-bottom: 12px; }
.hint { margin: 0; font-size: 13px; color: var(--muted); }
.sub { display: block; font-size: 12px; color: var(--muted); }
.link { color: var(--forest); font-weight: 600; }
.link:hover { text-decoration: underline; }
.recent { margin-bottom: 12px; }
.muted { color: var(--muted); }
</style>
