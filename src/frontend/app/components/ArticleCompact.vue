<script setup lang="ts">
import type { ArticleListItem } from '~~/shared/types/api'

defineProps<{ article: ArticleListItem }>()
</script>

<template>
  <article class="compact">
    <ArticleCover class="thumb" :slug="article.slug" :src="article.cover_image_url" sizes="140px" />
    <div>
      <h3>
        <NuxtLink class="stretched" :to="`/artigos/${article.slug}`">{{ article.title }}</NuxtLink>
      </h3>
      <time v-if="article.published_at" :datetime="article.published_at">{{ formatDate(article.published_at) }}</time>
    </div>
  </article>
</template>

<style scoped>
.compact {
  position: relative;
  display: grid;
  grid-template-columns: 140px minmax(0, 1fr);
  gap: 18px;
  align-items: center;
}
.compact:focus-within { outline: 3px solid var(--green); outline-offset: 4px; border-radius: 10px; }
.thumb { border-radius: 10px; }
h3 {
  display: -webkit-box;
  -webkit-line-clamp: 3;
  -webkit-box-orient: vertical;
  overflow: hidden;
  font-size: 15px;
  font-weight: 600;
  line-height: 1.4;
  letter-spacing: -0.015em;
  transition: color 0.2s;
}
.compact:hover h3 { color: var(--forest); }
.stretched { outline: none; }
.stretched::after { content: ''; position: absolute; inset: 0; }
time {
  display: block;
  margin-top: 6px;
  font-size: 12px;
  color: var(--muted);
}

@media (max-width: 760px) {
  .compact { grid-template-columns: 112px minmax(0, 1fr); gap: 14px; }
}
</style>
