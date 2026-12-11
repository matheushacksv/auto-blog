<script setup lang="ts">
import type { Testimonial } from '~~/shared/types/api'
import type { AdminColumn } from '~/components/admin/AdminDataTable.vue'

definePageMeta({ layout: 'admin' })
useHead({ title: 'Cases' })

const api = useAdminApi()
// Sem paginação no backend: a lista já vem inteira (staff vê também os rascunhos).
const { data, status, error, refresh } = await useAsyncData('admin-cases', () => api.get<Testimonial[]>('/testimonials'), {
  server: false,
  default: () => [],
})

const columns: AdminColumn[] = [
  { key: 'customer_name', label: 'Cliente' },
  { key: 'company', label: 'Empresa' },
  { key: 'status', label: 'Status' },
  { key: 'position', label: 'Posição', align: 'right' },
  { key: 'has_story', label: 'História' },
]
const rows = computed(() => [...data.value].sort((a, b) => a.position - b.position || a.id - b.id))
const open = (t: Testimonial) => navigateTo(`/admin/cases/${t.slug}`)
</script>

<template>
  <div>
    <AdminPageHeader title="Cases" subtitle="Depoimentos e histórias de clientes. A posição define a ordem na home.">
      <template #actions>
        <NuxtLink to="/admin/cases/novo" class="btn btn-sm"><AppIcon name="plus" :size="16" />Novo case</NuxtLink>
      </template>
    </AdminPageHeader>

    <div v-if="error" class="notice" role="alert">
      <p>Não foi possível carregar os cases. {{ error.message }}</p>
      <button type="button" class="btn btn-ghost btn-sm" @click="refresh()">Tentar de novo</button>
    </div>
    <AdminDataTable v-else :columns="columns" :rows="rows" :loading="status === 'pending' && !data.length" clickable caption="Cases" @row-click="open">
      <template #cell-customer_name="{ row }">
        <NuxtLink :to="`/admin/cases/${row.slug}`" class="name" @click.stop>{{ row.customer_name }}</NuxtLink>
        <small v-if="row.role" class="sub">{{ row.role }}</small>
      </template>
      <template #cell-company="{ row }">{{ row.company || '—' }}</template>
      <template #cell-status="{ row }"><AdminStatusBadge :status="row.status" /></template>
      <template #cell-has_story="{ row }">{{ row.has_story ? 'Sim' : 'Não' }}</template>
      <template #empty>
        <AdminEmptyState title="Nenhum case ainda" description="Cadastre o primeiro depoimento de cliente." icon="briefcase">
          <NuxtLink to="/admin/cases/novo" class="btn btn-sm">Novo case</NuxtLink>
        </AdminEmptyState>
      </template>
    </AdminDataTable>
  </div>
</template>

<style scoped>
.name { display: block; font-weight: 600; color: var(--ink); }
.name:hover { color: var(--forest); text-decoration: underline; }
.sub { display: block; margin-top: 2px; color: var(--muted); font-size: 12.5px; }
.notice { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 14px 16px; border-radius: var(--a-radius); background: var(--a-danger-bg); color: var(--a-danger); }
</style>
