<script setup lang="ts">
import type { Media } from '~~/shared/types/content'
import { AdminApiError } from '~/composables/useAdminApi'
import { readingMinutes } from '~/utils/admin-content'
import { wordCount } from '~/utils/seo'
import {
  altFromFilename, bulletList, callout, diagram, heading, imageMarkdown, insertBlock, link, orderedList, quote, table, wrapSelection,
  type Edit,
} from '~/utils/markdown-edit'
import { findMermaidFences } from '~/utils/mermaid-model'
import { checkImageFile, MEDIA_ACCEPT } from '~/utils/media'

/**
 * Editor Markdown: caixa de texto + barra de formatação + prévia idêntica à página pública
 * (mesmos `renderArticle` e `ArticleBody`). Atalhos: Ctrl/Cmd+B negrito, +I itálico, +K link.
 * O botão de imagem envia o arquivo para /media e insere `![alt](url)` no cursor.
 */
const props = withDefaults(
  defineProps<{ modelValue: string; rows?: number; id?: string; invalid?: boolean; preview?: boolean; tall?: boolean; blogPreview?: boolean }>(),
  { rows: 22, preview: true },
)
const emit = defineEmits<{ 'update:modelValue': [value: string]; 'tab-change': [tab: 'write' | 'preview']; 'open-blog-preview': [] }>()

const api = useAdminApi()
const toast = useToast()
const { aria } = useAdminField(props)
const area = ref<HTMLTextAreaElement>()
const file = ref<HTMLInputElement>()
const tab = ref<'write' | 'preview'>('write')
watch(tab, t => emit('tab-change', t))
const showPreviewTab = computed(() => props.preview)
const uploading = ref(false)
const tabId = useId()
const diagramsOpen = ref(false)
const hasDiagrams = computed(() => findMermaidFences(props.modelValue).length > 0)

const rendered = computed(() => (tab.value === 'preview' ? renderArticle(props.modelValue).html : ''))
const words = computed(() => wordCount(props.modelValue))
const minutes = computed(() => readingMinutes(props.modelValue))

function apply(fn: (value: string, start: number, end: number) => Edit) {
  const t = area.value
  if (!t) return
  const r = fn(props.modelValue, t.selectionStart, t.selectionEnd)
  emit('update:modelValue', r.value)
  // Espera o v-model repintar a caixa antes de devolver foco e seleção.
  nextTick(() => {
    t.focus()
    t.setSelectionRange(r.start, r.end)
  })
}

const tools: { key: string; label: string; text?: string; icon?: 'bold' | 'italic' | 'link' | 'list' | 'list-ordered' | 'quote' | 'table'; run: () => void }[] = [
  { key: 'h2', label: 'Título (H2)', text: 'H2', run: () => apply((v, s, e) => heading(v, s, e, 2)) },
  { key: 'h3', label: 'Subtítulo (H3)', text: 'H3', run: () => apply((v, s, e) => heading(v, s, e, 3)) },
  { key: 'bold', label: 'Negrito (Ctrl+B)', icon: 'bold', run: () => apply((v, s, e) => wrapSelection(v, s, e, '**')) },
  { key: 'italic', label: 'Itálico (Ctrl+I)', icon: 'italic', run: () => apply((v, s, e) => wrapSelection(v, s, e, '*')) },
  { key: 'link', label: 'Link (Ctrl+K)', icon: 'link', run: () => apply(link) },
  { key: 'ul', label: 'Lista com marcadores', icon: 'list', run: () => apply(bulletList) },
  { key: 'ol', label: 'Lista numerada', icon: 'list-ordered', run: () => apply(orderedList) },
  { key: 'quote', label: 'Citação', icon: 'quote', run: () => apply(quote) },
  { key: 'table', label: 'Tabela', icon: 'table', run: () => apply(table) },
  { key: 'diagram', label: 'Inserir diagrama', text: 'Diagrama', run: () => apply(diagram) },
  { key: 'callout', label: 'Inserir destaque', text: 'Destaque', run: () => apply(callout) },
]

function onKeydown(e: KeyboardEvent) {
  if (!(e.ctrlKey || e.metaKey) || e.altKey) return
  const k = e.key.toLowerCase()
  const map: Record<string, string> = { b: 'bold', i: 'italic', k: 'link' }
  const tool = tools.find((t) => t.key === map[k])
  if (!tool) return
  e.preventDefault()
  tool.run()
}

async function onImage(e: Event) {
  const input = e.target as HTMLInputElement
  const f = input.files?.[0]
  input.value = ''
  if (!f) return
  const problem = checkImageFile(f)
  if (problem) return void toast.error(problem)
  uploading.value = true
  try {
    const media = await api.upload<Media>(f)
    const md = imageMarkdown(altFromFilename(f.name), media.url)
    apply((v, s, en) => insertBlock(v, s, en, md))
    toast.success('Imagem inserida no texto.')
  } catch (err) {
    toast.error(err instanceof AdminApiError ? err.message : 'Falha no envio da imagem.')
  } finally {
    uploading.value = false
  }
}

/** Seleciona um trecho do texto e leva o foco para a caixa (botão de clichê da análise). */
function select(start: number, end: number) {
  tab.value = 'write'
  nextTick(() => {
    const t = area.value
    if (!t) return
    t.focus()
    t.setSelectionRange(start, end)
    // Rola até a seleção: a caixa não tem API própria, então aproxima pela linha.
    const line = t.value.slice(0, start).split('\n').length - 1
    const lh = parseFloat(getComputedStyle(t).lineHeight) || 22
    t.scrollTop = Math.max(0, line * lh - t.clientHeight / 3)
  })
}
defineExpose({ select })

function show(next: 'write' | 'preview') {
  tab.value = next
  if (next === 'write') nextTick(() => area.value?.focus())
}
function onTabKey(e: KeyboardEvent) {
  if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') show(tab.value === 'write' ? 'preview' : 'write')
}
</script>

<template>
  <div class="md">
    <div class="bar">
      <div v-if="showPreviewTab" class="tabs" role="tablist" aria-label="Modo do editor" @keydown="onTabKey">
        <button :id="`${tabId}-w`" type="button" role="tab" :aria-selected="tab === 'write'" :aria-controls="`${tabId}-wp`" :tabindex="tab === 'write' ? 0 : -1" @click="show('write')">Escrever</button>
        <button :id="`${tabId}-p`" type="button" role="tab" :aria-selected="tab === 'preview'" :aria-controls="`${tabId}-pp`" :tabindex="tab === 'preview' ? 0 : -1" @click="show('preview')">Pré-visualizar</button>
      </div>
      <button v-if="blogPreview" type="button" class="blog-btn" @click="emit('open-blog-preview')">
        Ver no blog <AppIcon name="external-link" :size="14" />
      </button>
      <div v-show="tab === 'write'" class="tools" role="toolbar" aria-label="Formatação">
        <button v-for="t in tools" :key="t.key" type="button" class="tool" :aria-label="t.label" :title="t.label" @click="t.run">
          <AppIcon v-if="t.icon" :name="t.icon" :size="16" />
          <span v-else aria-hidden="true">{{ t.text }}</span>
        </button>
        <button type="button" class="tool img" :disabled="uploading" aria-label="Inserir imagem" title="Inserir imagem" @click="file?.click()">
          <AppIcon name="image" :size="16" /><span class="img-label">{{ uploading ? 'Enviando…' : 'Imagem' }}</span>
        </button>
        <button v-if="hasDiagrams" type="button" class="tool img" data-testid="edit-diagrams" @click="diagramsOpen = true">
          <AppIcon name="pencil" :size="16" /><span class="img-label">Editar diagramas</span>
        </button>
        <input ref="file" type="file" class="sr-only" :accept="MEDIA_ACCEPT" tabindex="-1" aria-hidden="true" @change="onImage">
      </div>
    </div>

    <div v-show="tab === 'write'" :id="`${tabId}-wp`" role="tabpanel" :aria-labelledby="`${tabId}-w`">
      <textarea
        ref="area"
        v-bind="aria"
        class="a-control area"
        :class="{ tall }"
        :rows="rows"
        :value="modelValue"
        spellcheck="true"
        placeholder="Escreva em Markdown. Use ## para títulos de seção."
        @input="emit('update:modelValue', ($event.target as HTMLTextAreaElement).value)"
        @keydown="onKeydown"
      />
    </div>
    <div v-if="showPreviewTab && tab === 'preview'" :id="`${tabId}-pp`" role="tabpanel" :aria-labelledby="`${tabId}-p`" class="preview">
      <ArticleBody v-if="modelValue.trim()" :html="rendered" />
      <p v-else class="none">Nada para pré-visualizar ainda.</p>
    </div>

    <AdminDiagramEditor v-model:open="diagramsOpen" :markdown="modelValue" @apply="emit('update:modelValue', $event)" />

    <p class="stats" aria-live="polite">{{ words }} {{ words === 1 ? 'palavra' : 'palavras' }} · cerca de {{ minutes }} min de leitura</p>
  </div>
</template>

<style scoped>
.md { display: grid; grid-template-columns: minmax(0, 1fr); gap: 8px; min-width: 0; }
.bar { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 10px; }
.tabs { display: inline-flex; padding: 3px; border-radius: 10px; background: #e9ece8; }
.tabs button { padding: 6px 14px; border: 0; border-radius: 8px; background: transparent; font-size: 13.5px; font-weight: 600; color: var(--muted); }
.tabs button[aria-selected='true'] { background: var(--white); color: var(--ink); box-shadow: 0 1px 2px rgba(0, 0, 0, 0.12); }
.tabs button:focus-visible, .tool:focus-visible { outline: 3px solid var(--green); outline-offset: 1px; }
.blog-btn { display: inline-flex; align-items: center; gap: 6px; height: 36px; padding: 0 12px; border: 1px solid #c9d0ca; border-radius: 8px; background: var(--white); color: var(--ink); font-size: 13.5px; font-weight: 600; }
.blog-btn:hover { background: #f0f2ef; }
.blog-btn:focus-visible { outline: 3px solid var(--green); outline-offset: 1px; }
.tools { display: flex; flex-wrap: wrap; gap: 4px; }
.tool { display: inline-flex; align-items: center; justify-content: center; gap: 6px; min-width: 36px; height: 36px; padding: 0 8px; border: 1px solid #c9d0ca; border-radius: 8px; background: var(--white); color: var(--ink); font-size: 12.5px; font-weight: 700; }
.tool:hover:not(:disabled) { background: #f0f2ef; }
.tool:disabled { cursor: wait; opacity: 0.6; }
.img-label { font-weight: 600; }
.area { min-height: 320px; font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 14px; line-height: 1.6; resize: vertical; }
.area.tall { min-height: 520px; }
.preview { min-width: 0; min-height: 320px; padding: 24px 28px; border: 1px solid var(--line); border-radius: var(--a-radius); background: var(--white); }
.preview :deep(.prose) { max-width: 720px; }
.none { color: var(--muted); }
.stats { font-size: 12.5px; color: var(--muted); }
</style>
