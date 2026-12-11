<script setup lang="ts">
import type { HomeSection } from '~/utils/home'

defineProps<{ section: HomeSection }>()
</script>

<template>
  <section class="category-section" :aria-labelledby="`secao-${section.category.slug}`">
    <header class="head">
      <h2 :id="`secao-${section.category.slug}`">{{ section.category.name }}</h2>
      <NuxtLink class="text-link" :to="listingLink(section.category.slug)">
        Ver tudo <span class="sr-only">sobre {{ section.category.name }}</span><AppIcon name="arrow-right" :size="16" />
      </NuxtLink>
    </header>
    <div class="grid" :class="{ 'no-list': !section.more.length }">
      <ArticleCard v-for="a in section.highlights" :key="a.slug" :article="a" hide-category />
      <div v-if="section.more.length" class="list">
        <ArticleCompact v-for="a in section.more" :key="a.slug" :article="a" />
      </div>
    </div>
  </section>
</template>

<style scoped>
.category-section {
  padding: 64px 0;
  border-top: 1px solid var(--line);
}
.head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 20px;
  margin-bottom: 36px;
}
h2 {
  font-size: clamp(28px, 2.6vw, 36px);
  font-weight: 630;
  line-height: 1.15;
  letter-spacing: -0.04em;
}
.grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 40px 32px;
  align-items: start;
}
.list {
  display: grid;
  gap: 22px;
}

@media (max-width: 1050px) {
  .grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .list { grid-column: 1 / -1; grid-template-columns: repeat(2, minmax(0, 1fr)); }
}
@media (max-width: 760px) {
  .category-section { padding: 48px 0; }
  .grid { grid-template-columns: 1fr; }
  .list { grid-template-columns: 1fr; }
}
</style>
