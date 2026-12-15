<script setup lang="ts" generic="T extends Record<string, any>">
/**
 * Tabela de dados.
 *
 *   <AdminDataTable :columns="cols" :rows="items" :loading="pending" v-model:sort="sort" clickable
 *     caption="Artigos" @row-click="(r) => navigateTo(`/admin/artigos/${r.id}`)">
 *     <template #cell-status="{ row }"><AdminStatusBadge :status="row.status" /></template>
 *     <template #actions="{ row }"><button @click="ask(row)">Excluir</button></template>
 *     <template #empty><AdminEmptyState title="Nenhum artigo" /></template>
 *   </AdminDataTable>
 *
 * - `columns`: `{ key, label, sortable?, align?, width? }`; a célula mostra `row[key]`
 *   ou o slot `cell-<key>` (props `{ row, value }`).
 * - Ordenação é só visual: o cabeçalho sortable vira botão e emite `update:sort`
 *   (`{ key, dir } | null`; clique cicla asc -> desc -> sem ordem). Quem usa ordena/pede ao backend.
 * - `clickable`: linhas focáveis; clique ou Enter emitem `row-click`. O slot `actions`
 *   (última coluna) não dispara o clique da linha.
 * - `rowKey`: campo (padrão `id`) ou função que dá a chave estável da linha.
 * - `loading`: esqueleto (aria-busy); sem linhas e sem loading mostra o slot `empty`.
 */
export interface AdminColumn {
  key: string
  label: string
  sortable?: boolean
  align?: 'left' | 'right' | 'center'
  width?: string
}
export interface AdminSort {
  key: string
  dir: 'asc' | 'desc'
}

const props = withDefaults(
  defineProps<{
    columns: AdminColumn[]
    rows: T[]
    loading?: boolean
    clickable?: boolean
    rowKey?: string | ((row: T) => string | number)
    sort?: AdminSort | null
    caption?: string
  }>(),
  { rowKey: 'id' },
)
const emit = defineEmits<{ 'row-click': [row: T]; 'update:sort': [sort: AdminSort | null] }>()
const slots = useSlots()

const keyOf = (row: T, i: number) => (typeof props.rowKey === 'function' ? props.rowKey(row) : (row[props.rowKey] ?? i))
const hasActions = computed(() => !!slots.actions)
const colspan = computed(() => props.columns.length + (hasActions.value ? 1 : 0))

function toggleSort(col: AdminColumn) {
  if (!col.sortable) return
  const cur = props.sort
  if (!cur || cur.key !== col.key) emit('update:sort', { key: col.key, dir: 'asc' })
  else if (cur.dir === 'asc') emit('update:sort', { key: col.key, dir: 'desc' })
  else emit('update:sort', null)
}
const ariaSort = (col: AdminColumn) =>
  props.sort?.key === col.key ? (props.sort.dir === 'asc' ? 'ascending' : 'descending') : col.sortable ? 'none' : undefined
</script>

<template>
  <div class="wrap">
    <table class="table" :aria-busy="loading">
      <caption v-if="caption" class="sr-only">{{ caption }}</caption>
      <thead>
        <tr>
          <th v-for="c in columns" :key="c.key" scope="col" :aria-sort="ariaSort(c)" :style="{ width: c.width, textAlign: c.align }">
            <button v-if="c.sortable" type="button" class="sort" @click="toggleSort(c)">
              {{ c.label }}
              <AppIcon v-if="sort?.key === c.key" :name="sort.dir === 'asc' ? 'chevron-up' : 'chevron-down'" :size="14" />
            </button>
            <template v-else>{{ c.label }}</template>
          </th>
          <th v-if="hasActions" scope="col" class="actions-col"><span class="sr-only">Ações</span></th>
        </tr>
      </thead>
      <tbody v-if="loading">
        <tr v-for="n in 5" :key="n" class="skeleton" aria-hidden="true">
          <td v-for="c in columns" :key="c.key"><span class="bar" /></td>
          <td v-if="hasActions"><span class="bar" /></td>
        </tr>
      </tbody>
      <tbody v-else-if="rows.length">
        <tr
          v-for="(row, i) in rows"
          :key="keyOf(row, i)"
          :class="{ clickable }"
          :tabindex="clickable ? 0 : undefined"
          @click="clickable && emit('row-click', row)"
          @keydown.enter.self="clickable && emit('row-click', row)"
        >
          <td v-for="c in columns" :key="c.key" :style="{ textAlign: c.align }">
            <slot :name="`cell-${c.key}`" :row="row" :value="row[c.key]">{{ row[c.key] ?? '' }}</slot>
          </td>
          <td v-if="hasActions" class="actions-col" @click.stop @keydown.enter.stop><slot name="actions" :row="row" /></td>
        </tr>
      </tbody>
      <tbody v-else>
        <tr>
          <td :colspan="colspan" class="empty-cell">
            <slot name="empty"><AdminEmptyState title="Nada por aqui ainda" /></slot>
          </td>
        </tr>
      </tbody>
    </table>
  </div>
</template>

<style scoped>
.wrap { position: relative; overflow-x: auto; background: var(--white); border: 1px solid var(--line); border-radius: var(--radius); }
.table { width: 100%; border-collapse: collapse; font-size: 14px; }
th { padding: 12px 16px; text-align: left; font-size: 12px; font-weight: 700; letter-spacing: 0.06em; text-transform: uppercase; color: var(--muted); background: #fafaf8; border-bottom: 1px solid var(--line); white-space: nowrap; }
td { padding: 14px 16px; border-bottom: 1px solid var(--line); vertical-align: middle; }
tbody tr:last-child td { border-bottom: 0; }
.sort { display: inline-flex; align-items: center; gap: 4px; padding: 0; border: 0; background: transparent; font: inherit; letter-spacing: inherit; text-transform: inherit; color: inherit; }
.sort:hover { color: var(--ink); }
.clickable { cursor: pointer; }
.clickable:hover { background: #f7faf8; }
.clickable:focus-visible { outline: 3px solid var(--green); outline-offset: -3px; }
.actions-col { width: 1%; white-space: nowrap; text-align: right; }
.empty-cell { padding: 0; }
.bar { display: block; height: 14px; border-radius: 6px; background: linear-gradient(90deg, #eceeea, #f6f7f5, #eceeea); background-size: 200% 100%; animation: shimmer 1.4s infinite linear; }
@keyframes shimmer { to { background-position: -200% 0; } }
</style>
