<script setup lang="ts">
import type { ArticleListItem } from '~~/shared/types/api'

defineProps<{ article: ArticleListItem }>()
</script>

<template>
  <article class="featured">
    <ArticleCover :slug="article.slug" :src="article.cover_image_url" eager sizes="(max-width: 1050px) 100vw, 660px" />
    <div class="copy">
      <span class="label">{{ article.category?.name ?? 'Mais recente' }}</span>
      <h2>
        <NuxtLink class="stretched" :to="`/artigos/${article.slug}`">{{ article.title }}</NuxtLink>
      </h2>
      <p class="excerpt">{{ article.excerpt }}</p>
      <div class="foot">
        <ArticleMeta :published-at="article.published_at" :reading-time="article.reading_time" />
        <span class="text-link" aria-hidden="true">Ler artigo <span class="arrow">↗</span></span>
      </div>
    </div>
  </article>
</template>

<style scoped>
.featured {
  position: relative;
  display: grid;
  grid-template-columns: minmax(0, 1.12fr) minmax(0, 1fr);
  gap: 56px;
  align-items: center;
}
.featured:focus-within { outline: 3px solid var(--green); outline-offset: 8px; border-radius: var(--radius); }
.featured:hover :deep(.cover img),
.featured:hover :deep(.cover .art) { transform: scale(1.025); }

.copy {
  display: grid;
  gap: 18px;
  justify-items: start;
}
h2 {
  color: var(--forest);
  font-size: clamp(32px, 3.4vw, 48px);
  font-weight: 630;
  line-height: 1.12;
  letter-spacing: -0.045em;
}
.featured:hover h2 { color: var(--ink); }
.stretched { outline: none; }
.stretched::after { content: ''; position: absolute; inset: 0; }
.excerpt {
  display: -webkit-box;
  -webkit-line-clamp: 4;
  -webkit-box-orient: vertical;
  overflow: hidden;
  font-size: 17px;
  line-height: 1.65;
  color: var(--muted);
}
.foot {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 12px 28px;
  margin-top: 4px;
}

@media (max-width: 1050px) {
  .featured { grid-template-columns: 1fr; gap: 30px; }
}
@media (max-width: 760px) {
  h2 { font-size: clamp(28px, 8vw, 34px); }
  .excerpt { font-size: 16px; }
}
</style>
