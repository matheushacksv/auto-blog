<script setup lang="ts">
import type { ArticleDetail, ArticleListItem } from '~~/shared/types/api'

/**
 * Marcação do artigo público. Usada pela página `/artigos/[slug]` e pela prévia do admin,
 * que mostram exatamente o mesmo layout.
 */
const props = withDefaults(
  defineProps<{
    article: Pick<ArticleDetail, 'slug' | 'title' | 'excerpt' | 'meta_description' | 'content' | 'cover_image_url' | 'published_at' | 'reading_time' | 'author' | 'category' | 'tags' | 'sources'> & { refreshed_at?: string | null }
    pageUrl: string
    related?: ArticleListItem[]
  }>(),
  { related: () => [] },
)

const rendered = computed(() => renderArticle(props.article.content ?? ''))
const lead = computed(() => articleLead(props.article))
const authorHref = computed(() => authorLink(props.article.author))
</script>

<template>
  <div>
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
              <AuthorAvatar :name="article.author.name" :src="article.author.avatar_url" :focus="article.author.avatar_focus" :size="46" />
              <div>
                <p class="author-name">
                  Por
                  <NuxtLink v-if="authorHref" :to="authorHref" class="author-link" rel="author">{{ article.author.name }}</NuxtLink>
                  <template v-else>{{ article.author.name }}</template>
                  <span v-if="article.author.role" class="author-role">, {{ article.author.role }}</span>
                </p>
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
.author-name { font-size: 15px; font-weight: 600; overflow-wrap: anywhere; }
.author-link { color: var(--forest); }
.author-link:hover { color: var(--green-hover); text-decoration: underline; }
.author-role { font-weight: 400; color: var(--muted); }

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
