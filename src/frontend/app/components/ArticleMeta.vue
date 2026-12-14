<script setup lang="ts">
const props = withDefaults(defineProps<{ publishedAt: string | null; readingTime: number; refreshedAt?: string | null }>(), { refreshedAt: null })
const date = computed(() => formatDate(props.publishedAt))
const refreshedDate = computed(() => formatDate(props.refreshedAt))
</script>

<template>
  <p class="article-meta">
    <time v-if="date" :datetime="publishedAt ?? undefined">{{ date }}</time>
    <template v-if="refreshedDate">
      <span class="dot" aria-hidden="true">·</span>
      <span>Atualizado em <time :datetime="refreshedAt ?? undefined" data-testid="refreshed-at">{{ refreshedDate }}</time></span>
    </template>
    <span v-if="date || refreshedDate" class="dot" aria-hidden="true">·</span>
    <span class="reading"><AppIcon name="clock" :size="14" />{{ readingTimeLabel(readingTime) }}</span>
  </p>
</template>

<style scoped>
.article-meta {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  font-size: 13px;
  color: var(--muted);
}
.reading {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}
</style>
