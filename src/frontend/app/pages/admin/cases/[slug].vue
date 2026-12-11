<script setup lang="ts">
import type { TestimonialDetail } from '~~/shared/types/api'

definePageMeta({ layout: 'admin' })

const api = useAdminApi()
const route = useRoute()
const slug = computed(() => String(route.params.slug))
const { data, error, status, refresh } = await useAsyncData<TestimonialDetail | null>(
  () => `admin-case-${slug.value}`,
  () => api.get<TestimonialDetail>(`/testimonials/${slug.value}`),
  { server: false, default: () => null, watch: [slug] },
)
useHead({ title: () => data.value?.customer_name ?? 'Case' })
</script>

<template>
  <div>
    <AdminCaseForm v-if="data" :key="data.slug" :item="data" />
    <template v-else>
      <AdminPageHeader title="Case" />
      <AdminCard v-if="status === 'pending'"><p class="muted" role="status">Carregando…</p></AdminCard>
      <AdminCard v-else>
        <AdminEmptyState title="Não foi possível carregar o case" :description="error?.message" icon="briefcase">
          <NuxtLink to="/admin/cases" class="btn btn-ghost btn-sm">Voltar para a lista</NuxtLink>
          <button type="button" class="btn btn-sm" @click="refresh()">Tentar de novo</button>
        </AdminEmptyState>
      </AdminCard>
    </template>
  </div>
</template>

<style scoped>
.muted { color: var(--muted); }
</style>
