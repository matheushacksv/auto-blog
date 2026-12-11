<script setup lang="ts">
// Casca das páginas públicas (cabeçalho, categorias, rodapé). O admin usa
// o layout `admin` e não renderiza nada disto.
</script>

<template>
  <AppHeader />
  <CategoryBar />
  <main id="conteudo">
    <slot />
  </main>
  <AppFooter />
</template>
