<script setup lang="ts">
import type { AgentDocument } from '~~/shared/types/agents'

const props = defineProps<{ documents: AgentDocument[]; saving: boolean; error?: string }>()
const files = defineModel<File[]>('files', { required: true })
const removed = defineModel<number[]>('removed', { required: true })
const picker = ref<HTMLInputElement>()
const warning = ref('')
const dragging = ref(false)
const count = computed(() => props.documents.length - removed.value.length + files.value.length)
const size = (bytes: number) => bytes < 1048576 ? `${Math.ceil(bytes / 1024)} KB` : `${(bytes / 1048576).toFixed(1)} MB`

function add(list?: FileList | null) {
  dragging.value = false
  if (!list?.length || props.saving) return
  warning.value = ''
  const incoming = [...list]
  const next = [...files.value, ...incoming]
  const invalid = incoming.find(file => !/\.(txt|md|pdf|docx)$/i.test(file.name) || !file.size || file.size > 5 * 1024 * 1024)
  if (invalid) warning.value = `Confira o formato e o tamanho de ${invalid.name}. O arquivo precisa ter conteúdo.`
  else if (count.value + incoming.length > 10) warning.value = 'Cada agente pode ter até 10 documentos.'
  else if (next.reduce((total, file) => total + file.size, 0) > 20 * 1024 * 1024) warning.value = 'Envie até 20 MB de cada vez.'
  else files.value = next
  if (picker.value) picker.value.value = ''
}
function toggle(id: number) {
  removed.value = removed.value.includes(id) ? removed.value.filter(item => item !== id) : [...removed.value, id]
  warning.value = ''
}
function discard(index: number) {
  files.value = files.value.filter((_, i) => index !== i)
  warning.value = ''
}
</script>

<template>
  <section class="knowledge" aria-label="Base de conhecimento">
    <header>
      <h3>Base de conhecimento</h3>
      <span class="count">{{ count }}/10</span>
    </header>
    <p>O agente busca trechos pelo tema e envia os mais relevantes ao modelo de IA.</p>
    <input ref="picker" type="file" hidden multiple accept=".pdf,.docx,.txt,.md" @change="add(picker?.files)">
    <button type="button" class="drop" :class="{ dragging }" :disabled="saving"
      @click="picker?.click()" @dragover.prevent="dragging = true" @dragleave="dragging = false" @drop.prevent="add($event.dataTransfer?.files)">
      <AppIcon name="upload" :size="21" />
      <span><strong>Adicionar documentos</strong> ou arraste aqui</span>
      <small>PDF com texto, DOCX, TXT ou MD · até 5 MB por arquivo</small>
    </button>
    <ul v-if="documents.length || files.length">
      <li v-for="doc in documents" :key="doc.id" :class="{ removed: removed.includes(doc.id) }">
        <AppIcon name="file-text" />
        <span>{{ doc.name }}</span>
        <small>{{ removed.includes(doc.id) ? 'Remover ao salvar' : size(doc.size) }}</small>
        <button type="button" :disabled="saving" :aria-label="(removed.includes(doc.id) ? 'Desfazer remoção de ' : 'Remover ') + doc.name" @click="toggle(doc.id)">
          <template v-if="removed.includes(doc.id)">Desfazer</template>
          <AppIcon v-else name="trash" />
        </button>
      </li>
      <li v-for="(file, index) in files" :key="'file-' + index">
        <AppIcon name="file-text" />
        <span>{{ file.name }}</span>
        <small>Novo · {{ size(file.size) }}</small>
        <button type="button" :disabled="saving" :aria-label="'Descartar ' + file.name" @click="discard(index)"><AppIcon name="x" /></button>
      </li>
    </ul>
    <p v-if="warning || error" role="alert">{{ warning || error }}</p>
  </section>
</template>

<style scoped>
.knowledge { display: grid; gap: 9px; min-width: 0; }
header, li { display: flex; align-items: center; gap: 8px; }
h3 { font-size: 15px; font-weight: 650; }
.count { color: var(--forest); background: var(--mint); padding: 2px 8px; border-radius: 12px; font-size: 12px; }
p, small { margin: 0; font-size: 12px; line-height: 1.45; color: var(--muted); }
.drop { display: grid; justify-items: center; gap: 5px; padding: 16px 10px; color: var(--forest); font: inherit; font-size: 13px; background: #f6faf7; border: 1px dashed #91ac99; border-radius: 10px; }
.drop:hover, .drop.dragging { border-color: var(--forest); background: var(--mint); }
.drop > * { pointer-events: none; }
ul { list-style: none; margin: 0; padding: 0; }
li { font-size: 13px; border-bottom: 1px solid var(--line); padding: 4px 0; }
li span { flex: 1; overflow-wrap: anywhere; }
li button { display: flex; padding: 8px; border: none; background: transparent; color: var(--forest); }
li button:hover, [role="alert"] { color: var(--a-danger); }
.removed span { text-decoration: line-through; color: var(--muted); }
</style>
