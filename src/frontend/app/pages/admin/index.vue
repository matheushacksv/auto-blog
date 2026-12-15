<script setup lang="ts">
import type { AdminSummary } from '~~/shared/types/admin'
import type { Agent } from '~~/shared/types/agents'
import type { WorkflowListItem } from '~~/shared/types/workflows'
import type { AdminColumn } from '~/components/admin/AdminDataTable.vue'
import { formatDateTime } from '~/utils/admin'

definePageMeta({ layout: 'admin' })
useHead({ title: 'Painel' })

const api = useAdminApi()
// O endpoint pode falhar (ou ainda não existir): a página mostra um aviso, não quebra.
const { data, status, error, refresh } = await useAsyncData<AdminSummary | null>(
  'admin-summary',
  () => api.get<AdminSummary>('/admin/summary'),
  { server: false, default: () => null },
)

const noCredential = computed(() => !!data.value && !data.value.credentials.some((c) => c.configured))

// Contador de fluxos: o painel continua funcionando se a API de fluxos ainda não existir.
const { data: workflows } = await useAsyncData<WorkflowListItem[] | null>(
  'admin-workflows-summary',
  async () => {
    try {
      return await api.get<WorkflowListItem[]>('/workflows')
    } catch {
      return null
    }
  },
  { server: false, default: () => null },
)
const activeWorkflows = computed(() => (workflows.value ? workflows.value.filter((w) => w.is_active).length : undefined))
const workflowHint = computed(() => (workflows.value ? `${workflows.value.length} no total` : undefined))

// Disjuntor: itens pausados viram um card de alerta. Se a lista falhar, o card some.
const { data: agents } = await useAsyncData<Agent[] | null>(
  'admin-agents-summary',
  async () => {
    try {
      return await api.get<Agent[]>('/agents')
    } catch {
      return null
    }
  },
  { server: false, default: () => null },
)
const pausedItems = computed(() => [
  ...(workflows.value ?? []).filter((w) => w.paused_at).map((w) => ({ key: `w${w.id}`, kind: 'Fluxo', name: w.name, to: `/admin/fluxos/${w.id}`, reason: w.paused_reason, run: w.paused_link })),
  ...(agents.value ?? []).filter((a) => a.paused_at).map((a) => ({ key: `a${a.id}`, kind: 'Agente', name: a.name, to: `/admin/agentes/${a.id}`, reason: a.paused_reason, run: a.paused_link })),
])

const jobColumns: AdminColumn[] = [
  { key: 'agent_name', label: 'Agente' },
  { key: 'topic', label: 'Tema' },
  { key: 'status', label: 'Status' },
  { key: 'created_at', label: 'Criada em' },
]
</script>

<template>
  <div>
    <AdminPageHeader title="Painel" subtitle="Visão geral do conteúdo e dos agentes de IA." />

    <div v-if="error && !data" class="notice" role="alert">
      <p>Não foi possível carregar o resumo. {{ error.message }}</p>
      <button type="button" class="btn btn-ghost btn-sm" @click="refresh()">Tentar de novo</button>
    </div>

    <template v-else>
      <NuxtLink v-if="noCredential" to="/admin/chaves" class="notice warn">
        <AppIcon name="triangle-alert" :size="20" />
        <span>Cadastre uma chave de API para os agentes funcionarem.</span>
      </NuxtLink>

      <section v-if="pausedItems.length" class="notice danger" role="alert" data-testid="paused-card" aria-labelledby="h-paused">
        <AppIcon name="triangle-alert" :size="20" />
        <div>
          <h2 id="h-paused" class="paused-h">{{ pausedItems.length === 1 ? '1 item pausado pelo disjuntor' : `${pausedItems.length} itens pausados pelo disjuntor` }}</h2>
          <ul class="paused-list">
            <li v-for="p in pausedItems" :key="p.key">
              <NuxtLink :to="p.to" class="rlink">{{ p.kind }}: {{ p.name }}</NuxtLink><span v-if="p.reason" class="muted"> — {{ p.reason }}</span>
              <NuxtLink v-if="p.run" :to="p.run" class="rlink" data-testid="paused-run-link"> Ver execução que falhou</NuxtLink>
            </li>
          </ul>
        </div>
      </section>

      <AdminSearchConsoleOverview :workflows="workflows" />

      <section aria-labelledby="h-art" class="block">
        <h2 id="h-art" class="h">Artigos</h2>
        <div class="grid">
          <AdminStat label="Publicados" :value="data?.articles.published" to="/admin/artigos?status=published" />
          <AdminStat label="Em revisão" :value="data?.articles.review" to="/admin/artigos?status=review" :tone="data?.articles.review ? 'warn' : 'default'" />
          <AdminStat label="Rascunhos" :value="data?.articles.draft" to="/admin/artigos?status=draft" />
          <AdminStat label="Agendados" :value="data?.articles.scheduled" to="/admin/artigos?status=scheduled" />
          <AdminStat label="Arquivados" :value="data?.articles.archived" to="/admin/artigos?status=archived" />
        </div>
      </section>

      <section aria-labelledby="h-jobs" class="block">
        <h2 id="h-jobs" class="h">Execuções dos agentes</h2>
        <div class="grid">
          <AdminStat label="Na fila" :value="data?.jobs.pending" />
          <AdminStat label="Em execução" :value="data?.jobs.running" />
          <AdminStat label="Concluídas (7 dias)" :value="data?.jobs.succeeded_last_7d" />
          <AdminStat label="Falhas (7 dias)" :value="data?.jobs.failed_last_7d" :tone="data?.jobs.failed_last_7d ? 'danger' : 'default'" />
          <AdminStat label="Agentes ativos" :value="data?.agents.active" :hint="data ? `${data.agents.total} no total, ${data.agents.scheduled} agendados` : undefined" />
          <AdminStat label="Fluxos ativos" :value="activeWorkflows" :hint="workflowHint" to="/admin/fluxos" />
        </div>
      </section>

      <AdminAiUsage />

      <div class="two">
        <AdminCard title="Próximas execuções">
          <ul v-if="data?.next_runs.length" class="runs">
            <li v-for="r in data.next_runs" :key="`${r.agent_id}-${r.next_run_at}`">
              <NuxtLink :to="`/admin/agentes/${r.agent_id}`" class="rlink">{{ r.agent_name }}</NuxtLink><time :datetime="r.next_run_at">{{ formatDateTime(r.next_run_at) }}</time>
            </li>
          </ul>
          <AdminEmptyState v-else-if="data" title="Nenhuma execução agendada" icon="clock" />
          <p v-else class="muted">Carregando…</p>
        </AdminCard>

        <AdminCard title="Execuções recentes" flush>
          <template #actions><NuxtLink to="/admin/execucoes" class="more">Ver todas</NuxtLink></template>
          <AdminDataTable :columns="jobColumns" :rows="data?.recent_jobs ?? []" :loading="status === 'pending' && !data" clickable caption="Execuções recentes" @row-click="(r) => navigateTo(`/admin/execucoes?job=${r.id}`)">
            <template #cell-agent_name="{ row }">
              <NuxtLink :to="`/admin/execucoes?job=${row.id}`" class="rlink" @click.stop>{{ row.agent_name }}</NuxtLink>
            </template>
            <template #cell-topic="{ row }">
              <NuxtLink v-if="row.article" :to="`/admin/artigos/${row.article.slug}`" class="rlink" :title="row.article.title" @click.stop>{{ row.article.title }}</NuxtLink>
              <template v-else>{{ row.topic }}</template>
            </template>
            <template #cell-status="{ row }"><AdminStatusBadge :status="row.status" /></template>
            <template #cell-created_at="{ row }">{{ formatDateTime(row.created_at) }}</template>
            <template #empty><AdminEmptyState title="Nenhuma execução ainda" icon="activity" /></template>
          </AdminDataTable>
        </AdminCard>
      </div>
    </template>
  </div>
</template>

<style scoped>
.block { margin-bottom: 28px; }
.h { margin-bottom: 12px; font-size: 13px; font-weight: 700; letter-spacing: 0.08em; text-transform: uppercase; color: var(--muted); }
.grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(190px, 1fr)); gap: 14px; }
.two { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1.6fr); gap: 20px; align-items: start; }
.notice { display: flex; align-items: center; gap: 12px; margin-bottom: 24px; padding: 14px 18px; border-radius: var(--radius); background: var(--white); border: 1px solid var(--line); }
.notice.danger { align-items: flex-start; background: var(--a-danger-bg); border-color: #f0b9b3; color: var(--a-danger); }
.paused-h { font-size: 15px; font-weight: 650; }
.paused-list { margin: 6px 0 0; padding: 0; list-style: none; display: grid; gap: 4px; font-size: 14px; }
.notice.warn { background: var(--a-warn-bg); border-color: #f0d28a; color: var(--a-warn); font-weight: 600; }
.notice.warn:hover { border-color: var(--a-warn); }
.runs { list-style: none; padding: 0; display: grid; gap: 10px; }
.runs li { display: flex; justify-content: space-between; gap: 12px; font-size: 14px; }
.runs time { color: var(--muted); font-variant-numeric: tabular-nums; }
.muted { color: var(--muted); font-size: 14px; }
.rlink { color: var(--forest); font-weight: 600; }
.rlink:hover { text-decoration: underline; }
.more { font-size: 13px; font-weight: 600; color: var(--forest); }
@media (max-width: 1100px) { .two { grid-template-columns: minmax(0, 1fr); } }
</style>
