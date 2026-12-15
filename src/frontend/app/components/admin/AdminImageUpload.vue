<script setup lang="ts">
import type { Media } from '~~/shared/types/content'
import { AdminApiError } from '~/composables/useAdminApi'
import { checkImageFile, MEDIA_ACCEPT } from '~/utils/media'

/**
 * Imagem por envio (arrastar ou clicar) ou por URL colada. `v-model` é a URL ('' = sem imagem).
 * `shape="cover"` mostra a capa 16:9 com a ilustração de fallback pelo `slug`; `avatar`, um círculo
 * pequeno. Dentro de `AdminField` o rótulo aponta para o botão de envio.
 */
const props = withDefaults(
  defineProps<{ modelValue: string; shape?: 'cover' | 'avatar'; slug?: string; name?: string; id?: string; invalid?: boolean }>(),
  { shape: 'cover', slug: 'sem-titulo', name: '' },
)
const emit = defineEmits<{ 'update:modelValue': [url: string] }>()

const api = useAdminApi()
const { aria } = useAdminField(props)
const file = ref<HTMLInputElement>()
const progress = ref<number | null>(null)
const error = ref('')
const dragging = ref(false)
const failed = ref(false)
watch(() => props.modelValue, () => (failed.value = false))

async function send(f: File | undefined) {
  if (!f) return
  error.value = checkImageFile(f) ?? ''
  if (error.value) return
  progress.value = 0
  try {
    const media = await api.upload<Media>(f, (p) => (progress.value = p))
    emit('update:modelValue', media.url)
  } catch (e) {
    error.value = e instanceof AdminApiError ? e.message : 'Falha no envio.'
  } finally {
    progress.value = null
    if (file.value) file.value.value = ''
  }
}
const onPick = (e: Event) => send((e.target as HTMLInputElement).files?.[0])
function onDrop(e: DragEvent) {
  dragging.value = false
  send(e.dataTransfer?.files?.[0])
}
</script>

<template>
  <div class="up" :class="shape">
    <div class="preview">
      <template v-if="shape === 'cover'">
        <ArticleCover :slug="slug || 'sem-titulo'" :src="modelValue || null" />
      </template>
      <template v-else>
        <img v-if="modelValue && !failed" :src="modelValue" alt="" class="avatar" @error="failed = true">
        <span v-else class="avatar initials" aria-hidden="true">{{ initials(name) }}</span>
      </template>
    </div>

    <div class="controls">
      <div
        class="drop"
        :class="{ over: dragging }"
        @dragenter.prevent="dragging = true"
        @dragover.prevent="dragging = true"
        @dragleave.prevent="dragging = false"
        @drop.prevent="onDrop"
      >
        <button v-bind="aria" type="button" class="btn btn-ghost btn-sm" :disabled="progress !== null" @click="file?.click()">
          <AppIcon name="upload" :size="16" />{{ modelValue ? 'Trocar imagem' : 'Enviar imagem' }}
        </button>
        <span class="or">ou arraste um arquivo aqui</span>
        <button v-if="modelValue" type="button" class="btn btn-ghost btn-sm" @click="emit('update:modelValue', '')">
          <AppIcon name="trash" :size="16" />Remover
        </button>
        <input ref="file" type="file" class="sr-only" :accept="MEDIA_ACCEPT" tabindex="-1" aria-hidden="true" @change="onPick">
      </div>

      <div v-if="progress !== null" class="bar" role="progressbar" aria-label="Enviando imagem" :aria-valuenow="progress" aria-valuemin="0" aria-valuemax="100">
        <span :style="{ width: `${progress}%` }" />
      </div>
      <p v-if="error" class="err" role="alert">{{ error }}</p>

      <input
        class="a-control"
        type="url"
        :value="modelValue"
        placeholder="Ou cole o endereço (URL) de uma imagem"
        aria-label="URL da imagem"
        @input="emit('update:modelValue', ($event.target as HTMLInputElement).value)"
      >
    </div>
  </div>
</template>

<style scoped>
.up { display: grid; grid-template-columns: 220px minmax(0, 1fr); gap: 16px; align-items: start; }
.up.avatar { grid-template-columns: 72px minmax(0, 1fr); align-items: center; }
.preview .avatar { display: block; width: 72px; height: 72px; border-radius: 50%; object-fit: cover; }
.preview .initials { display: grid; place-items: center; background: var(--mint); color: var(--forest); font-size: 22px; font-weight: 700; }
.controls { display: grid; gap: 10px; min-width: 0; }
.drop { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; padding: 12px; border: 1.5px dashed #c9d0ca; border-radius: var(--a-radius); }
.drop.over { border-color: var(--green); background: #f0faf4; }
.or { font-size: 13px; color: var(--muted); }
.bar { height: 6px; overflow: hidden; border-radius: 3px; background: #e5e8e4; }
.bar span { display: block; height: 100%; background: var(--green); transition: width 0.15s; }
.err { font-size: 12.5px; font-weight: 600; color: var(--a-danger); }
@media (max-width: 640px) { .up { grid-template-columns: minmax(0, 1fr); } }
</style>
