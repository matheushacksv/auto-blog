<script setup lang="ts">
/** Selo do tipo de execução: "Fluxo" (azul) ou "Agente" (verde). Ícone + texto: a cor nunca é o único sinal. */
import type { ExecutionType } from '~~/shared/types/agents'

const props = defineProps<{ type: ExecutionType }>()
const info = computed(() => (props.type === 'workflow' ? { label: 'Fluxo', icon: 'workflow' as const } : { label: 'Agente', icon: 'bot' as const }))
</script>

<template>
  <span class="chip" :class="`t-${type}`" :data-type="type"><AppIcon :name="info.icon" :size="13" />{{ info.label }}</span>
</template>

<style scoped>
.chip { display: inline-flex; align-items: center; gap: 6px; padding: 3px 10px; border-radius: var(--a-radius); font-size: 12px; font-weight: 650; white-space: nowrap; }
.t-workflow { background: var(--a-info-bg); color: var(--a-info); }
.t-agent { background: var(--mint); color: var(--forest); }
</style>
