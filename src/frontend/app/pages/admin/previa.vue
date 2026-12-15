<script setup lang="ts">
import type { ArticleListItem, Paginated } from '~~/shared/types/api'
import { previewArticle, readPreview, PREVIEW_PREFIX, type BlogPreviewPayload } from '~/utils/blog-preview'

// Em /admin: herda a checagem de sessão (admin.global), o `ssr: false` e o `noindex` do
// routeRules. O layout é o público, para mostrar o artigo com o cabeçalho e o rodapé do blog.
definePageMeta({ layout: 'default' })
useSeoMeta({ title: 'Prévia do artigo', robots: 'noindex, nofollow' })

const route = useRoute()
const key = computed(() => String(route.query.k ?? ''))
const payload = ref<BlogPreviewPayload | null>(null)
const ready = ref(false)
const related = ref<ArticleListItem[]>([])

function load() {
  payload.value = key.value ? readPreview(key.value) : null
}

function onStorage(e: StorageEvent) {
  // `key` nulo = localStorage.clear() em outra aba.
  if (e.key === null || e.key === `${PREVIEW_PREFIX}${key.value}`) load()
}

onMounted(async () => {
  load()
  ready.value = true
  window.addEventListener('storage', onStorage)
  const page = await $fetch<Paginated<ArticleListItem>>('/api/articles').catch(() => null)
  related.value = (page?.items ?? []).slice(0, 3)
})
onBeforeUnmount(() => window.removeEventListener('storage', onStorage))
watch(key, load)

const article = computed(() => (payload.value ? previewArticle(payload.value) : null))
const absoluteUrl = useAbsoluteUrl()
const pageUrl = computed(() => absoluteUrl('/'))
</script>

<template>
  <div class="preview-page">
    <div class="banner" role="status">Prévia — este artigo ainda não foi publicado</div>
    <ArticleView v-if="article" :article="article" :page-url="pageUrl" :related="related" />
    <div v-else-if="ready" class="container expired">
      <p>Prévia expirada. Abra de novo pela tela de revisão.</p>
    </div>
  </div>
</template>

<style scoped>
.banner {
  position: sticky;
  top: 79px;
  z-index: 40;
  padding: 8px 16px;
  background: var(--mint);
  border-bottom: 1px solid var(--forest);
  color: var(--forest);
  font-size: 13.5px;
  font-weight: 600;
  text-align: center;
}
.expired { padding: 96px 0; text-align: center; color: var(--muted); font-size: 18px; }
</style>
