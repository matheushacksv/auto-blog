<script setup lang="ts">
const props = defineProps<{ publishedAt: string | null; readingTime: number }>()
const date = computed(() => formatDate(props.publishedAt))
</script>

<template>
  <p class="article-meta">
    <time v-if="date" :datetime="publishedAt ?? undefined">{{ date }}</time>
    <span v-if="date" class="dot" aria-hidden="true">·</span>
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
