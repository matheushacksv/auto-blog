<script setup lang="ts">
/** Mini-diagrama do fluxo: ícones dos kinds em sequência, para a lista e os templates. */
import type { WorkflowKind } from '~~/shared/types/workflows'
import { KIND_META } from '~/utils/workflows'

const props = withDefaults(defineProps<{ kinds: WorkflowKind[]; max?: number }>(), { max: 8 })
const shown = computed(() => props.kinds.slice(0, props.max))
const rest = computed(() => Math.max(0, props.kinds.length - shown.value.length))
const description = computed(() => {
  const names = props.kinds.map((k) => KIND_META[k]?.label ?? k)
  return names.length ? `Etapas: ${names.join(' → ')}` : 'Fluxo sem etapas'
})
</script>

<template>
  <span class="mini" role="img" :aria-label="description" :title="description">
    <template v-for="(kind, i) in shown" :key="`${kind}-${i}`">
      <AppIcon v-if="i" name="chevron-right" :size="11" class="sep" aria-hidden="true" />
      <span class="chip" :class="`k-${kind}`" aria-hidden="true"><AppIcon :name="KIND_META[kind]?.icon ?? 'bot'" :size="13" /></span>
    </template>
    <span v-if="rest" class="rest" aria-hidden="true">+{{ rest }}</span>
  </span>
</template>

<style scoped>
.mini { display: inline-flex; flex-wrap: wrap; align-items: center; gap: 2px; }
.chip { display: inline-flex; align-items: center; justify-content: center; width: 24px; height: 24px; border-radius: 7px; background: #eef0ed; color: #4a524c; }
.sep { color: #9aa59d; }
.rest { margin-left: 2px; font-size: 11px; font-weight: 700; color: var(--muted); }
.k-research { background: var(--a-info-bg); color: var(--a-info); }
.k-draft { background: #eceeea; color: #3c443e; }
.k-rewrite { background: #f3ecff; color: #5f3d99; }
.k-image { background: #fff0dc; color: #8a5310; }
.k-review { background: var(--mint); color: var(--forest); }
.k-approval { background: #e6f4f1; color: #0f6b5c; }
.k-publish { background: #dff0ff; color: #155e8c; }
</style>
