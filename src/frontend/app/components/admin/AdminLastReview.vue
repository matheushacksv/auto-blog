<script setup lang="ts">
import type { ReviewLastReview } from '~~/shared/types/review'
import { reviewIssues, reviewScoreBreakdown } from '~/utils/review-queue'

/** Nota da revisão automática com os descontos, afirmações sem fonte e demais problemas. */
const props = defineProps<{ review: ReviewLastReview }>()
const breakdown = computed(() => reviewScoreBreakdown(props.review))
const issues = computed(() => reviewIssues(props.review))
const claims = computed(() => props.review.unsupported_claims ?? [])
</script>

<template>
  <div class="last-review">
    <p class="review-score" data-testid="review-score">
      <strong>Nota da revisão:</strong> {{ review.score ?? '–' }}
      <span v-if="breakdown" class="breakdown">({{ breakdown }})</span>
    </p>
    <template v-if="claims.length">
      <p class="issues-title">Afirmações sem fonte nas notas de pesquisa</p>
      <ul class="issues" data-testid="review-claims">
        <li v-for="(claim, i) in claims" :key="i">{{ claim }}</li>
      </ul>
    </template>
    <template v-if="issues.length">
      <p class="issues-title">Problemas apontados</p>
      <ul class="issues">
        <li v-for="(issue, i) in issues" :key="i">{{ issue }}</li>
      </ul>
    </template>
  </div>
</template>

<style scoped>
.last-review { display: grid; gap: 4px; padding: 10px 12px; border-radius: 8px; background: #f6f7f5; min-width: 0; }
.review-score { margin: 0; font-size: 13px; }
.breakdown { color: var(--muted); }
.issues-title { margin: 4px 0 0; font-size: 12.5px; font-weight: 700; }
.issues { margin: 0; padding-left: 18px; font-size: 13px; overflow-wrap: anywhere; }
</style>
