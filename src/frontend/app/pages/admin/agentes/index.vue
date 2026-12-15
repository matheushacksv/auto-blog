<script setup lang="ts">
import type { Agent, Job, ProviderCatalog } from '~~/shared/types/agents'
import type { AdminColumn } from '~/components/admin/AdminDataTable.vue'
import { formatDateTime } from '~/utils/admin'
import { PROVIDER_LABEL, PUBLISH_MODE_LABEL } from '~/utils/agents'
import { describeCron } from '~/utils/cron'

definePageMeta({ layout: 'admin' })
useHead({ title: 'Agentes de IA' })

const api = useAdminApi()
const toast = useToast()

const { data, status, error, refresh } = await useAsyncData(
  'admin-agents',
  async () => {
    const [agents, providers] = await Promise.all([api.get<Agent[]>('/agents'), api.get<ProviderCatalog[]>('/agents/providers')])
    return { agents, providers }
  },
  { server: false, default: () => null },
)

// Cópia local: o toggle é otimista e precisa mexer na linha sem esperar o servidor.
const rows = ref<Agent[]>([])
watch(() => data.value?.agents, (v) => { rows.value = v ? v.map((x) => ({ ...x })) : [] }, { immediate: true })

const noCredential = computed(() => !!data.value && !data.value.providers.some((p) => p.has_credential))

const columns: AdminColumn[] = [
  { key: 'name', label: 'Agente' },
  { key: 'model', label: 'Modelo' },
  { key: 'cron_expression', label: 'Agendamento' },
  { key: 'next_run_at', label: 'Próxima execução' },
  { key: 'publish_mode', label: 'Publicação' },
  { key: 'is_active', label: 'Ativo' },
]

const busy = reactive<Record<number, boolean>>({})
async function toggle(row: Agent, value: boolean) {
  const before = row.is_active
  row.is_active = value // otimista
  busy[row.id] = true
  try {
    const saved = await api.patch<Agent>(`/agents/${row.id}`, { is_active: value })
    row.is_active = saved.is_active
    row.next_run_at = saved.next_run_at
  } catch (e) {
    row.is_active = before // desfaz
    toast.error((e as AdminApiError).message)
  } finally {
    busy[row.id] = false
  }
}

const generating = ref<Agent | null>(null)
const genOpen = computed({ get: () => !!generating.value, set: (v: boolean) => { if (!v) generating.value = null } })
const created = ref<Job | null>(null)
function onCreated(job: Job) {
  created.value = job
  toast.success('Execução criada')
}
</script>

<template>
  <div>
    <AdminPageHeader title="Agentes de IA" subtitle="Redatores automáticos compartilhados pela equipe: qualquer pessoa do staff pode editar e usar todos os agentes.">
      <template #actions>
        <NuxtLink to="/admin/agentes/novo" class="btn btn-sm"><AppIcon name="plus" :size="16" /> Novo agente</NuxtLink>
      </template>
    </AdminPageHeader>
    <p class="shared"><AppIcon name="info" :size="16" /> Os agentes são da equipe, não de um usuário. O criador aparece só como referência.</p>

    <NuxtLink v-if="noCredential" to="/admin/chaves" class="notice warn">
      <AppIcon name="triangle-alert" :size="20" />
      <span>Nenhum provedor tem chave de API. Cadastre uma para os agentes poderem gerar artigos.</span>
    </NuxtLink>

    <p v-if="created" class="notice ok" role="status">
      Execução #{{ created.id }} criada.
      <NuxtLink :to="`/admin/execucoes?job=${created.id}`">Ver execução</NuxtLink>
    </p>

    <div v-if="error && !data" class="notice" role="alert">
      <p>Não foi possível carregar os agentes. {{ error.message }}</p>
      <button type="button" class="btn btn-ghost btn-sm" @click="refresh()">Tentar de novo</button>
    </div>

    <AdminDataTable
      v-else
      :columns="columns"
      :rows="rows"
      :loading="status === 'pending' && !data"
      clickable
      caption="Agentes de IA"
      @row-click="(r) => navigateTo(`/admin/agentes/${r.id}`)"
    >
      <template #cell-name="{ row }">
        <strong>{{ row.name }}</strong>
        <AdminBreakerBadge :item="row" />
        <small v-if="row.description" class="sub">{{ row.description }}</small>
        <small v-if="row.created_by?.name" class="sub">Criado por {{ row.created_by.name }}</small>
      </template>
      <template #cell-model="{ row }">
        {{ PROVIDER_LABEL[row.provider] ?? row.provider }}<small class="sub mono">{{ row.model }}</small>
      </template>
      <template #cell-cron_expression="{ row }">{{ row.flow_only ? 'Apenas em fluxos' : describeCron(row.cron_expression) }}</template>
      <template #cell-next_run_at="{ row }">
        <time v-if="row.next_run_at && row.is_active" :datetime="row.next_run_at">{{ formatDateTime(row.next_run_at) }}</time>
        <span v-else class="muted">-</span>
      </template>
      <template #cell-publish_mode="{ row }">{{ row.flow_only ? 'Definida pelo fluxo' : PUBLISH_MODE_LABEL[row.publish_mode as 'review' | 'publish'] }}</template>
      <template #cell-is_active="{ row }">
        <span @click.stop>
          <AdminToggle :model-value="row.is_active" :disabled="busy[row.id]" :label="row.is_active ? 'Ativo' : 'Inativo'" @update:model-value="toggle(row, $event)" />
        </span>
      </template>
      <template #actions="{ row }">
        <div class="acts">
          <button v-if="!row.flow_only" type="button" class="btn btn-ghost btn-sm" @click="generating = row"><AppIcon name="play" :size="14" /> Gerar agora</button>
          <NuxtLink :to="`/admin/agentes/${row.id}`" class="btn btn-ghost btn-sm" :aria-label="`Editar ${row.name}`"><AppIcon name="pencil" :size="14" /> Editar</NuxtLink>
        </div>
      </template>
      <template #empty>
        <AdminEmptyState
          title="Nenhum agente ainda"
          description="Um agente é um redator de IA: você define o tom, os temas e a frequência, e ele escreve os artigos para revisão ou publicação."
          icon="bot"
        >
          <NuxtLink to="/admin/agentes/novo" class="btn btn-sm">Criar o primeiro agente</NuxtLink>
        </AdminEmptyState>
      </template>
    </AdminDataTable>

    <AdminGenerateDialog v-if="generating" v-model:open="genOpen" :agent="generating" @created="onCreated" />
  </div>
</template>

<style scoped>
.notice { display: flex; align-items: center; gap: 12px; margin-bottom: 20px; padding: 14px 18px; border-radius: var(--radius); background: var(--white); border: 1px solid var(--line); }
.notice.warn { background: var(--a-warn-bg); border-color: #f0d28a; color: var(--a-warn); font-weight: 600; }
.notice.ok { background: #e1f3e6; border-color: #b7dcc2; color: #17653a; }
.notice.ok a { font-weight: 700; text-decoration: underline; }
.sub { display: block; margin-top: 2px; font-size: 12px; color: var(--muted); font-weight: 400; }
.shared { display: flex; align-items: center; gap: 8px; margin-bottom: 16px; font-size: 13px; color: var(--muted); }
.mono { font-family: ui-monospace, monospace; }
.muted { color: var(--muted); }
.acts { display: flex; gap: 8px; justify-content: flex-end; }
time { font-variant-numeric: tabular-nums; }
</style>
