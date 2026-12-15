<script setup lang="ts">
import type { AdminColumn } from '~/components/admin/AdminDataTable.vue'
import type { WorkflowListItem, WorkflowRunListItem } from '~~/shared/types/workflows'
import { formatDateTime } from '~/utils/admin'
import { describeCron } from '~/utils/cron'
import { OUTCOME_LABEL } from '~/utils/workflows'

definePageMeta({ layout: 'admin' })
useHead({ title: 'Fluxos' })

const api = useAdminApi()
const toast = useToast()

const { data, status, error, refresh } = await useAsyncData(
  'admin-workflows',
  () => api.get<WorkflowListItem[]>('/workflows'),
  { server: false, default: () => null },
)

// Cópia local: o toggle é otimista.
const rows = ref<WorkflowListItem[]>([])
watch(() => data.value, (v) => { rows.value = v ? v.map((x) => ({ ...x })) : [] }, { immediate: true })

const busy = reactive<Record<number, boolean>>({})
async function toggle(row: WorkflowListItem, value: boolean) {
  const before = row.is_active
  row.is_active = value
  busy[row.id] = true
  try {
    const saved = await api.patch<WorkflowListItem>(`/workflows/${row.id}`, { is_active: value })
    row.is_active = saved.is_active
    if ('next_run_at' in saved) row.next_run_at = saved.next_run_at
  } catch (e) {
    row.is_active = before
    toast.error((e as AdminApiError).message)
  } finally {
    busy[row.id] = false
  }
}

const columns: AdminColumn[] = [
  { key: 'name', label: 'Fluxo' },
  { key: 'cron_expression', label: 'Agendamento' },
  { key: 'last_run', label: 'Última execução' },
  { key: 'is_active', label: 'Ativo' },
]

const newOpen = ref(false)
function chooseTemplate(key: string | null) {
  newOpen.value = false
  navigateTo(key ? `/admin/fluxos/novo?template=${encodeURIComponent(key)}` : '/admin/fluxos/novo')
}

const running = ref<WorkflowListItem | null>(null)
const runOpen = computed({ get: () => !!running.value, set: (v: boolean) => { if (!v) running.value = null } })
const createdRun = ref<WorkflowRunListItem | null>(null)
function onRunCreated(run: WorkflowRunListItem) {
  createdRun.value = run
  toast.success('Execução criada')
  refresh()
}
</script>

<template>
  <div>
    <AdminPageHeader title="Fluxos" subtitle="Etapas encadeadas por agentes diferentes, com condições e limite de voltas.">
      <template #actions>
        <NuxtLink to="/admin/fluxos/execucoes" class="btn btn-ghost btn-sm"><AppIcon name="activity" :size="16" /> Execuções</NuxtLink>
        <button type="button" class="btn btn-sm" @click="newOpen = true"><AppIcon name="plus" :size="16" /> Novo fluxo</button>
      </template>
    </AdminPageHeader>

    <p v-if="createdRun" class="notice ok" role="status">
      Execução #{{ createdRun.id }} criada.
      <NuxtLink :to="`/admin/fluxos/execucoes/${createdRun.id}`">Ver execução</NuxtLink>
    </p>

    <div v-if="error && !data" class="notice" role="alert">
      <p>Não foi possível carregar os fluxos. {{ error.message }}</p>
      <button type="button" class="btn btn-ghost btn-sm" @click="refresh()">Tentar de novo</button>
    </div>

    <AdminDataTable
      v-else
      :columns="columns"
      :rows="rows"
      :loading="status === 'pending' && !data"
      clickable
      caption="Fluxos de agentes"
      @row-click="(r) => navigateTo(`/admin/fluxos/${r.id}`)"
    >
      <template #cell-name="{ row }">
        <div class="name-line">
          <strong>{{ row.name }}</strong>
          <span v-if="row.mode === 'refresh'" class="mode-badge">Atualização</span>
          <AdminBreakerBadge :item="row" />
        </div>
        <small v-if="row.description" class="sub">{{ row.description }}</small>
        <span class="diagram"><AdminWorkflowMiniDiagram :kinds="row.kinds ?? []" /> <span class="count">{{ row.step_count ?? row.kinds?.length ?? 0 }} etapas</span></span>
      </template>
      <template #cell-cron_expression="{ row }">
        {{ row.cron_expression ? describeCron(row.cron_expression) : 'Manual' }}
        <small v-if="row.next_run_at && row.is_active" class="sub">próxima: {{ formatDateTime(row.next_run_at) }}</small>
      </template>
      <template #cell-last_run="{ row }">
        <template v-if="row.last_run">
          <AdminStatusBadge :status="row.last_run.status" />
          <small class="sub">{{ formatDateTime(row.last_run.created_at) }}<template v-if="row.last_run.outcome"> · {{ OUTCOME_LABEL[row.last_run.outcome] ?? row.last_run.outcome }}</template></small>
        </template>
        <span v-else class="muted">Nunca executado</span>
      </template>
      <template #cell-is_active="{ row }">
        <span @click.stop>
          <AdminToggle :model-value="row.is_active" :disabled="busy[row.id]" :label="row.is_active ? 'Ativo' : 'Inativo'" @update:model-value="toggle(row, $event)" />
        </span>
      </template>
      <template #actions="{ row }">
        <div class="acts">
          <button type="button" class="btn btn-ghost btn-sm" @click="running = row"><AppIcon name="play" :size="14" /> Executar agora</button>
          <NuxtLink :to="`/admin/fluxos/${row.id}`" class="btn btn-ghost btn-sm" :aria-label="`Editar ${row.name}`"><AppIcon name="pencil" :size="14" /> Editar</NuxtLink>
        </div>
      </template>
      <template #empty>
        <AdminEmptyState
          title="Nenhum fluxo ainda"
          description="Um fluxo encadeia pesquisa, escrita, capa, revisão e publicação, com condições entre as etapas. Comece de um modelo ou de uma trilha vazia."
          icon="workflow"
        >
          <button type="button" class="btn btn-sm" @click="newOpen = true">Criar o primeiro fluxo</button>
        </AdminEmptyState>
      </template>
    </AdminDataTable>

    <AdminNewWorkflowDialog v-model:open="newOpen" @choose="chooseTemplate" />
    <AdminRunWorkflowDialog v-if="running" v-model:open="runOpen" :workflow="running" @created="onRunCreated" />
  </div>
</template>

<style scoped>
.notice { display: flex; align-items: center; gap: 12px; margin-bottom: 20px; padding: 14px 18px; border-radius: var(--radius); background: var(--white); border: 1px solid var(--line); }
.notice.ok { background: #e1f3e6; border-color: #b7dcc2; color: #17653a; }
.notice.ok a { font-weight: 700; text-decoration: underline; }
.name-line { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.mode-badge { padding: 2px 7px; border-radius: 999px; background: var(--a-info-bg); color: var(--a-info); font-size: 10px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.04em; }
.sub { display: block; margin-top: 2px; font-size: 12px; color: var(--muted); font-weight: 400; }
.diagram { display: flex; align-items: center; gap: 8px; margin-top: 6px; flex-wrap: wrap; }
.count { font-size: 11px; font-weight: 700; color: var(--muted); text-transform: uppercase; letter-spacing: 0.04em; }
.acts { display: flex; gap: 8px; justify-content: flex-end; flex-wrap: wrap; }
.muted { color: var(--muted); }
</style>
