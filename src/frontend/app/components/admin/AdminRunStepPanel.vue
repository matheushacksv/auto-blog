<script setup lang="ts">
/** Painel de saída de uma etapa da execução (usado na lateral e inline no mobile). */
import type { WorkflowStepRun } from '~~/shared/types/workflows'

defineProps<{ step: { key: string; name: string }; runs: WorkflowStepRun[]; runId?: number | null }>()
const emit = defineEmits<{ close: [] }>()
</script>

<template>
  <section class="panel" aria-label="Saída da etapa">
    <header class="head">
      <div class="titles">
        <p class="eyebrow">{{ step.key }}</p>
        <h2>{{ step.name }}</h2>
      </div>
      <button type="button" class="btn btn-ghost btn-sm close" aria-label="Fechar saída" @click="emit('close')">
        <AppIcon name="x" :size="14" />
      </button>
    </header>
    <p v-if="!runs.length" class="muted">Esta etapa ainda não rodou.</p>
    <div v-else class="versions">
      <AdminStepRunOutput v-for="stepRun in runs" :key="stepRun.id" :run="stepRun" :run-id="runId ?? null" />
    </div>
  </section>
</template>

<style scoped>
.panel { display: grid; gap: 12px; min-width: 0; }
.head { display: flex; align-items: flex-start; justify-content: space-between; gap: 10px; }
.titles { min-width: 0; }
.eyebrow { margin: 0; font-family: ui-monospace, monospace; font-size: 11px; color: var(--muted); }
h2 { margin: 2px 0 0; font-size: 17px; font-weight: 650; letter-spacing: -0.02em; overflow-wrap: anywhere; }
.close { flex: 0 0 auto; }
.versions { display: grid; gap: 18px; }
.muted { margin: 0; color: var(--muted); font-size: 14px; }
</style>
