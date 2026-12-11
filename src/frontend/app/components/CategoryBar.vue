<script setup lang="ts">
import type { Category } from '~~/shared/types/api'

// Mesma chave da página: a lista de categorias é buscada uma vez só.
const { data: categories } = await useFetch<Category[]>('/api/categories', {
  key: 'categories',
  default: () => [],
})

const route = useRoute()
const active = computed(() => (route.path === '/artigos' ? queryString(route.query.categoria) ?? '' : null))
</script>

<template>
  <nav class="category-bar" aria-label="Categorias do blog">
    <div class="container bar-inner">
      <NuxtLink
        class="item"
        :to="listingLink()"
        :aria-current="active === '' ? 'page' : undefined"
      >
        Todos os artigos
      </NuxtLink>
      <NuxtLink
        v-for="c in categories"
        :key="c.slug"
        class="item"
        :to="listingLink(c.slug)"
        :aria-current="active === c.slug ? 'page' : undefined"
      >
        {{ c.name }}
      </NuxtLink>
    </div>
  </nav>
</template>

<style scoped>
.category-bar {
  background: var(--forest);
  color: #e8f3eb;
}
.bar-inner {
  display: flex;
  gap: 30px;
  height: 50px;
  align-items: stretch;
  overflow-x: auto;
  scrollbar-width: none;
}
.item {
  display: flex;
  align-items: center;
  flex-shrink: 0;
  font-size: 13px;
  font-weight: 500;
  border-bottom: 2px solid transparent;
  transition: color 0.2s, border-color 0.2s;
}
.item:hover { color: #fff; border-bottom-color: rgba(255, 255, 255, 0.5); }
.item[aria-current='page'] {
  color: #fff;
  font-weight: 600;
  border-bottom-color: var(--green);
}

@media (max-width: 760px) {
  .bar-inner { gap: 22px; height: 46px; }
}
</style>
