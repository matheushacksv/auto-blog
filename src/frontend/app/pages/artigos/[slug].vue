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

const faq = computed(() => extractFaq(article.value?.content ?? ''))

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
  <ArticleView v-if="article" :article="article" :page-url="pageUrl" :related="related" />
</template>
