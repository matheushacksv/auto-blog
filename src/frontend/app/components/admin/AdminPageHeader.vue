<script setup lang="ts">
/**
 * Cabeçalho de página do admin: <h1> + subtítulo e, à direita, ações.
 * Slots: `actions` (botões), default (conteúdo extra abaixo do título, ex.: filtros).
 */
defineProps<{ title: string; subtitle?: string }>()
</script>

<template>
  <header class="page-header">
    <div class="row">
      <div class="titles">
        <h1>{{ title }}</h1>
        <p v-if="subtitle" class="subtitle">{{ subtitle }}</p>
      </div>
      <div v-if="$slots.actions" class="actions"><slot name="actions" /></div>
    </div>
    <slot />
  </header>
</template>

<style scoped>
.page-header { margin-bottom: 24px; }
.row { display: flex; flex-wrap: wrap; align-items: flex-start; justify-content: space-between; gap: 16px; }
h1 { font-size: clamp(24px, 3vw, 32px); font-weight: 630; letter-spacing: -0.03em; line-height: 1.15; }
.subtitle { margin-top: 6px; color: var(--muted); font-size: 15px; max-width: 70ch; }
.actions { display: flex; flex-wrap: wrap; gap: 10px; }
</style>
