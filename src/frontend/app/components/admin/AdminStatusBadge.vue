<script setup lang="ts">
/**
 * Selo de status (artigos e execuções) em pt-BR. Cor nunca é o único sinal:
 * sempre há o texto. Status desconhecido aparece cru, em cinza.
 */
const props = defineProps<{ status: string; label?: string }>()

type Tone = 'neutral' | 'warn' | 'good' | 'info' | 'bad'
const MAP: Record<string, { label: string; tone: Tone }> = {
  draft: { label: 'Rascunho', tone: 'neutral' },
  review: { label: 'Em revisão', tone: 'warn' },
  published: { label: 'Publicado', tone: 'good' },
  archived: { label: 'Arquivado', tone: 'neutral' },
  scheduled: { label: 'Agendado', tone: 'info' },
  pending: { label: 'Na fila', tone: 'neutral' },
  running: { label: 'Em execução', tone: 'info' },
  waiting: { label: 'Aguardando aprovação', tone: 'warn' },
  succeeded: { label: 'Concluído', tone: 'good' },
  failed: { label: 'Falhou', tone: 'bad' },
  cancelled: { label: 'Cancelado', tone: 'neutral' },
  skipped: { label: 'Pulada', tone: 'neutral' },
}
const info = computed(() => MAP[props.status] ?? { label: props.status, tone: 'neutral' as Tone })
</script>

<template>
  <span class="badge" :class="`tone-${info.tone}`" :data-status="status">
    <span class="dot" aria-hidden="true" />{{ label ?? info.label }}
  </span>
</template>

<style scoped>
.badge { display: inline-flex; align-items: center; gap: 7px; padding: 3px 10px; border-radius: 999px; font-size: 12px; font-weight: 650; white-space: nowrap; }
.dot { width: 7px; height: 7px; border-radius: 50%; background: currentColor; }
.tone-neutral { background: #eceeea; color: #4a524c; }
.tone-warn { background: var(--a-warn-bg); color: var(--a-warn); }
.tone-good { background: var(--mint); color: var(--forest); }
.tone-info { background: var(--a-info-bg); color: var(--a-info); }
.tone-bad { background: var(--a-danger-bg); color: var(--a-danger); }
</style>
