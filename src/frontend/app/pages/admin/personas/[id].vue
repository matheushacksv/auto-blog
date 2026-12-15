<script setup lang="ts">
import type { Persona } from '~~/shared/types/personas'

definePageMeta({ layout: 'admin' })

const api = useAdminApi()
const route = useRoute()
const id = computed(() => String(route.params.id))
const { data, error, status, refresh } = await useAsyncData<Persona | null>(
  () => `admin-persona-${id.value}`,
  () => api.get<Persona>(`/personas/${id.value}`),
  { server: false, default: () => null, watch: [id] },
)
useHead({ title: () => data.value?.name ?? 'Persona' })
</script>

<template>
  <div>
    <AdminPersonaForm v-if="data" :key="data.id" :item="data" />
    <template v-else>
      <AdminPageHeader title="Persona" />
      <AdminCard v-if="status === 'pending'"><p class="muted" role="status">Carregando…</p></AdminCard>
      <AdminCard v-else>
        <AdminEmptyState title="Não foi possível carregar a persona" :description="error?.message" icon="user-check">
          <NuxtLink to="/admin/personas" class="btn btn-ghost btn-sm">Voltar para a lista</NuxtLink>
          <button type="button" class="btn btn-sm" @click="refresh()">Tentar de novo</button>
        </AdminEmptyState>
      </AdminCard>
    </template>
  </div>
</template>

<style scoped>
.muted { color: var(--muted); }
</style>
