<script setup lang="ts">
const props = defineProps<{ title: string; url: string }>()

const copied = ref(false)
let timer: ReturnType<typeof setTimeout> | undefined

const linkedin = computed(() => `https://www.linkedin.com/sharing/share-offsite/?url=${encodeURIComponent(props.url)}`)
const whatsapp = computed(() => `https://wa.me/?text=${encodeURIComponent(`${props.title} ${props.url}`)}`)

async function copy() {
  try {
    await navigator.clipboard.writeText(props.url)
    copied.value = true
    clearTimeout(timer)
    timer = setTimeout(() => (copied.value = false), 2000)
  } catch {
    // Sem permissão de clipboard: o link continua na barra do navegador.
  }
}
onBeforeUnmount(() => clearTimeout(timer))
</script>

<template>
  <div class="share">
    <span class="share-label">Compartilhar</span>
    <a class="share-btn" :href="linkedin" target="_blank" rel="noopener noreferrer" aria-label="Compartilhar no LinkedIn">
      <AppIcon name="linkedin" :size="17" />
    </a>
    <a class="share-btn" :href="whatsapp" target="_blank" rel="noopener noreferrer" aria-label="Compartilhar no WhatsApp">
      <AppIcon name="message-circle" :size="17" />
    </a>
    <button class="share-btn" type="button" :aria-label="copied ? 'Link copiado' : 'Copiar link'" @click="copy">
      <AppIcon :name="copied ? 'check' : 'link'" :size="17" />
    </button>
    <span class="sr-only" aria-live="polite">{{ copied ? 'Link copiado' : '' }}</span>
  </div>
</template>

<style scoped>
.share {
  display: flex;
  align-items: center;
  gap: 8px;
}
.share-label {
  margin-right: 4px;
  font-size: 13px;
  font-weight: 600;
  color: var(--muted);
}
.share-btn {
  display: grid;
  place-items: center;
  width: 38px;
  height: 38px;
  border: 1px solid var(--line);
  border-radius: 999px;
  background: var(--white);
  color: var(--forest);
  transition: border-color 0.2s, background 0.2s, color 0.2s;
}
.share-btn:hover {
  border-color: var(--forest);
  background: var(--forest);
  color: #fff;
}
</style>
