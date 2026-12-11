<script setup lang="ts">
import type { ArticleDetail } from '~~/shared/types/api'

definePageMeta({ layout: 'admin' })

const api = useAdminApi()
const route = useRoute()
const slug = computed(() => String(route.params.slug))
const { data, error, status, refresh } = await useAsyncData<ArticleDetail | null>(
  () => `admin-article-${slug.value}`,
  () => api.get<ArticleDetail>(`/articles/${slug.value}`),
  { server: false, default: () => null, watch: [slug] },
)
useHead({ title: () => data.value?.title ?? 'Artigo' })
</script>

<template>
  <div>
    <!-- key: ao mudar o slug (renomeado no editor) o formulário recomeça do artigo novo. -->
    <AdminArticleForm v-if="data" :key="data.slug" :article="data" />
    <template v-else>
      <AdminPageHeader title="Artigo" />
      <AdminCard v-if="status === 'pending'"><p class="muted" role="status">Carregando…</p></AdminCard>
      <AdminCard v-else>
        <AdminEmptyState :title="error?.statusCode === 404 || (error as any)?.status === 404 ? 'Artigo não encontrado' : 'Não foi possível carregar o artigo'" :description="error?.message" icon="file-text">
          <NuxtLink to="/admin/artigos" class="btn btn-ghost btn-sm">Voltar para a lista</NuxtLink>
          <button type="button" class="btn btn-sm" @click="refresh()">Tentar de novo</button>
        </AdminEmptyState>
      </AdminCard>
    </template>
  </div>
</template>

<style scoped>
.muted { color: var(--muted); }
</style>
