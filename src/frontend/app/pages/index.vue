<script setup lang="ts">
import type { ArticleListItem, Category, Paginated, Testimonial } from '~~/shared/types/api'

const MAX_SECTIONS = 4

const { data: categories } = await useFetch<Category[]>('/api/categories', {
  key: 'categories',
  default: () => [],
})

// Prova social é opcional: falhou ou veio vazia, a seção simplesmente não existe.
const { data: testimonials } = await useFetch<Testimonial[]>('/api/testimonials', {
  key: 'testimonials',
  default: () => [],
  // Erro vira lista vazia em vez de derrubar a home.
  transform: (list) => (Array.isArray(list) ? list : []),
})

// Uma busca por categoria, em paralelo. Categoria que falhar só some da
// home; os mais recentes falhando derrubam a página para o aviso de erro.
const { data: home, error, refresh, status } = await useAsyncData(
  'home',
  async () => {
    const [latest, ...feeds] = await Promise.allSettled([
      $fetch<Paginated<ArticleListItem>>('/api/articles'),
      ...categories.value.map((category) =>
        $fetch<Paginated<ArticleListItem>>('/api/articles', { query: { category: category.slug } }).then((r) => ({
          category,
          items: r.items,
          count: r.count,
        })),
      ),
    ])
    if (latest.status === 'rejected') throw latest.reason
    const ok = feeds.flatMap((f) => (f.status === 'fulfilled' ? [f.value] : []))
    const layout = buildHome(latest.value.items, ok)
    return { ...layout, sections: layout.sections.slice(0, MAX_SECTIONS) }
  },
  { watch: [categories] },
)

const absoluteUrl = useAbsoluteUrl()
const { site, instagram } = useSiteLinks()

useSeoMeta({
  ogType: 'website',
  ogUrl: () => absoluteUrl('/'),
})
// Capa do destaque quando há; senão a imagem padrão da marca.
useSocialImage(() => home.value?.featured?.cover_image_url)

useHead({
  link: [{ rel: 'canonical', href: () => absoluteUrl('/') }],
  script: [
    {
      key: 'ld-site',
      type: 'application/ld+json',
      innerHTML: () =>
        jsonLd([
          {
            '@context': 'https://schema.org',
            '@type': 'WebSite',
            name: 'Blog Grupo Enriquecedor',
            url: absoluteUrl('/'),
            inLanguage: 'pt-BR',
            publisher: { '@id': `${site}#organization` },
          },
          {
            '@context': 'https://schema.org',
            '@type': 'Organization',
            '@id': `${site}#organization`,
            name: 'Grupo Enriquecedor',
            url: site,
            logo: absoluteUrl('/logo-completo.webp'),
            sameAs: [instagram],
          },
        ]),
    },
  ],
})

useReveal()
</script>

<template>
  <div class="home">
    <h1 class="sr-only">Blog do Grupo Enriquecedor</h1>

    <div v-if="error" class="container state" role="alert">
      <p>Não foi possível carregar os artigos agora.</p>
      <button class="btn" type="button" :disabled="status === 'pending'" @click="refresh()">Tentar de novo</button>
    </div>

    <div v-else-if="!home?.featured" class="container state">
      <p>Ainda não há artigos publicados.</p>
    </div>

    <template v-else>
      <section id="hero" class="container featured-wrap" aria-label="Artigo em destaque">
        <FeaturedArticle :article="home.featured" />
      </section>

      <section class="container recent" aria-labelledby="recentes-titulo">
        <h2 id="recentes-titulo" class="block-title">Artigos mais recentes</h2>
        <div class="recent-grid stagger">
          <ArticleCard v-for="a in home.recent" :key="a.slug" :article="a" />
          <CtaCard />
        </div>
      </section>

      <TestimonialsSection v-if="testimonials?.length" :testimonials="testimonials" />

      <div class="container sections">
        <CategorySection v-for="s in home.sections" :key="s.category.slug" :section="s" class="reveal" />
      </div>

      <div class="container all">
        <NuxtLink class="btn" :to="listingLink()">Ver todos os artigos <span class="arrow" aria-hidden="true">→</span></NuxtLink>
      </div>
    </template>

    <StickyCta />
  </div>
</template>

<style scoped>
.home { padding-bottom: 96px; }

.featured-wrap { padding: 64px 0 72px; }

.recent {
  padding: 64px 0;
  border-top: 1px solid var(--line);
}
.block-title {
  margin-bottom: 36px;
  font-size: clamp(28px, 2.6vw, 36px);
  font-weight: 630;
  line-height: 1.15;
  letter-spacing: -0.04em;
}
.recent-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 40px 32px;
  align-items: start;
}

.all {
  display: flex;
  justify-content: center;
  padding-top: 24px;
}

.state {
  display: grid;
  justify-items: start;
  gap: 18px;
  margin-block: 72px;
  padding: 44px 40px;
  border: 1px dashed rgba(40, 97, 54, 0.3);
  border-radius: var(--radius);
  background: var(--white);
  color: var(--muted);
}

@media (max-width: 1050px) {
  .recent-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .recent-grid > :deep(.cta-card) { grid-column: 1 / -1; }
}
@media (max-width: 760px) {
  .home { padding-bottom: 64px; }
  .featured-wrap { padding: 32px 0 48px; }
  .recent { padding: 48px 0; }
  .recent-grid { grid-template-columns: 1fr; }
  .all .btn { width: 100%; }
}
</style>
