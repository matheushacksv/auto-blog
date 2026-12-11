<script setup lang="ts">
import type { Agent, AgentCategory } from '~~/shared/types/agents'
import type { WorkflowStepKind, WorkflowTemplate } from '~~/shared/types/workflows'

definePageMeta({ layout: 'admin' })
useHead({ title: 'Novo fluxo' })

const route = useRoute()
const api = useAdminApi()

const templateKey = computed(() => (Array.isArray(route.query.template) ? route.query.template[0] : route.query.template) ?? '')

const { data, error, refresh } = await useAsyncData(
  'admin-workflow-new',
  async () => {
    const [agents, categories, kinds, templates] = await Promise.all([
      api.get<Agent[]>('/agents'),
      api.get<AgentCategory[]>('/categories'),
      api.get<WorkflowStepKind[]>('/workflows/step-kinds'),
      api.get<WorkflowTemplate[]>('/workflows/templates'),
    ])
    return { agents, categories, kinds, templates }
  },
  { server: false, default: () => null },
)

const template = computed<WorkflowTemplate | null>(() => data.value?.templates.find((t) => t.key === templateKey.value) ?? null)
</script>

<template>
  <div>
    <AdminPageHeader title="Novo fluxo" subtitle="Selecione uma etapa para definir o agente e as condições.">
      <template #actions><NuxtLink to="/admin/fluxos" class="btn btn-ghost btn-sm"><AppIcon name="arrow-left" :size="16" /> Fluxos</NuxtLink></template>
    </AdminPageHeader>

    <div v-if="error && !data" class="notice" role="alert">
      <p>Não foi possível carregar agentes e tipos de etapa. {{ error.message }}</p>
      <button type="button" class="btn btn-ghost btn-sm" @click="refresh()">Tentar de novo</button>
    </div>
    <AdminWorkflowForm v-else-if="data" :template="template" :agents="data.agents" :categories="data.categories" :step-kinds="data.kinds" />
    <p v-else class="muted">Carregando…</p>
  </div>
</template>

<style scoped>
.notice { display: flex; flex-direction: column; align-items: flex-start; gap: 10px; padding: 14px 18px; border-radius: var(--radius); background: var(--white); border: 1px solid var(--line); }
.notice p { margin: 0; }
.muted { color: var(--muted); }
</style>
