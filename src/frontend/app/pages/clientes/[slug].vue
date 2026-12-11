<script setup lang="ts">
import type { Testimonial, TestimonialDetail } from '~~/shared/types/api'

const route = useRoute()
const slug = computed(() => String(route.params.slug))

const { data: item, error } = await useFetch<TestimonialDetail>(() => `/api/testimonials/${encodeURIComponent(slug.value)}`)

function failWith(statusCode = 404) {
  return createError({
    statusCode,
    statusMessage: statusCode === 404 ? 'Depoimento não encontrado' : 'Não foi possível carregar o depoimento',
    fatal: true,
  })
}
if (error.value || !item.value) throw failWith(error.value?.statusCode ?? 404)
// Navegando de um case para outro no cliente o setup não roda de novo.
watch(error, (e) => e && showError(failWith(e.statusCode ?? 404)))

const rendered = computed(() => renderArticle(item.value?.content ?? ''))
const hasStory = computed(() => rendered.value.html.trim() !== '')
const byline = computed(() => [item.value?.role, item.value?.company].filter(Boolean).join(' · '))
const heading = computed(() => {
  const t = item.value
  if (!t) return ''
  return t.title || `${t.customer_name}${t.company ? ' · ' + t.company : ''}`
})

const photoFailed = ref(false)
watch(() => item.value?.photo_url, () => (photoFailed.value = false))

// "Outros clientes": falha aqui não derruba a página.
const { data: others } = await useAsyncData(
  () => `other-testimonials:${slug.value}`,
  async () => {
    const all = await $fetch<Testimonial[]>('/api/testimonials').catch(() => [] as Testimonial[])
    return all.filter((t) => t.slug !== slug.value).slice(0, 3)
  },
  { default: () => [] as Testimonial[] },
)

const absoluteUrl = useAbsoluteUrl()
const pageUrl = computed(() => absoluteUrl(`/clientes/${slug.value}`))
const description = computed(() => {
  const q = (item.value?.quote ?? '').replace(/\s+/g, ' ').trim()
  return q.length > 155 ? `${q.slice(0, 154).trimEnd()}…` : q
})
const image = useSocialImage(() => item.value?.cover_image_url)

useSeoMeta({
  title: () => heading.value,
  description,
  ogTitle: () => heading.value,
  ogDescription: description,
  ogType: 'article',
  ogUrl: pageUrl,
  articlePublishedTime: () => item.value?.published_at ?? undefined,
  articleModifiedTime: () => item.value?.updated_at,
})

useHead({
  link: [
    { rel: 'canonical', href: pageUrl },
    // Versão em Markdown para agentes de IA (server/middleware/markdown.ts).
    { rel: 'alternate', type: 'text/markdown', href: () => absoluteUrl(`/clientes/${slug.value}.md`) },
  ],
  script: [
    {
      key: 'ld-article',
      type: 'application/ld+json',
      // Article, não Review: um depoimento sobre a própria empresa publicado no
      // próprio site é o que o Google chama de "self-serving review" — não gera
      // rich result e marcação assim pode ser tratada como enganosa. O case é
      // conteúdo editorial da empresa sobre um cliente: Article com `about`.
      innerHTML: () =>
        jsonLd({
          '@context': 'https://schema.org',
          '@type': 'Article',
          headline: heading.value,
          description: description.value,
          about: {
            '@type': 'Organization',
            name: item.value?.company || item.value?.customer_name,
          },
          author: { '@type': 'Organization', name: 'Grupo Enriquecedor' },
          publisher: { '@type': 'Organization', name: 'Grupo Enriquecedor' },
          image: image.value,
          datePublished: item.value?.published_at,
          dateModified: item.value?.updated_at,
          mainEntityOfPage: pageUrl.value,
        }),
    },
    {
      key: 'ld-breadcrumb',
      type: 'application/ld+json',
      innerHTML: () =>
        jsonLd(
          breadcrumbList([
            { name: 'Blog', url: absoluteUrl('/') },
            { name: 'Clientes', url: absoluteUrl('/#clientes') },
            { name: heading.value, url: pageUrl.value },
          ]),
        ),
    },
  ],
})
</script>

<template>
  <div v-if="item">
    <article class="case">
      <header id="hero" class="case-head">
        <div class="container head-inner">
          <nav class="crumbs" aria-label="Você está em">
            <NuxtLink to="/">Blog</NuxtLink>
            <span aria-hidden="true">/</span>
            <NuxtLink to="/#clientes">Clientes</NuxtLink>
          </nav>
          <span class="label">Case de cliente</span>
          <h1>{{ heading }}</h1>
          <div class="byline">
            <div class="author">
              <img
                v-if="item.photo_url && !photoFailed"
                class="avatar"
                :src="item.photo_url"
                alt=""
                width="46"
                height="46"
                @error="photoFailed = true"
              />
              <span v-else class="avatar initials" aria-hidden="true">{{ initials(item.customer_name) }}</span>
              <div>
                <p class="author-name">{{ item.customer_name }}</p>
                <p v-if="byline" class="author-role">{{ byline }}</p>
              </div>
            </div>
            <ShareLinks :title="heading" :url="pageUrl" />
          </div>
        </div>
      </header>

      <div class="container highlights">
        <div v-if="item.highlight" class="stat">
          <strong class="stat-value">{{ item.highlight }}</strong>
          <span v-if="item.highlight_label" class="stat-label">{{ item.highlight_label }}</span>
        </div>
        <figure class="pull">
          <blockquote><p>{{ item.quote }}</p></blockquote>
        </figure>
      </div>

      <div v-if="item.cover_image_url" class="container cover-wrap">
        <ArticleCover :slug="item.slug" :src="item.cover_image_url" eager sizes="(max-width: 1290px) 100vw, 1216px" />
      </div>

      <div v-if="hasStory" class="container layout">
        <div class="main">
          <ArticleBody :html="rendered.html" />
        </div>
        <aside class="side" aria-label="Navegação do case">
          <div class="side-inner">
            <ArticleToc :items="rendered.toc" />
            <CtaCard />
          </div>
        </aside>
      </div>
      <!-- Só a citação: o CTA fecha a página em vez de deixá-la vazia. -->
      <div v-else class="container quote-only-cta">
        <CtaCard />
      </div>
    </article>

    <section v-if="others.length" class="others on-dark" aria-labelledby="outros-clientes">
      <div class="container">
        <h2 id="outros-clientes" class="block-title">Outros clientes</h2>
        <div class="others-grid">
          <TestimonialCard v-for="t in others" :key="t.slug" :testimonial="t" />
        </div>
      </div>
    </section>

    <StickyCta />
  </div>
</template>

<style scoped>
.case-head { padding: 56px 0 36px; }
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
.label { display: block; margin-bottom: 14px; }

h1 {
  font-size: clamp(36px, 4vw, 56px);
  font-weight: 630;
  line-height: 1.1;
  letter-spacing: -0.045em;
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
  object-fit: cover;
}
.initials {
  background: var(--forest);
  color: #fff;
  font-size: 15px;
  font-weight: 700;
  letter-spacing: 0.02em;
}
.author-name { font-size: 15px; font-weight: 600; }
.author-role { font-size: 13px; color: var(--muted); }

.highlights {
  display: grid;
  gap: 32px;
  max-width: 940px;
  margin-left: max(36px, calc((100% - 1216px) / 2));
  padding-bottom: 56px;
}
.stat { display: grid; gap: 4px; }
.stat-value {
  font-size: clamp(56px, 7vw, 88px);
  font-weight: 650;
  line-height: 1;
  letter-spacing: -0.05em;
  color: var(--forest);
}
.stat-label { font-size: 18px; color: var(--muted); }
.pull { margin: 0; }
.pull blockquote {
  margin: 0;
  padding: 32px 36px;
  border-left: 4px solid var(--green);
  border-radius: 0 var(--radius) var(--radius) 0;
  background: var(--mint);
  color: var(--ink);
  font-size: clamp(22px, 2.4vw, 30px);
  font-weight: 500;
  line-height: 1.45;
  letter-spacing: -0.02em;
}

.cover-wrap { margin-bottom: 8px; }
.cover-wrap :deep(.cover) { aspect-ratio: 21 / 9; }

.layout {
  display: grid;
  grid-template-columns: minmax(0, 740px) 300px;
  justify-content: space-between;
  gap: 72px;
  padding: 24px 0 96px;
}
.main { display: grid; grid-template-columns: minmax(0, 1fr); gap: 40px; align-content: start; min-width: 0; }
.side-inner { position: sticky; top: 110px; display: grid; gap: 32px; }

.quote-only-cta { max-width: 940px; margin-left: max(36px, calc((100% - 1216px) / 2)); padding-bottom: 96px; }

.others { padding: 72px 0 88px; background: var(--dark-1); color: var(--on-dark); }
.block-title {
  margin-bottom: 36px;
  font-size: clamp(28px, 2.6vw, 36px);
  font-weight: 630;
  line-height: 1.15;
  letter-spacing: -0.04em;
}
.others-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 20px; }

@media (max-width: 1050px) {
  .layout { grid-template-columns: minmax(0, 1fr); gap: 48px; }
  .side, .side-inner { display: contents; }
  .layout :deep(.toc) {
    order: -1;
    padding: 22px 24px;
    border: 1px solid var(--line);
    border-radius: var(--radius);
    background: var(--white);
  }
  .layout :deep(.cta-card) { order: 2; }
  .others-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .others-grid > :nth-child(3) { display: none; }
}
@media (max-width: 760px) {
  .head-inner, .highlights, .quote-only-cta { margin-left: auto; }
  .case-head { padding: 36px 0 28px; }
  h1 { font-size: clamp(30px, 8.5vw, 38px); }
  .pull blockquote { padding: 24px 22px; }
  .cover-wrap :deep(.cover) { aspect-ratio: 16 / 9; }
  .layout { padding: 40px 0 64px; gap: 36px; }
  .others { padding: 56px 0 64px; }
  .others-grid { grid-template-columns: 1fr; }
  .others-grid > :nth-child(3) { display: block; }
}
</style>
