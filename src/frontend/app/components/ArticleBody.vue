<script setup lang="ts">
// O HTML vem de renderArticle (markdown-it com html: false): é seguro para v-html.
defineProps<{ html: string }>()
</script>

<template>
  <!-- eslint-disable-next-line vue/no-v-html -->
  <div class="prose" v-html="html" />
</template>

<style scoped>
.prose {
  font-size: 18px;
  line-height: 1.75;
  color: #2a2f2b;
}
.prose :deep(> * + *) { margin-top: 1.25em; }

.prose :deep(h2) {
  margin-top: 2.2em;
  color: var(--ink);
  font-size: clamp(26px, 2.4vw, 32px);
  font-weight: 630;
  line-height: 1.2;
  letter-spacing: -0.035em;
  scroll-margin-top: 100px;
}
.prose :deep(h3) {
  margin-top: 1.8em;
  color: var(--ink);
  font-size: 22px;
  font-weight: 600;
  line-height: 1.3;
  letter-spacing: -0.02em;
  scroll-margin-top: 100px;
}
.prose :deep(h4) { margin-top: 1.6em; font-size: 18px; font-weight: 600; color: var(--ink); }
.prose :deep(> :first-child) { margin-top: 0; }
.prose :deep(h2 + *),
.prose :deep(h3 + *) { margin-top: 0.7em; }

.prose :deep(a) {
  color: var(--forest);
  font-weight: 500;
  text-decoration: underline;
  text-decoration-color: rgba(40, 97, 54, 0.35);
  text-underline-offset: 3px;
  transition: text-decoration-color 0.2s;
}
.prose :deep(a:hover) { text-decoration-color: var(--green); }
.prose :deep(strong) { color: var(--ink); font-weight: 600; }

.prose :deep(ul),
.prose :deep(ol) { padding-left: 1.3em; }
.prose :deep(li + li) { margin-top: 0.45em; }
.prose :deep(li::marker) { color: var(--forest); font-weight: 600; }

/* Citação no estilo do design system: fio verde e fundo menta. */
.prose :deep(blockquote) {
  padding: 22px 26px;
  border-left: 4px solid var(--green);
  border-radius: 0 var(--radius) var(--radius) 0;
  background: var(--mint);
  color: var(--ink);
  font-size: 19px;
  font-weight: 500;
}
.prose :deep(blockquote > * + *) { margin-top: 0.8em; }

.prose :deep(img) {
  width: 100%;
  height: auto;
  border-radius: var(--radius);
}
.prose :deep(hr) {
  margin-block: 2.5em;
  border: 0;
  border-top: 1px solid var(--line);
}

.prose :deep(code) {
  padding: 0.15em 0.4em;
  border-radius: 6px;
  background: #e9ece8;
  font-size: 0.88em;
}
.prose :deep(pre) {
  overflow-x: auto;
  padding: 20px 22px;
  border-radius: var(--radius);
  background: var(--dark-2);
  color: var(--on-dark);
  font-size: 15px;
  line-height: 1.6;
}
.prose :deep(pre code) { padding: 0; background: none; font-size: inherit; }

.prose :deep(.table-wrap) {
  overflow-x: auto;
  border: 1px solid var(--line);
  border-radius: var(--radius);
  background: var(--white);
}
.prose :deep(table) {
  width: 100%;
  border-collapse: collapse;
  font-size: 15px;
  line-height: 1.5;
}
.prose :deep(th),
.prose :deep(td) {
  padding: 12px 16px;
  border-bottom: 1px solid var(--line);
  text-align: left;
  vertical-align: top;
}
.prose :deep(th) { background: #eef5f0; color: var(--forest); font-weight: 600; }
.prose :deep(tr:last-child td) { border-bottom: 0; }

@media (max-width: 760px) {
  .prose { font-size: 17px; }
}
</style>
