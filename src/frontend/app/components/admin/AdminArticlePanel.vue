<script setup lang="ts">
import type { AnalyzeInput } from '~~/shared/types/editor'

export type PanelTab = 'write' | 'preview' | 'analysis'

/**
 * Painel do editor: abas Prévia (mesmo `renderArticle` e `ArticleBody` da página pública, com
 * debounce de 300 ms) e Análise (SEO e clichês ao vivo). `includeWrite` acrescenta a aba
 * "Escrever" (telas estreitas): com ela ativa o painel não mostra conteúdo e o formulário aparece.
 * `preview=false` deixa só a análise (revisão manual, que já tem a prévia no editor).
 */
const props = withDefaults(defineProps<{
  title: string
  excerpt: string
  metaDescription: string
  content: string
  tags: string[]
  slug?: string | null
  preview?: boolean
  includeWrite?: boolean
}>(), { preview: true, slug: null })
const emit = defineEmits<{ 'select-phrase': [phrase: string] }>()
const tab = defineModel<PanelTab>('tab', { default: 'preview' })

const uid = useId()
const tabs = computed(() => [
  ...(props.includeWrite ? [{ key: 'write' as const, label: 'Escrever' }] : []),
  ...(props.preview ? [{ key: 'preview' as const, label: 'Prévia' }] : []),
  { key: 'analysis' as const, label: 'Análise' },
])
const active = computed<PanelTab>(() => (tabs.value.some((t) => t.key === tab.value) ? tab.value : tabs.value[0]!.key))
const showBar = computed(() => tabs.value.length > 1)

const previewSource = useDebouncedValue(() => ({ title: props.title, excerpt: props.excerpt, content: props.content }), 300)
const html = computed(() => (active.value === 'preview' ? renderArticle(previewSource.value.content).html : ''))

const { analysis, loading, error, retry } = useArticleAnalysis(
  (): AnalyzeInput => ({
    title: props.title,
    excerpt: props.excerpt,
    meta_description: props.metaDescription,
    content: props.content,
    tags: props.tags,
    slug: props.slug || null,
  }),
  () => active.value === 'analysis',
)

function onKey(e: KeyboardEvent) {
  if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return
  const i = tabs.value.findIndex((t) => t.key === active.value)
  const next = tabs.value[(i + (e.key === 'ArrowRight' ? 1 : -1) + tabs.value.length) % tabs.value.length]!
  tab.value = next.key
}
</script>

<template>
  <section class="panel" aria-label="Prévia e análise">
    <div v-if="showBar" class="tabs" role="tablist" aria-label="Painel do editor" @keydown="onKey">
      <button
        v-for="t in tabs"
        :id="`${uid}-${t.key}`"
        :key="t.key"
        type="button"
        role="tab"
        :data-tab="t.key"
        :aria-selected="active === t.key"
        :aria-controls="`${uid}-panel`"
        :tabindex="active === t.key ? 0 : -1"
        @click="tab = t.key"
      >{{ t.label }}</button>
    </div>

    <div v-if="active !== 'write'" :id="`${uid}-panel`" class="body" role="tabpanel" :aria-labelledby="showBar ? `${uid}-${active}` : undefined">
      <article v-if="active === 'preview'" class="preview" data-testid="preview">
        <template v-if="previewSource.title || previewSource.content.trim()">
          <h1 class="p-title">{{ previewSource.title || 'Sem título' }}</h1>
          <p v-if="previewSource.excerpt" class="p-lead">{{ previewSource.excerpt }}</p>
          <ArticleBody :html="html" />
        </template>
        <p v-else class="none">Nada para pré-visualizar ainda.</p>
      </article>
      <AdminArticleAnalysis
        v-else
        :analysis="analysis"
        :loading="loading"
        :error="error"
        @select-phrase="emit('select-phrase', $event)"
        @retry="retry"
      />
    </div>
  </section>
</template>

<style scoped>
.panel { display: grid; gap: 12px; align-content: start; min-width: 0; padding: 14px; border: 1px solid var(--line); border-radius: var(--a-radius); background: var(--white); }
.tabs { display: inline-flex; justify-self: start; padding: 3px; border-radius: 10px; background: #e9ece8; }
.tabs button { padding: 6px 14px; border: 0; border-radius: 8px; background: transparent; font-size: 13.5px; font-weight: 600; color: var(--muted); }
.tabs button[aria-selected='true'] { background: var(--white); color: var(--ink); box-shadow: 0 1px 2px rgba(0, 0, 0, 0.12); }
.tabs button:focus-visible { outline: 3px solid var(--green); outline-offset: 1px; }
.body { min-width: 0; }
.preview { min-width: 0; }
.p-title { margin: 0 0 10px; font-size: 28px; line-height: 1.2; font-weight: 650; letter-spacing: -0.03em; overflow-wrap: anywhere; }
.p-lead { margin: 0 0 18px; font-size: 18px; line-height: 1.55; color: #4a524c; overflow-wrap: anywhere; }
.none { margin: 0; color: var(--muted); font-size: 14px; }
.preview :deep(.prose) { font-size: 16.5px; }
</style>
