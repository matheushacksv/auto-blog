<script setup lang="ts">
import type { AdminPage } from '~~/shared/types/admin'
import type { Agent, AgentCategory, Job, ProviderCatalog } from '~~/shared/types/agents'
import type { AdminColumn } from '~/components/admin/AdminDataTable.vue'
import { formatDateTime } from '~/utils/admin'

definePageMeta({ layout: 'admin' })

const route = useRoute()
const id = computed(() => String(route.params.id))
const api = useAdminApi()
const toast = useToast()

const { data, error, refresh } = await useAsyncData(
  () => `admin-agent-${id.value}`,
  async () => {
    const [agent, providers, categories] = await Promise.all([
      api.get<Agent>(`/agents/${id.value}`),
      api.get<ProviderCatalog[]>('/agents/providers'),
      api.get<AgentCategory[]>('/categories'),
    ])
    return { agent, providers, categories }
  },
  { server: false, default: () => null },
)
useHead({ title: computed(() => data.value?.agent.name ?? 'Agente') })

const jobs = useAsyncData(
  () => `admin-agent-jobs-${id.value}`,
  () => api.get<AdminPage<Job>>('/jobs', { query: { agent_id: id.value } }),
  { server: false, default: () => null },
)
const recent = computed(() => jobs.data.value?.items.slice(0, 8) ?? [])
const columns: AdminColumn[] = [
  { key: 'created_at', label: 'Criada em' },
  { key: 'topic', label: 'Tema' },
  { key: 'status', label: 'Status' },
]

const genOpen = ref(false)
const created = ref<Job | null>(null)
function onCreated(job: Job) {
  created.value = job
  toast.success('Execução criada')
  jobs.refresh()
}
</script>

<template>
  <div>
    <AdminPageHeader :title="data?.agent.name ?? 'Agente'" subtitle="Edite as instruções, o modelo e o agendamento.">
      <template #actions>
        <NuxtLink to="/admin/agentes" class="btn btn-ghost btn-sm"><AppIcon name="arrow-left" :size="16" /> Agentes</NuxtLink>
        <button v-if="data && !data.agent.flow_only" type="button" class="btn btn-sm" @click="genOpen = true"><AppIcon name="play" :size="14" /> Gerar agora</button>
      </template>
    </AdminPageHeader>

    <div v-if="error && !data" class="notice" role="alert">
      <p>Não foi possível carregar o agente. {{ error.message }}</p>
      <button type="button" class="btn btn-ghost btn-sm" @click="refresh()">Tentar de novo</button>
    </div>
    <p v-else-if="!data" class="muted">Carregando…</p>

    <template v-else>
      <AdminBreakerBanner kind="agents" :id="data.agent.id" :item="data.agent" label="o agente" @resumed="refresh()" />
      <AdminBreakerBadge v-if="!data.agent.paused_at" :item="data.agent" class="recent" />
      <p v-if="created" class="notice ok" role="status">
        Execução #{{ created.id }} criada.
        <NuxtLink :to="`/admin/execucoes?job=${created.id}`">Ver execução</NuxtLink>
      </p>

      <div class="layout">
        <AdminAgentForm :agent="data.agent" :providers="data.providers" :categories="data.categories" @saved="refresh()" />

        <AdminCard title="Execuções recentes" flush>
          <template #actions><NuxtLink :to="`/admin/execucoes?agent_id=${data.agent.id}`" class="more">Ver todas</NuxtLink></template>
          <AdminDataTable
            :columns="columns"
            :rows="recent"
            :loading="jobs.status.value === 'pending' && !jobs.data.value"
            clickable
            caption="Execuções recentes do agente"
            @row-click="(r) => navigateTo(`/admin/execucoes?job=${r.id}`)"
          >
            <template #cell-created_at="{ row }">{{ formatDateTime(row.created_at) }}</template>
            <template #cell-status="{ row }"><AdminStatusBadge :status="row.status" /></template>
            <template #empty><AdminEmptyState title="Nenhuma execução ainda" icon="activity" /></template>
          </AdminDataTable>
        </AdminCard>
      </div>

      <AdminGenerateDialog v-model:open="genOpen" :agent="data.agent" @created="onCreated" />
    </template>
  </div>
</template>

<style scoped>
.layout { display: grid; grid-template-columns: minmax(0, 1fr); gap: 24px; }
.notice { display: flex; align-items: center; gap: 12px; margin-bottom: 20px; padding: 14px 18px; border-radius: var(--radius); background: var(--white); border: 1px solid var(--line); }
.notice.ok { background: #e1f3e6; border-color: #b7dcc2; color: #17653a; }
.notice.ok a { font-weight: 700; text-decoration: underline; }
.more { font-size: 13px; font-weight: 600; color: var(--forest); }
.recent { margin-bottom: 12px; }
.muted { color: var(--muted); }
</style>
