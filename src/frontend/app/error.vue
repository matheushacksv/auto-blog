<script setup lang="ts">
import type { NuxtError } from '#app'

const props = defineProps<{ error: NuxtError }>()
const notFound = computed(() => props.error.statusCode === 404)

useHead({ title: () => (notFound.value ? 'Página não encontrada' : 'Erro') })
useSeoMeta({ robots: 'noindex' })

const voltar = () => clearError({ redirect: '/' })
</script>

<template>
  <a class="skip-link" href="#conteudo">Pular para o conteúdo</a>
  <AppHeader />
  <CategoryBar />
  <main id="conteudo" class="error-page">
    <div class="container">
      <span class="label">{{ notFound ? 'Erro 404' : `Erro ${error.statusCode}` }}</span>
      <h1 class="section-title">
        <template v-if="notFound">Esse conteúdo <em>não está aqui.</em></template>
        <template v-else>Algo deu errado <em>do nosso lado.</em></template>
      </h1>
      <p class="lead">
        <template v-if="notFound">O link pode estar errado ou o artigo saiu do ar. Os artigos publicados estão todos na listagem.</template>
        <template v-else>Tente de novo em alguns instantes. Se continuar, volte para o início.</template>
      </p>
      <div class="actions">
        <button class="btn" type="button" @click="voltar">Voltar ao início <span class="arrow" aria-hidden="true">→</span></button>
        <NuxtLink class="text-link" :to="listingLink()">Ver todos os artigos <span aria-hidden="true">→</span></NuxtLink>
      </div>
    </div>
  </main>
  <AppFooter />
</template>

<style scoped>
.error-page { padding: 112px 0 128px; }
.lead { max-width: 620px; }
.actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 18px 28px;
  margin-top: 36px;
}
@media (max-width: 760px) {
  .error-page { padding: 72px 0 88px; }
}
</style>
