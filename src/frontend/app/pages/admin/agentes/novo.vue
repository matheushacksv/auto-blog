<script setup lang="ts">
import type { AgentCategory, ProviderCatalog } from '~~/shared/types/agents'

definePageMeta({ layout: 'admin' })
useHead({ title: 'Novo agente' })

const api = useAdminApi()
const { data, error, refresh } = await useAsyncData(
  'admin-agent-new',
  async () => {
    const [providers, categories] = await Promise.all([api.get<ProviderCatalog[]>('/agents/providers'), api.get<AgentCategory[]>('/categories')])
    return { providers, categories }
  },
  { server: false, default: () => null },
)
</script>

<template>
  <div>
    <AdminPageHeader title="Novo agente" subtitle="Defina como o agente escreve, sobre o quê e com que frequência.">
      <template #actions><NuxtLink to="/admin/agentes" class="btn btn-ghost btn-sm"><AppIcon name="arrow-left" :size="16" /> Agentes</NuxtLink></template>
    </AdminPageHeader>
    <div v-if="error && !data" class="notice" role="alert">
      <p>Não foi possível carregar os provedores. {{ error.message }}</p>
      <button type="button" class="btn btn-ghost btn-sm" @click="refresh()">Tentar de novo</button>
    </div>
    <AdminAgentForm v-else-if="data" :providers="data.providers" :categories="data.categories" />
    <p v-else class="muted">Carregando…</p>
  </div>
</template>

<style scoped>
.notice { display: flex; align-items: center; gap: 12px; padding: 14px 18px; border-radius: var(--radius); background: var(--white); border: 1px solid var(--line); }
.muted { color: var(--muted); }
</style>
