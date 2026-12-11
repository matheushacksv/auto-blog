<script setup lang="ts">
import type { IconName } from '~/utils/icons'

/** Estado vazio: ícone, título, descrição e (slot default) a ação, ex.: botão "Novo artigo". */
defineProps<{ title: string; description?: string; icon?: IconName }>()
</script>

<template>
  <div class="empty">
    <AppIcon v-if="icon" :name="icon" :size="32" />
    <p class="title">{{ title }}</p>
    <p v-if="description" class="desc">{{ description }}</p>
    <div v-if="$slots.default" class="action"><slot /></div>
  </div>
</template>

<style scoped>
.empty { display: flex; flex-direction: column; align-items: center; gap: 6px; padding: 48px 20px; text-align: center; color: var(--muted); }
.title { font-size: 16px; font-weight: 650; color: var(--ink); }
.desc { max-width: 46ch; font-size: 14px; }
.action { margin-top: 12px; }
</style>
