<script setup lang="ts">
import type { ArticleListItem, Category, Paginated } from '~~/shared/types/api'

const route = useRoute()
const category = computed(() => queryString(route.query.categoria))
const page = computed(() => parsePage(route.query.pagina))

const { data: categories, error: categoriesError } = await useFetch<Category[]>('/api/categories', {
  key: 'categories',
  default: () => [],
})

// Categoria inexistente é 404 de verdade (e não uma lista vazia com status 200,
// que o Google trataria como soft 404). Se a lista de categorias falhou não dá
// para afirmar nada, então não há 404 nesse caso.
function unknownCategory() {
  return !!category.value && !categoriesError.value && !categories.value.some((c) => c.slug === category.value)
}
const notFound = () => createError({ statusCode: 404, statusMessage: 'Categoria não encontrada', fatal: true })
if (unknownCategory()) throw notFound()
// Navegando no cliente para uma categoria inválida o setup não roda de novo.
watch(category, () => unknownCategory() && showError(notFound()))

const { data: articles, status, error, refresh } = await useFetch<Paginated<ArticleListItem>>('/api/articles', {
  key: 'articles',
  query: { category, page },
})

const activeCategory = computed(() => categories.value.find((c) => c.slug === category.value))
const pages = computed(() => totalPages(articles.value?.count ?? 0))
const items = computed(() => articles.value?.items ?? [])

const absoluteUrl = useAbsoluteUrl()
// A página 2 é conteúdo distinto da 1: canonical próprio (com a query) e
// título/descrição diferentes, senão viram duplicatas entre si.
const canonical = computed(() => absoluteUrl(listingPath(category.value, page.value)))
const suffix = computed(() => (page.value > 1 ? ` · Página ${page.value}` : ''))
const title = computed(() => `${activeCategory.value?.name ?? 'Artigos'}${suffix.value}`)
const description = computed(() => {
  const base =
    activeCategory.value?.description ||
    'Todos os artigos do blog do Grupo Enriquecedor sobre processo comercial e gestão de vendas.'
  return page.value > 1 ? `${base} Página ${page.value}.` : base
})

useSeoMeta({
  title,
  description,
  ogTitle: title,
  ogDescription: description,
  ogType: 'website',
  ogUrl: canonical,
})
useSocialImage()

useHead({
  link: [{ rel: 'canonical', href: canonical }],
  script: [
    {
      key: 'ld-breadcrumb',
      type: 'application/ld+json',
      innerHTML: () =>
        jsonLd(
          breadcrumbList([
            { name: 'Blog', url: absoluteUrl('/') },
            { name: 'Artigos', url: absoluteUrl('/artigos') },
            ...(activeCategory.value
              ? [{ name: activeCategory.value.name, url: absoluteUrl(listingPath(activeCategory.value.slug)) }]
              : []),
          ]),
        ),
    },
  ],
})
</script>

<template>
  <div>
    <header id="hero" class="listing-head">
      <div class="container">
        <span class="label">{{ activeCategory ? 'Categoria' : 'Blog' }}</span>
        <h1 class="section-title">
          <template v-if="activeCategory">{{ activeCategory.name }}</template>
          <template v-else>Todos os <em>artigos</em></template>
        </h1>
        <p v-if="activeCategory?.description" class="lead">{{ activeCategory.description }}</p>
        <p v-if="articles" class="count">
          {{ articles.count }} {{ articles.count === 1 ? 'artigo' : 'artigos' }}
        </p>
      </div>
    </header>

    <section id="artigos" class="container listing" aria-label="Lista de artigos">
      <div v-if="error" class="state" role="alert">
        <p>Não foi possível carregar os artigos agora.</p>
        <button class="btn" type="button" @click="refresh()">Tentar de novo</button>
      </div>

      <div v-else-if="status !== 'pending' && !items.length" class="state">
        <p v-if="category">Ainda não há artigos nesta categoria.</p>
        <p v-else>Ainda não há artigos publicados.</p>
        <NuxtLink v-if="category" class="text-link" :to="listingLink()">Ver todos os artigos <span aria-hidden="true">→</span></NuxtLink>
      </div>

      <template v-else>
        <div class="grid" :aria-busy="status === 'pending'">
          <ArticleCard v-for="a in items" :key="a.slug" :article="a" heading-level="h2" :hide-category="!!activeCategory" />
        </div>
        <ArticlePagination :page="page" :total="pages" :category="category" />
      </template>
    </section>

    <CtaBand />
    <StickyCta />
  </div>
</template>

<style scoped>
.listing-head {
  padding: 72px 0 8px;
}
.listing-head .section-title { margin-bottom: 14px; }
.listing-head .lead { max-width: 680px; }
.count {
  margin-top: 10px;
  font-size: 13px;
  color: var(--muted);
}

.listing { padding: 48px 0 112px; }
.grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 52px 32px;
  transition: opacity 0.2s;
}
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

@media (max-width: 1050px) {
  .grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
}
@media (max-width: 760px) {
  .listing-head { padding-top: 48px; }
  .listing { padding: 36px 0 74px; }
  .grid { grid-template-columns: 1fr; gap: 44px; }
  .state { padding: 32px 24px; }
}
</style>
