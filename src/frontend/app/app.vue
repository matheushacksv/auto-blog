<script setup lang="ts">
// Função e não string: sem título de página, fica só o nome do blog (sem " · " sobrando).
useHead({
  titleTemplate: (t) => (t ? `${t} · Blog Grupo Enriquecedor` : 'Blog Grupo Enriquecedor'),
})

// Padrões do site; cada página sobrescreve o que for dela (a última entrada vence).
const description =
  'Artigos práticos sobre processo comercial, gestão de times de vendas e conversão de oportunidades, do Grupo Enriquecedor.'
useSeoMeta({ description, ogDescription: description, ogSiteName: 'Blog Grupo Enriquecedor', ogLocale: 'pt_BR' })
useSocialImage()
</script>

<template>
  <a class="skip-link" href="#conteudo">Pular para o conteúdo</a>
  <!-- Cabeçalho/rodapé públicos ficam em layouts/default.vue; o admin usa layouts/admin.vue. -->
  <NuxtLayout>
    <NuxtPage />
  </NuxtLayout>
</template>
