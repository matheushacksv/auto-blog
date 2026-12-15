<script setup lang="ts">
import type { AvatarFocus } from '~~/shared/types/personas'
import { avatarImageStyle } from '~/utils/personas'

/**
 * Avatar circular da persona, com enquadramento (`focus`): posição e zoom aplicados por CSS, sem
 * recortar o arquivo. Sem foto (ou se ela falhar), as iniciais.
 */
const props = withDefaults(defineProps<{ name: string; src?: string | null; size?: number; focus?: AvatarFocus | null }>(), {
  src: null,
  size: 46,
  focus: null,
})
const failed = ref(false)
watch(() => props.src, () => (failed.value = false))
const style = computed(() => ({ width: `${props.size}px`, height: `${props.size}px`, fontSize: `${Math.round(props.size * 0.33)}px` }))
const imgStyle = computed(() => avatarImageStyle(props.focus))
</script>

<template>
  <span v-if="src && !failed" class="author-avatar" :style="style">
    <img :src="src" alt="" :style="imgStyle" loading="lazy" @error="failed = true">
  </span>
  <span v-else class="author-avatar initials" aria-hidden="true" :style="style">{{ initials(name) }}</span>
</template>

<style scoped>
.author-avatar {
  display: block;
  flex: none;
  overflow: hidden;
  border-radius: 50%;
  background: var(--mint);
}
.author-avatar img {
  display: block;
  width: 100%;
  height: 100%;
  object-fit: cover;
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
