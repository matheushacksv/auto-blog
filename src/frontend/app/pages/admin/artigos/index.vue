<script setup lang="ts">
import type { ArticleListItem } from '~~/shared/types/api'
import type { Paginated } from '~~/shared/types/api'
import type { CategoryWithCount } from '~~/shared/types/content'
import type { AdminColumn, AdminSort } from '~/components/admin/AdminDataTable.vue'
import { formatDateTime } from '~/utils/admin'
import { DEFAULT_ORDERING, displayStatus, listStateToQuery, parseListQuery, type ListState } from '~/utils/admin-content'

definePageMeta({ layout: 'admin' })
useHead({ title: 'Artigos' })

const PAGE_SIZE = 20
const api = useAdminApi()
const route = useRoute()
const router = useRouter()

// O estado da lista mora na URL: link compartilhável e botão Voltar funcionam.
const state = computed(() => parseListQuery(route.query))
const go = (patch: Partial<ListState>, replace = false) => {
  const next = { ...state.value, page: 1, ...patch }
  return router[replace ? 'replace' : 'push']({ path: route.path, query: listStateToQuery(next) })
}

const { data, status, error, refresh } = await useAsyncData(
  'admin-articles',
  async () => {
    const s = state.value
    return api.get<Paginated<ArticleListItem>>('/articles', {
      query: {
        page: s.page,
        page_size: PAGE_SIZE,
        status: s.status, // `scheduled` é filtro do backend (staff): publicados com data futura
        origin: s.origin,
        category: s.category,
        search: s.search,
        ordering: s.ordering,
      },
    })
  },
  { server: false, default: () => ({ items: [], count: 0 }) as Paginated<ArticleListItem>, watch: [state] },
)

const { data: categories } = await useAsyncData('admin-articles-categories', () => api.get<CategoryWithCount[]>('/categories'), {
  server: false,
  default: () => [],
})

// Busca com debounce: só vira URL depois de uma pausa na digitação.
const searchText = ref(state.value.search)
let timer: ReturnType<typeof setTimeout> | undefined
watch(searchText, (v) => {
  clearTimeout(timer)
  timer = setTimeout(() => v.trim() !== state.value.search && go({ search: v.trim() }, true), 300)
})
watch(() => state.value.search, (v) => (searchText.value = v))
onBeforeUnmount(() => clearTimeout(timer))

const statusOptions = [
  { value: 'draft', label: 'Rascunho' },
  { value: 'review', label: 'Em revisão' },
  { value: 'published', label: 'Publicado' },
  { value: 'scheduled', label: 'Agendado' },
  { value: 'archived', label: 'Arquivado' },
]
const originOptions = [
  { value: 'human', label: 'Equipe' },
  { value: 'ai', label: 'IA' },
]
const categoryOptions = computed(() => categories.value.map((c) => ({ value: c.slug, label: c.name })))

const columns: AdminColumn[] = [
  { key: 'title', label: 'Título', sortable: true },
  { key: 'status', label: 'Status' },
  { key: 'origin', label: 'Origem' },
  { key: 'category', label: 'Categoria' },
  { key: 'published_at', label: 'Publicado', sortable: true },
  { key: 'updated_at', label: 'Atualizado' },
]

// O backend só ordena títulos A-Z e datas da mais recente: "Atualizado" é coluna informativa e a
// ordem por edição fica no seletor (a coluna "Publicado" e o título ordenam pelo cabeçalho).
const orderingOptions = [
  { value: '-updated_at', label: 'Última edição' },
  { value: '-published_at', label: 'Publicação mais recente' },
  { value: '-created_at', label: 'Criação mais recente' },
  { value: 'title', label: 'Título (A-Z)' },
]
const sort = computed<AdminSort | null>(() => {
  const o = state.value.ordering
  if (o === 'title') return { key: 'title', dir: 'asc' }
  if (o === '-published_at') return { key: 'published_at', dir: 'desc' }
  return null
})
function onSort(s: AdminSort | null) {
  if (!s || (s.key === 'title' && s.dir === 'desc')) return go({ ordering: DEFAULT_ORDERING })
  go({ ordering: s.key === 'title' ? 'title' : `-${s.key}` })
}

const totalPages = computed(() => Math.max(1, Math.ceil(data.value.count / PAGE_SIZE)))
const filtered = computed(() => !!(state.value.search || state.value.status || state.value.origin || state.value.category))
const open = (a: ArticleListItem) => navigateTo(`/admin/artigos/${a.slug}`)
</script>

<template>
  <div>
    <AdminPageHeader title="Artigos" subtitle="Todos os artigos, de qualquer status e origem.">
      <template #actions>
        <NuxtLink to="/admin/artigos/novo" class="btn btn-sm"><AppIcon name="plus" :size="16" />Novo artigo</NuxtLink>
      </template>
    </AdminPageHeader>

    <form class="filters" role="search" aria-label="Filtrar artigos" @submit.prevent>
      <AdminField label="Buscar">
        <AdminInput v-model="searchText" type="search" placeholder="Título ou resumo" />
      </AdminField>
      <AdminField label="Status">
        <AdminSelect :model-value="state.status" :options="statusOptions" placeholder="Todos" @update:model-value="go({ status: String($event ?? '') })" />
      </AdminField>
      <AdminField label="Origem">
        <AdminSelect :model-value="state.origin" :options="originOptions" placeholder="Todas" @update:model-value="go({ origin: String($event ?? '') })" />
      </AdminField>
      <AdminField label="Categoria">
        <AdminSelect :model-value="state.category" :options="categoryOptions" placeholder="Todas" @update:model-value="go({ category: String($event ?? '') })" />
      </AdminField>
      <AdminField label="Ordenar por">
        <AdminSelect :model-value="state.ordering" :options="orderingOptions" @update:model-value="go({ ordering: String($event ?? DEFAULT_ORDERING) })" />
      </AdminField>
    </form>

    <div v-if="error" class="notice" role="alert">
      <p>Não foi possível carregar os artigos. {{ error.message }}</p>
      <button type="button" class="btn btn-ghost btn-sm" @click="refresh()">Tentar de novo</button>
    </div>

    <AdminDataTable
      v-else
      :columns="columns"
      :rows="data.items"
      :loading="status === 'pending' && !data.items.length"
      :sort="sort"
      clickable
      caption="Artigos"
      @update:sort="onSort"
      @row-click="open"
    >
      <template #cell-title="{ row }">
        <NuxtLink :to="`/admin/artigos/${row.slug}`" class="title" @click.stop>{{ row.title }}</NuxtLink>
        <small class="slug">/{{ row.slug }}</small>
      </template>
      <template #cell-status="{ row }"><AdminStatusBadge :status="displayStatus(row.status, row.published_at)" /></template>
      <template #cell-origin="{ row }"><AdminStatusBadge :status="row.origin" :label="row.origin === 'ai' ? 'IA' : 'Equipe'" /></template>
      <template #cell-category="{ row }">{{ row.category?.name ?? '—' }}</template>
      <template #cell-published_at="{ row }">{{ formatDateTime(row.published_at) || '—' }}</template>
      <template #cell-updated_at="{ row }">{{ formatDateTime(row.updated_at) || '—' }}</template>
      <template #empty>
        <AdminEmptyState
          :title="filtered ? 'Nenhum artigo com esses filtros' : 'Nenhum artigo ainda'"
          :description="filtered ? 'Limpe os filtros ou tente outra busca.' : 'Escreva o primeiro ou peça a um agente de IA.'"
          icon="file-text"
        >
          <NuxtLink v-if="filtered" :to="route.path" class="btn btn-ghost btn-sm">Limpar filtros</NuxtLink>
          <NuxtLink v-else to="/admin/artigos/novo" class="btn btn-sm">Novo artigo</NuxtLink>
        </AdminEmptyState>
      </template>
    </AdminDataTable>

    <AdminPagination :page="state.page" :total-pages="totalPages" :total="data.count" @update:page="go({ page: $event })" />
  </div>
</template>

<style scoped>
.filters { display: grid; grid-template-columns: minmax(0, 2fr) repeat(3, minmax(0, 1fr)) minmax(0, 1.3fr); gap: 12px; margin: 20px 0; }
.title { display: block; font-weight: 600; color: var(--ink); }
.title:hover { color: var(--forest); text-decoration: underline; }
.slug { display: block; margin-top: 2px; color: var(--muted); font-size: 12.5px; overflow-wrap: anywhere; }
.notice { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 14px 16px; border-radius: var(--a-radius); background: var(--a-danger-bg); color: var(--a-danger); }
@media (max-width: 800px) { .filters { grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); } }
</style>
