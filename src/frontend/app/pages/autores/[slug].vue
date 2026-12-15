<script setup lang="ts">
import type { ArticleListItem, Paginated } from '~~/shared/types/api'
import type { PublicAuthor } from '~~/shared/types/personas'

const route = useRoute()
const slug = computed(() => String(route.params.slug))
const page = computed(() => parsePage(route.query.pagina))

const { data: author, error } = await useFetch<PublicAuthor>(() => `/api/authors/${encodeURIComponent(slug.value)}`, {
  key: 'author',
})

function failWith(statusCode = 404) {
  return createError({
    statusCode,
    statusMessage: statusCode === 404 ? 'Autor não encontrado' : 'Não foi possível carregar o autor',
    fatal: true,
  })
}
if (error.value || !author.value) throw failWith(error.value?.statusCode ?? 404)
watch(error, (e) => e && showError(failWith(e.statusCode ?? 404)))

const {
  data: articles,
  status,
  error: articlesError,
  refresh,
} = await useFetch<Paginated<ArticleListItem>>('/api/articles', {
  key: 'author-articles',
  query: { author: slug, page },
})

const items = computed(() => articles.value?.items ?? [])
const pages = computed(() => totalPages(articles.value?.count ?? 0))
const basePath = computed(() => authorPath(slug.value))

const absoluteUrl = useAbsoluteUrl()
const canonical = computed(() => absoluteUrl(page.value > 1 ? `${basePath.value}?pagina=${page.value}` : basePath.value))
const suffix = computed(() => (page.value > 1 ? ` · Página ${page.value}` : ''))
const title = computed(() => `${author.value?.name ?? 'Autor'}${author.value?.role ? `, ${author.value.role}` : ''}${suffix.value}`)
const description = computed(
  () => author.value?.bio || `Artigos de ${author.value?.name ?? 'nosso autor'} no blog do Grupo Enriquecedor.`,
)

useSeoMeta({
  title,
  description,
  ogTitle: title,
  ogDescription: description,
  ogType: 'profile',
  ogUrl: canonical,
})
useSocialImage(() => author.value?.avatar_url)

useHead({
  link: [{ rel: 'canonical', href: canonical }],
  script: [
    {
      key: 'ld-profile',
      type: 'application/ld+json',
      innerHTML: () => (author.value ? jsonLd(profilePageLd(author.value, absoluteUrl)) : ''),
    },
    {
      key: 'ld-breadcrumb',
      type: 'application/ld+json',
      innerHTML: () =>
        jsonLd(
          breadcrumbList([
            { name: 'Blog', url: absoluteUrl('/') },
            { name: author.value?.name ?? '', url: absoluteUrl(basePath.value) },
          ]),
        ),
    },
  ],
})
</script>

<template>
  <div v-if="author">
    <header id="hero" class="author-head">
      <div class="container head-inner">
        <AuthorAvatar :name="author.name" :src="author.avatar_url" :focus="author.avatar_focus" :size="112" class="photo" />
        <div class="info">
          <span class="label">Autor</span>
          <h1 class="section-title">{{ author.name }}</h1>
          <p v-if="author.role" class="role">{{ author.role }}</p>
          <p v-if="author.bio" class="bio">{{ author.bio }}</p>
          <a v-if="author.linkedin_url" class="linkedin" :href="author.linkedin_url" target="_blank" rel="noopener noreferrer me">
            <AppIcon name="linkedin" :size="16" />LinkedIn<span class="sr-only"> de {{ author.name }}</span>
          </a>
        </div>
      </div>
    </header>

    <section id="artigos" class="container listing" aria-label="Artigos do autor">
      <h2 class="block-title">Artigos de {{ author.name }}</h2>
      <div v-if="articlesError" class="state" role="alert">
        <p>Não foi possível carregar os artigos agora.</p>
        <button class="btn" type="button" @click="refresh()">Tentar de novo</button>
      </div>
      <div v-else-if="status !== 'pending' && !items.length" class="state">
        <p>Ainda não há artigos publicados por este autor.</p>
        <NuxtLink class="text-link" :to="listingLink()">Ver todos os artigos <span aria-hidden="true">→</span></NuxtLink>
      </div>
      <template v-else>
        <div class="grid" :aria-busy="status === 'pending'">
          <ArticleCard v-for="a in items" :key="a.slug" :article="a" heading-level="h3" />
        </div>
        <ArticlePagination :page="page" :total="pages" :base-path="basePath" />
      </template>
    </section>

    <CtaBand />
    <StickyCta />
  </div>
</template>

<style scoped>
.author-head { padding: 72px 0 8px; }
.head-inner { display: flex; align-items: flex-start; gap: 32px; }
.photo { box-shadow: 0 0 0 4px var(--mint); }
.info { display: grid; justify-items: start; gap: 10px; min-width: 0; }
.role { font-size: 18px; font-weight: 600; color: var(--forest); }
.bio { max-width: 680px; font-size: 17px; line-height: 1.6; color: var(--muted); overflow-wrap: anywhere; }
.linkedin {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  color: var(--forest);
  font-size: 14px;
  font-weight: 700;
}
.linkedin:hover { color: var(--green-hover); text-decoration: underline; }

.listing { padding: 48px 0 112px; }
.block-title { margin-bottom: 32px; font-size: clamp(24px, 2.4vw, 32px); font-weight: 630; letter-spacing: -0.04em; }
.grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 52px 32px; transition: opacity 0.2s; }
.grid[aria-busy='true'] { opacity: 0.55; }
.state {
  display: grid;
  justify-items: start;
  gap: 18px;
  padding: 44px 40px;
  border: 1px dashed rgba(40, 97, 54, 0.3);
  border-radius: var(--radius);
  background: var(--white);
  color: var(--muted);
}

@media (max-width: 1050px) { .grid { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
@media (max-width: 760px) {
  .author-head { padding-top: 48px; }
  .head-inner { flex-direction: column; gap: 20px; }
  .listing { padding: 36px 0 74px; }
  .grid { grid-template-columns: 1fr; gap: 44px; }
  .state { padding: 32px 24px; }
}
</style>
