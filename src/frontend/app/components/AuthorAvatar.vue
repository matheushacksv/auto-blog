<script setup lang="ts">
/** Avatar do autor: foto circular da persona; sem foto (ou se ela falhar), as iniciais. */
const props = withDefaults(defineProps<{ name: string; src?: string | null; size?: number }>(), { src: null, size: 46 })
const failed = ref(false)
watch(() => props.src, () => (failed.value = false))
const style = computed(() => ({ width: `${props.size}px`, height: `${props.size}px`, fontSize: `${Math.round(props.size * 0.33)}px` }))
</script>

<template>
  <img v-if="src && !failed" class="author-avatar" :src="src" alt="" :style="style" loading="lazy" @error="failed = true">
  <span v-else class="author-avatar initials" aria-hidden="true" :style="style">{{ initials(name) }}</span>
</template>

<style scoped>
.author-avatar {
  flex: none;
  border-radius: 999px;
  object-fit: cover;
  background: var(--mint);
}
.initials {
  display: grid;
  place-items: center;
  background: var(--forest);
  color: #fff;
  font-weight: 700;
  letter-spacing: 0.02em;
}
</style>
