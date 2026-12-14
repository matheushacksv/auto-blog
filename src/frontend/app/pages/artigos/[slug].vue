<script setup lang="ts">
import type { ArticleDetail, ArticleListItem, Paginated } from '~~/shared/types/api'

const route = useRoute()
const slug = computed(() => String(route.params.slug))

const { data: article, error } = await useFetch<ArticleDetail>(() => `/api/articles/${encodeURIComponent(slug.value)}`)

function failWith(statusCode = 404) {
  return createError({
    statusCode,
    statusMessage: statusCode === 404 ? 'Artigo não encontrado' : 'Não foi possível carregar o artigo',
    fatal: true,
  })
}
if (error.value || !article.value) throw failWith(error.value?.statusCode ?? 404)
// Navegando de um artigo para outro no cliente o setup não roda de novo.
watch(error, (e) => e && showError(failWith(e.statusCode ?? 404)))

const rendered = computed(() => renderArticle(article.value?.content ?? ''))
const faq = computed(() => extractFaq(article.value?.content ?? ''))
const lead = computed(() => (article.value ? articleLead(article.value) : ''))

// "Leia também": similares por embedding; enquanto não houver, mesma
// categoria; e, se ainda faltar, os mais recentes. Falha aqui não derruba a página.
const { data: related } = await useAsyncData(
  () => `related:${slug.value}`,
  async () => {
    const a = article.value
    if (!a) return []
    const get = <T,>(url: string, query?: Record<string, string>) => $fetch<T>(url, { query }).catch(() => null)
    const similar = (await get<ArticleListItem[]>(`/api/articles/${encodeURIComponent(a.slug)}/related`)) ?? []
    let fallback: ArticleListItem[] = []
    if (a.category) {
      fallback = (await get<Paginated<ArticleListItem>>('/api/articles', { category: a.category.slug }))?.items ?? []
    }
    if (pickRelated(a.slug, similar, fallback).length < 3) {
      fallback = [...fallback, ...((await get<Paginated<ArticleListItem>>('/api/articles'))?.items ?? [])]
    }
    return pickRelated(a.slug, similar, fallback)
  },
  { default: () => [] as ArticleListItem[] },
)

const absoluteUrl = useAbsoluteUrl()
const pageUrl = computed(() => absoluteUrl(`/artigos/${slug.value}`))
const description = computed(() => article.value?.meta_description || article.value?.excerpt || '')
const image = useSocialImage(() => article.value?.cover_image_url)

useSeoMeta({
  title: () => article.value?.title,
  description,
  ogTitle: () => article.value?.title,
  ogDescription: description,
  ogType: 'article',
  ogUrl: pageUrl,
  articlePublishedTime: () => article.value?.published_at ?? undefined,
  articleModifiedTime: () => article.value?.refreshed_at || article.value?.updated_at,
  articleSection: () => article.value?.category?.name,
})

useHead({
  link: [
    { rel: 'canonical', href: pageUrl },
    // Versão em Markdown para agentes de IA (server/middleware/markdown.ts).
    { rel: 'alternate', type: 'text/markdown', href: () => absoluteUrl(`/artigos/${slug.value}.md`) },
  ],
  script: [
    {
      key: 'ld-article',
      type: 'application/ld+json',
      innerHTML: () =>
        jsonLd({
          '@context': 'https://schema.org',
          '@type': 'BlogPosting',
          headline: article.value?.title,
          description: description.value,
          image: image.value,
          url: pageUrl.value,
          inLanguage: 'pt-BR',
          wordCount: wordCount(article.value?.content),
          datePublished: article.value?.published_at,
          dateModified: article.value?.refreshed_at || article.value?.updated_at,
          author: {
            '@type': article.value?.author.name === 'Grupo Enriquecedor' ? 'Organization' : 'Person',
            name: article.value?.author.name,
          },
          publisher: {
            '@type': 'Organization',
            name: 'Grupo Enriquecedor',
            logo: { '@type': 'ImageObject', url: absoluteUrl('/logo-completo.webp') },
          },
          mainEntityOfPage: pageUrl.value,
          articleSection: article.value?.category?.name,
          keywords: article.value?.tags.map((t) => t.name).join(', ') || undefined,
          citation: article.value?.sources.length ? article.value.sources : undefined,
          isAccessibleForFree: true,
        }),
    },
    {
      key: 'ld-breadcrumb',
      type: 'application/ld+json',
      innerHTML: () => {
        const a = article.value
        return jsonLd(
          breadcrumbList([
            { name: 'Blog', url: absoluteUrl('/') },
            ...(a?.category ? [{ name: a.category.name, url: absoluteUrl(listingPath(a.category.slug)) }] : []),
            { name: a?.title ?? '', url: pageUrl.value },
          ]),
        )
      },
    },
  ],
})

useHead(() => ({
  script: faq.value.length
    ? [
        {
          key: 'ld-faq',
          type: 'application/ld+json',
          innerHTML: jsonLd({
            '@context': 'https://schema.org',
            '@type': 'FAQPage',
            mainEntity: faq.value.map((item) => ({
              '@type': 'Question',
              name: item.question,
              acceptedAnswer: { '@type': 'Answer', text: item.answer },
            })),
          }),
        },
      ]
    : [],
}))
</script>

<template>
  <div v-if="article">
    <article class="article">
      <header id="hero" class="article-head">
        <div class="container head-inner">
          <nav class="crumbs" aria-label="Você está em">
            <NuxtLink to="/">Blog</NuxtLink>
            <template v-if="article.category">
              <span aria-hidden="true">/</span>
              <NuxtLink :to="listingLink(article.category.slug)">{{ article.category.name }}</NuxtLink>
            </template>
          </nav>
          <h1>{{ article.title }}</h1>
          <p v-if="lead" class="lead">{{ lead }}</p>
          <div class="byline">
            <div class="author">
              <span class="avatar" aria-hidden="true">{{ initials(article.author.name) }}</span>
              <div>
                <p class="author-name">Por {{ article.author.name }}</p>
                <ArticleMeta :published-at="article.published_at" :refreshed-at="article.refreshed_at" :reading-time="article.reading_time" />
              </div>
            </div>
            <ShareLinks :title="article.title" :url="pageUrl" />
          </div>
        </div>
      </header>

      <div class="container cover-wrap">
        <ArticleCover :slug="article.slug" :src="article.cover_image_url" eager sizes="(max-width: 1290px) 100vw, 1216px" />
      </div>

      <div class="container layout">
        <div class="main">
          <ArticleBody :html="rendered.html" />

          <ul v-if="article.tags.length" class="tags" aria-label="Tags">
            <li v-for="t in article.tags" :key="t.slug">{{ t.name }}</li>
          </ul>

          <ArticleSources :sources="article.sources" />

          <div class="end-share">
            <p>Gostou? Mande para quem cuida do comercial com você.</p>
            <ShareLinks :title="article.title" :url="pageUrl" />
          </div>
        </div>

        <aside class="side" aria-label="Navegação do artigo">
          <div class="side-inner">
            <ArticleToc :items="rendered.toc" />
            <CtaCard />
          </div>
        </aside>
      </div>
    </article>

    <section v-if="related.length" class="related" aria-labelledby="leia-tambem">
      <div class="container">
        <h2 id="leia-tambem" class="block-title">Leia também</h2>
        <div class="related-grid">
          <ArticleCard v-for="a in related" :key="a.slug" :article="a" />
        </div>
      </div>
    </section>

    <StickyCta />
  </div>
</template>

<style scoped>
.article-head { padding: 56px 0 44px; }
.head-inner { max-width: 940px; margin-left: max(36px, calc((100% - 1216px) / 2)); }

.crumbs {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
  margin-bottom: 22px;
  color: var(--muted);
  font-size: 13px;
  font-weight: 600;
}
.crumbs a { color: var(--forest); }
.crumbs a:hover { color: var(--green-hover); text-decoration: underline; }

h1 {
  font-size: clamp(36px, 4vw, 56px);
  font-weight: 630;
  line-height: 1.1;
  letter-spacing: -0.045em;
}
.lead {
  max-width: 760px;
  margin-top: 22px;
  font-size: clamp(18px, 1.6vw, 20px);
  line-height: 1.6;
  color: var(--muted);
}

.byline {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 20px;
  margin-top: 32px;
  padding-top: 24px;
  border-top: 1px solid var(--line);
}
.author { display: flex; align-items: center; gap: 14px; }
.avatar {
  display: grid;
  place-items: center;
  width: 46px;
  height: 46px;
  border-radius: 999px;
  background: var(--forest);
  color: #fff;
  font-size: 15px;
  font-weight: 700;
  letter-spacing: 0.02em;
}
.author-name { font-size: 15px; font-weight: 600; }

.cover-wrap :deep(.cover) { aspect-ratio: 21 / 9; }

.layout {
  display: grid;
  grid-template-columns: minmax(0, 740px) 300px;
  justify-content: space-between;
  gap: 72px;
  padding: 64px 0 96px;
}
/* minmax(0, 1fr): sem isso a tabela larga define a largura mínima da coluna e o texto estoura no celular. */
.main { display: grid; grid-template-columns: minmax(0, 1fr); gap: 40px; align-content: start; min-width: 0; }
.side-inner {
  position: sticky;
  top: 110px;
  display: grid;
  gap: 32px;
}

.tags {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  padding: 0;
  list-style: none;
}
.tags li {
  padding: 6px 14px;
  border-radius: 999px;
  background: var(--mint);
  color: var(--forest);
  font-size: 13px;
  font-weight: 600;
}

.end-share {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  padding-top: 28px;
  border-top: 1px solid var(--line);
}
.end-share p { font-size: 15px; font-weight: 600; }

.related {
  padding: 72px 0 104px;
  border-top: 1px solid var(--line);
  background: var(--white);
}
.block-title {
  margin-bottom: 36px;
  font-size: clamp(28px, 2.6vw, 36px);
  font-weight: 630;
  line-height: 1.15;
  letter-spacing: -0.04em;
}
.related-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 40px 32px;
}

@media (max-width: 1050px) {
  .layout { grid-template-columns: minmax(0, 1fr); gap: 48px; }
  /* Sem coluna lateral: sumário vai antes do texto, CTA depois. */
  .side, .side-inner { display: contents; }
  .layout :deep(.toc) {
    order: -1;
    padding: 22px 24px;
    border: 1px solid var(--line);
    border-radius: var(--radius);
    background: var(--white);
  }
  .layout :deep(.cta-card) { order: 2; }
  .related-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .related-grid > :nth-child(3) { display: none; }
}
@media (max-width: 760px) {
  .head-inner { margin-left: auto; }
  .article-head { padding: 36px 0 32px; }
  h1 { font-size: clamp(30px, 8.5vw, 38px); }
  .cover-wrap :deep(.cover) { aspect-ratio: 16 / 9; }
  .layout { padding: 40px 0 64px; gap: 36px; }
  .related { padding: 56px 0 72px; }
  .related-grid { grid-template-columns: 1fr; }
  .related-grid > :nth-child(3) { display: flex; }
}
</style>
