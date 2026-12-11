<script setup lang="ts">
/** Número grande + rótulo (painel). Com `to` vira link. `tone` destaca atenção (warn) ou problema (danger). */
defineProps<{
  label: string
  value: number | string | null | undefined
  hint?: string
  to?: string
  tone?: 'default' | 'warn' | 'danger'
}>()

const NuxtLink = resolveComponent('NuxtLink')
</script>

<template>
  <component :is="to ? NuxtLink : 'div'" :to="to" class="stat" :class="[tone && `tone-${tone}`, { link: to }]">
    <span class="value">{{ value ?? '–' }}</span>
    <span class="label-text">{{ label }}</span>
    <span v-if="hint" class="hint">{{ hint }}</span>
  </component>
</template>

<style scoped>
.stat { display: flex; flex-direction: column; gap: 2px; padding: 18px 20px; background: var(--white); border: 1px solid var(--line); border-radius: var(--radius); }
.link:hover { border-color: var(--green); }
.value { font-size: 34px; font-weight: 650; letter-spacing: -0.04em; line-height: 1.1; color: var(--ink); }
.label-text { font-size: 13px; font-weight: 600; color: var(--muted); }
.hint { font-size: 12px; color: var(--muted); }
.tone-warn .value { color: var(--a-warn); }
.tone-danger .value { color: var(--a-danger); }
</style>
