<script setup lang="ts">
/**
 * Paginação numérica. `v-model:page` (1-based) + `totalPages`. Some quando há
 * uma página só. Janela de 5 números em torno da atual, com primeira/última.
 */
const props = defineProps<{ page: number; totalPages: number; total?: number }>()
const emit = defineEmits<{ 'update:page': [page: number] }>()

const pages = computed<(number | '…')[]>(() => {
  const last = props.totalPages
  const set = new Set([1, last, props.page - 1, props.page, props.page + 1].filter((p) => p >= 1 && p <= last))
  const sorted = [...set].sort((a, b) => a - b)
  const out: (number | '…')[] = []
  sorted.forEach((p, i) => {
    if (i && p - sorted[i - 1]! > 1) out.push('…')
    out.push(p)
  })
  return out
})

const go = (p: number) => p >= 1 && p <= props.totalPages && p !== props.page && emit('update:page', p)
</script>

<template>
  <nav v-if="totalPages > 1" class="pagination" aria-label="Paginação">
    <span v-if="total !== undefined" class="total">{{ total }} {{ total === 1 ? 'item' : 'itens' }}</span>
    <button type="button" class="pg" :disabled="page <= 1" aria-label="Página anterior" @click="go(page - 1)">
      <AppIcon name="chevron-left" />
    </button>
    <template v-for="(p, i) in pages" :key="`${p}-${i}`">
      <span v-if="p === '…'" class="gap" aria-hidden="true">…</span>
      <button v-else type="button" class="pg" :aria-current="p === page ? 'page' : undefined" :aria-label="`Página ${p}`" @click="go(p)">
        {{ p }}
      </button>
    </template>
    <button type="button" class="pg" :disabled="page >= totalPages" aria-label="Próxima página" @click="go(page + 1)">
      <AppIcon name="chevron-right" />
    </button>
  </nav>
</template>

<style scoped>
.pagination { display: flex; flex-wrap: wrap; align-items: center; justify-content: flex-end; gap: 6px; margin-top: 16px; }
.total { margin-right: auto; font-size: 13px; color: var(--muted); }
.pg { min-width: 38px; height: 38px; padding: 0 10px; display: inline-flex; align-items: center; justify-content: center; border: 1px solid var(--line); border-radius: 8px; background: var(--white); color: var(--ink); font-size: 14px; font-weight: 600; }
.pg:hover:not(:disabled) { border-color: var(--green); }
.pg[aria-current='page'] { background: var(--black); border-color: var(--black); color: #fff; }
.pg:disabled { opacity: 0.4; cursor: not-allowed; }
.gap { padding: 0 4px; color: var(--muted); }
</style>
