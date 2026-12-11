<script setup lang="ts">
/** Região de avisos (usada pelo layout admin; alimentada por `useToast()`). Leitores de tela anunciam em polite. */
const { toasts, dismiss } = useToast()
const ICON = { success: 'circle-check', error: 'circle-x', info: 'info' } as const
</script>

<template>
  <div class="toasts" aria-live="polite" aria-relevant="additions" role="region" aria-label="Avisos">
    <div v-for="t in toasts" :key="t.id" class="toast" :class="`k-${t.kind}`">
      <AppIcon :name="ICON[t.kind]" :size="18" />
      <p>{{ t.message }}</p>
      <button type="button" class="close" aria-label="Fechar aviso" @click="dismiss(t.id)"><AppIcon name="x" :size="16" /></button>
    </div>
  </div>
</template>

<style scoped>
.toasts { position: fixed; right: 20px; bottom: 20px; z-index: 200; display: flex; flex-direction: column; gap: 10px; width: min(380px, calc(100% - 40px)); }
.toast { display: flex; align-items: flex-start; gap: 10px; padding: 12px 14px; border-radius: var(--a-radius); background: var(--dark-1); color: #fff; box-shadow: 0 12px 34px rgba(0, 0, 0, 0.3); font-size: 14px; border-left: 4px solid var(--green); }
.toast p { flex: 1; }
.k-error { border-left-color: #f87171; }
.k-info { border-left-color: #7aa7ff; }
.k-success svg:first-child { color: var(--green); }
.k-error svg:first-child { color: #f87171; }
.close { padding: 2px; border: 0; background: transparent; color: var(--on-dark-muted); }
.close:hover { color: #fff; }
</style>
