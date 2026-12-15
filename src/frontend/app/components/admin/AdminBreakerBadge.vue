<script setup lang="ts">
import { pausedBadge, recentFailures, type BreakerState } from '~/utils/breaker'

/** Selo vermelho "Pausado: N falhas seguidas" ou, antes de pausar, aviso discreto "N falha(s) recente(s)". */
const props = defineProps<{ item: BreakerState }>()
const paused = computed(() => !!props.item.paused_at)
const recent = computed(() => recentFailures(props.item))
</script>

<template>
  <span v-if="paused" class="breaker-badge" data-testid="breaker-badge" :title="item.paused_reason || undefined">
    <AppIcon name="triangle-alert" :size="13" />{{ pausedBadge(item) }}
  </span>
  <small v-else-if="recent" class="breaker-recent" data-testid="breaker-recent">{{ recent }}</small>
</template>

<style scoped>
.breaker-badge { display: inline-flex; align-items: center; gap: 5px; padding: 3px 10px; border-radius: 999px; background: var(--a-danger-bg); color: var(--a-danger); font-size: 12px; font-weight: 650; white-space: nowrap; }
.breaker-recent { display: block; margin-top: 2px; font-size: 12px; color: var(--a-warn); font-weight: 600; }
</style>
