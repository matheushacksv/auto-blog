<script setup lang="ts">
import type { Persona } from '~~/shared/types/personas'
import { articleCountLabel } from '~/utils/personas'

definePageMeta({ layout: 'admin' })
useHead({ title: 'Personas' })

const api = useAdminApi()
const { data, status, error, refresh } = await useAsyncData('admin-personas', () => api.get<Persona[]>('/personas'), {
  server: false,
  default: () => [],
})
const loading = computed(() => status.value === 'pending' && !data.value.length)
</script>

<template>
  <div>
    <AdminPageHeader title="Personas" subtitle="Autores que assinam os artigos no blog. A persona só muda a assinatura, nunca o texto gerado.">
      <template #actions>
        <NuxtLink to="/admin/personas/novo" class="btn btn-sm"><AppIcon name="plus" :size="16" />Nova persona</NuxtLink>
      </template>
    </AdminPageHeader>

    <div v-if="error" class="notice" role="alert">
      <p>Não foi possível carregar as personas. {{ error.message }}</p>
      <button type="button" class="btn btn-ghost btn-sm" @click="refresh()">Tentar de novo</button>
    </div>
    <p v-else-if="loading" class="muted" role="status">Carregando…</p>
    <AdminCard v-else-if="!data.length">
      <AdminEmptyState title="Nenhuma persona ainda" description="Cadastre quem assina os artigos: nome, foto, cargo e bio." icon="user-check">
        <NuxtLink to="/admin/personas/novo" class="btn btn-sm">Nova persona</NuxtLink>
      </AdminEmptyState>
    </AdminCard>
    <ul v-else class="grid" aria-label="Personas">
      <li v-for="p in data" :key="p.id" class="persona" :class="{ off: !p.is_active }" data-testid="persona-card">
        <div class="top">
          <AuthorAvatar :name="p.name" :src="p.avatar_url" :focus="p.avatar_focus" :size="56" />
          <div class="id">
            <h2 class="name"><NuxtLink :to="`/admin/personas/${p.id}`" class="stretched">{{ p.name }}</NuxtLink></h2>
            <p v-if="p.role" class="role">{{ p.role }}</p>
          </div>
          <span class="badge" :class="p.is_active ? 'on' : 'inactive'">{{ p.is_active ? 'Ativa' : 'Inativa' }}</span>
        </div>
        <p class="cats">
          <template v-if="p.categories.length">{{ p.categories.map((c) => c.name).join(', ') }}</template>
          <template v-else>Todas as categorias</template>
        </p>
        <p class="count">{{ articleCountLabel(p.article_count) }}</p>
      </li>
    </ul>
  </div>
</template>

<style scoped>
.grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(100%, 300px), 1fr)); gap: 16px; padding: 0; list-style: none; }
.persona { position: relative; display: grid; gap: 10px; padding: 18px; border: 1px solid var(--line); border-radius: var(--radius); background: var(--white); min-width: 0; }
.persona:hover, .persona:focus-within { border-color: var(--forest); }
.persona.off { opacity: 0.75; }
.top { display: flex; align-items: center; gap: 12px; }
.id { flex: 1; min-width: 0; }
.name { font-size: 16px; font-weight: 650; overflow-wrap: anywhere; }
.stretched { color: var(--ink); }
.stretched::after { content: ''; position: absolute; inset: 0; }
.stretched:focus-visible { outline: 3px solid var(--green); outline-offset: 4px; }
.role { font-size: 13px; color: var(--muted); overflow-wrap: anywhere; }
.badge { padding: 3px 10px; border-radius: 999px; font-size: 12px; font-weight: 650; background: var(--mint); color: var(--forest); }
.badge.inactive { background: #eceeea; color: var(--muted); }
.cats { font-size: 13.5px; overflow-wrap: anywhere; }
.count { font-size: 13px; color: var(--muted); }
.muted { color: var(--muted); }
.notice { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 14px 16px; border-radius: var(--a-radius); background: var(--a-danger-bg); color: var(--a-danger); }
</style>
