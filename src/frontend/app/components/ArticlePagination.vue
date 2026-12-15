<script setup lang="ts">
/** `basePath` troca a listagem de artigos por outra página (ex.: a de um autor), com `?pagina=`. */
const props = defineProps<{ page: number; total: number; category?: string; basePath?: string }>()

const linkTo = (page: number) => (props.basePath ? (page > 1 ? `${props.basePath}?pagina=${page}` : props.basePath) : listingLink(props.category, page))
</script>

<template>
  <nav v-if="total > 1" class="pagination" aria-label="Paginação dos artigos">
    <NuxtLink v-if="page > 1" class="step" :to="linkTo(page - 1)" rel="prev">
      <AppIcon name="arrow-left" :size="18" /> Mais recentes
    </NuxtLink>
    <span v-else class="step" aria-hidden="true" />
    <span class="where">Página {{ page }} de {{ total }}</span>
    <NuxtLink v-if="page < total" class="step" :to="linkTo(page + 1)" rel="next">
      Mais antigos <AppIcon name="arrow-right" :size="18" />
    </NuxtLink>
    <span v-else class="step" aria-hidden="true" />
  </nav>
</template>

<style scoped>
.pagination {
  display: grid;
  grid-template-columns: 1fr auto 1fr;
  align-items: center;
  gap: 16px;
  margin-top: 56px;
}
.step {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  color: var(--forest);
  font-size: 14px;
  font-weight: 700;
}
.step:last-child { justify-self: end; }
a.step:hover { color: var(--green-hover); }
.where { font-size: 13px; color: var(--muted); }
</style>
