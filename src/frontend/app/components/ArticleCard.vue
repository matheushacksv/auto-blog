<script setup lang="ts">
import type { ArticleListItem } from '~~/shared/types/api'

withDefaults(
  defineProps<{
    article: ArticleListItem
    headingLevel?: 'h2' | 'h3'
    /** Dentro da seção de uma categoria o rótulo só repetiria o título da seção. */
    hideCategory?: boolean
  }>(),
  { headingLevel: 'h3', hideCategory: false },
)
</script>

<template>
  <article class="article-card">
    <ArticleCover :slug="article.slug" :src="article.cover_image_url" sizes="(max-width: 760px) 100vw, (max-width: 1050px) 50vw, 400px" />
    <div class="body">
      <span v-if="article.category && !hideCategory" class="label">{{ article.category.name }}</span>
      <component :is="headingLevel" class="title">
        <NuxtLink class="stretched" :to="`/artigos/${article.slug}`">{{ article.title }}</NuxtLink>
      </component>
      <p class="excerpt">{{ article.excerpt }}</p>
      <ArticleMeta :published-at="article.published_at" :reading-time="article.reading_time" />
    </div>
  </article>
</template>

<style scoped>
.article-card {
  position: relative;
  display: flex;
  flex-direction: column;
  gap: 22px;
}
.article-card:focus-within { outline: 3px solid var(--green); outline-offset: 6px; border-radius: var(--radius); }
.article-card:hover :deep(.cover img),
.article-card:hover :deep(.cover .art) { transform: scale(1.035); }

.body {
  display: flex;
  flex: 1;
  flex-direction: column;
  gap: 10px;
}
.title {
  font-size: 21px;
  font-weight: 600;
  line-height: 1.3;
  letter-spacing: -0.025em;
  transition: color 0.2s;
}
.article-card:hover .title { color: var(--forest); }
.stretched { outline: none; }
.stretched::after { content: ''; position: absolute; inset: 0; }
.excerpt {
  display: -webkit-box;
  -webkit-line-clamp: 3;
  -webkit-box-orient: vertical;
  overflow: hidden;
  font-size: 15px;
  color: var(--muted);
}
.article-meta { margin-top: auto; padding-top: 4px; }
</style>
