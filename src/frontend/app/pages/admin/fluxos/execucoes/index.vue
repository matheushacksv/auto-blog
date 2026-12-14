<script setup lang="ts">
import type { AdminPage } from '~~/shared/types/admin'
import type { WorkflowListItem, WorkflowRunListItem, WorkflowRunStatus } from '~~/shared/types/workflows'
import type { AdminColumn } from '~/components/admin/AdminDataTable.vue'
import { formatDateTime } from '~/utils/admin'
import { OUTCOME_LABEL } from '~/utils/workflows'

definePageMeta({ layout: 'admin' })
useHead({ title: 'Execuções dos fluxos' })

const PAGE_SIZE = 20
const api = useAdminApi()
const route = useRoute()
const router = useRouter()

const one = (v: unknown) => (Array.isArray(v) ? v[0] : v) as string | undefined
const status = computed(() => one(route.query.status) ?? '')
const workflowId = computed(() => one(route.query.workflow_id) ?? '')
const page = computed(() => Math.max(1, Number(one(route.query.page)) || 1))

function setQuery(patch: Record<string, string | number | null>) {
  const q: Record<string, string> = {}
  for (const [k, v] of Object.entries({ ...route.query, ...patch })) {
    const val = one(v)
    if (val !== undefined && val !== null && val !== '' && !(k === 'page' && val === '1')) q[k] = String(val)
  }
  return router.push({ path: route.path, query: q })
}
const onStatus = (v: string | number | null) => setQuery({ status: v === null ? null : String(v), page: null })
const onWorkflow = (v: string | number | null) => setQuery({ workflow_id: v === null ? null : String(v), page: null })

const STATUS_OPTIONS: { value: WorkflowRunStatus; label: string }[] = [
  { value: 'pending', label: 'Na fila' },
  { value: 'running', label: 'Em execução' },
  { value: 'waiting', label: 'Aguardando aprovação' },
  { value: 'succeeded', label: 'Concluídas' },
  { value: 'failed', label: 'Falharam' },
  { value: 'cancelled', label: 'Canceladas' },
]

const { data: workflows } = await useAsyncData('admin-workflow-runs-workflows', () => api.get<WorkflowListItem[]>('/workflows'), { server: false, default: () => [] })
const workflowOptions = computed(() => (workflows.value ?? []).map((w) => ({ value: String(w.id), label: w.name })))

const { data, status: loadStatus, error, refresh } = await useAsyncData(
  'admin-workflow-runs',
  () => api.get<AdminPage<WorkflowRunListItem>>('/workflow-runs', { query: { status: status.value, workflow_id: workflowId.value, page: page.value } }),
  { server: false, default: () => null, watch: [status, workflowId, page] },
)

const items = computed(() => data.value?.items ?? [])
const totalPages = computed(() => Math.max(1, Math.ceil((data.value?.count ?? 0) / PAGE_SIZE)))

const columns: AdminColumn[] = [
  { key: 'created_at', label: 'Criada em' },
  { key: 'workflow', label: 'Fluxo' },
  { key: 'topic', label: 'Tema' },
  { key: 'status', label: 'Status' },
  { key: 'outcome', label: 'Resultado' },
  { key: 'article', label: 'Artigo' },
]
</script>

<template>
  <div>
    <AdminPageHeader title="Execuções dos fluxos" subtitle="Histórico das execuções, com o resultado de cada etapa no detalhe.">
      <template #actions><NuxtLink to="/admin/fluxos" class="btn btn-ghost btn-sm"><AppIcon name="arrow-left" :size="16" /> Fluxos</NuxtLink></template>
      <div class="filters">
        <AdminField label="Status">
          <AdminSelect :model-value="status || null" :options="STATUS_OPTIONS" placeholder="Todos" @update:model-value="onStatus" />
        </AdminField>
        <AdminField label="Fluxo">
          <AdminSelect :model-value="workflowId || null" :options="workflowOptions" placeholder="Todos" @update:model-value="onWorkflow" />
        </AdminField>
      </div>
    </AdminPageHeader>

    <div v-if="error && !data" class="notice" role="alert">
      <p>Não foi possível carregar as execuções. {{ error.message }}</p>
      <button type="button" class="btn btn-ghost btn-sm" @click="refresh()">Tentar de novo</button>
    </div>

    <template v-else>
      <AdminDataTable
        :columns="columns"
        :rows="items"
        :loading="loadStatus === 'pending' && !data"
        clickable
        caption="Execuções dos fluxos"
        @row-click="(r) => navigateTo(`/admin/fluxos/execucoes/${r.id}`)"
      >
        <template #cell-created_at="{ row }">
          {{ formatDateTime(row.created_at) }}
          <small v-if="row.scheduled_for" class="sub">para {{ formatDateTime(row.scheduled_for) }}</small>
        </template>
        <template #cell-workflow="{ row }">
          <NuxtLink :to="`/admin/fluxos/${row.workflow.id}`" class="link" @click.stop>{{ row.workflow.name }}</NuxtLink>
        </template>
        <template #cell-topic="{ row }">{{ row.topic || '-' }}</template>
        <template #cell-status="{ row }"><AdminStatusBadge :status="row.status" /></template>
        <template #cell-outcome="{ row }">{{ row.outcome ? OUTCOME_LABEL[row.outcome] ?? row.outcome : '-' }}</template>
        <template #cell-article="{ row }">
          <NuxtLink v-if="row.article" :to="`/admin/artigos/${row.article.slug}`" class="link" @click.stop>{{ row.article.title }}</NuxtLink>
          <span v-else class="muted">-</span>
        </template>
        <template #empty>
          <AdminEmptyState title="Nenhuma execução" :description="status || workflowId ? 'Nada com estes filtros.' : 'As execuções aparecem aqui quando um fluxo rodar.'" icon="activity" />
        </template>
      </AdminDataTable>
      <AdminPagination :page="page" :total-pages="totalPages" :total="data?.count" @update:page="(p) => setQuery({ page: p })" />
    </template>
  </div>
</template>

<style scoped>
.filters { display: flex; flex-wrap: wrap; gap: 16px; align-items: end; margin-top: 16px; }
.filters :deep(.field) { min-width: 200px; }
.sub { display: block; font-size: 12px; color: var(--muted); }
.link { color: var(--forest); font-weight: 600; }
.link:hover { text-decoration: underline; }
.muted { color: var(--muted); }
.notice { display: flex; align-items: center; gap: 12px; padding: 14px 18px; border-radius: var(--radius); background: var(--white); border: 1px solid var(--line); }
</style>
