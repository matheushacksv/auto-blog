<script setup lang="ts">
/** Cartão branco. Slots: default, `actions` (ao lado do título). `flush` tira o padding (tabelas). */
defineProps<{ title?: string; flush?: boolean }>()
</script>

<template>
  <section class="card" :class="{ flush }">
    <header v-if="title || $slots.actions" class="head">
      <h2 v-if="title">{{ title }}</h2>
      <div v-if="$slots.actions" class="head-actions"><slot name="actions" /></div>
    </header>
    <div class="body"><slot /></div>
  </section>
</template>

<style scoped>
.card { background: var(--white); border: 1px solid var(--line); border-radius: var(--radius); overflow: hidden; }
.head { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 16px 20px; border-bottom: 1px solid var(--line); }
h2 { font-size: 16px; font-weight: 650; letter-spacing: -0.01em; }
.body { padding: 20px; }
.flush .body { padding: 0; }
</style>
