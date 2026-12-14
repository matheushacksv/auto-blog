<script setup lang="ts">
import type { ArticleAnalysis } from '~~/shared/types/editor'
import { CHECK_ICON, CHECK_STATUS_LABEL, scoreTone } from '~/utils/analysis'

/**
 * Resultado da análise de SEO e clichês (`POST /articles/analyze`): nota circular, palavra-chave,
 * checks, clichês (o botão pede ao editor para selecionar a primeira ocorrência), FAQ e links.
 */
const props = defineProps<{ analysis: ArticleAnalysis | null; loading?: boolean; error?: string }>()
const emit = defineEmits<{ 'select-phrase': [phrase: string]; retry: [] }>()

const RADIUS = 34
const CIRC = 2 * Math.PI * RADIUS
const score = computed(() => Math.max(0, Math.min(100, Math.round(props.analysis?.score ?? 0))))
const tone = computed(() => scoreTone(score.value))
const dash = computed(() => `${(CIRC * score.value) / 100} ${CIRC}`)
</script>

<template>
  <div class="analysis" :aria-busy="loading ? 'true' : undefined">
    <p v-if="error" class="err" role="alert">
      {{ error }} <button type="button" class="linkbtn" @click="emit('retry')">Tentar de novo</button>
    </p>
    <p v-if="!analysis && !error" class="empty" role="status">{{ loading ? 'Analisando…' : 'Escreva o título e o texto para ver a análise.' }}</p>

    <template v-if="analysis">
      <div class="top">
        <div class="score" :data-tone="tone" role="img" :aria-label="`Nota ${score} de 100`">
          <svg viewBox="0 0 80 80" width="84" height="84" aria-hidden="true">
            <circle cx="40" cy="40" :r="RADIUS" class="track" />
            <circle cx="40" cy="40" :r="RADIUS" class="arc" :stroke-dasharray="dash" transform="rotate(-90 40 40)" />
          </svg>
          <span class="num" data-testid="score">{{ score }}</span>
        </div>
        <div class="facts">
          <p class="fact"><span>Palavra-chave</span> <strong data-testid="keyword">{{ analysis.focus_keyword || 'não detectada' }}</strong></p>
          <p class="fact"><span>Tamanho</span> <strong>{{ analysis.word_count }} palavras · {{ analysis.reading_minutes }} min</strong></p>
          <p class="fact"><span>Links</span> <strong>{{ analysis.links.internal }} internos · {{ analysis.links.external }} externos</strong></p>
          <p v-if="loading" class="updating" role="status">Atualizando…</p>
        </div>
      </div>

      <ul class="checks" aria-label="Verificações">
        <li v-for="c in analysis.checks" :key="c.key" :data-status="c.status" :data-check="c.key">
          <AppIcon :name="CHECK_ICON[c.status]" :size="16" />
          <div>
            <p class="c-label">{{ c.label }}<span class="sr-only"> — {{ CHECK_STATUS_LABEL[c.status] }}</span></p>
            <p class="c-detail">{{ c.detail }}</p>
          </div>
        </li>
      </ul>

      <section v-if="analysis.slop.hits.length" class="block" aria-labelledby="slop-title">
        <h3 id="slop-title">Clichês encontrados <span v-if="analysis.slop.penalty" class="pen">−{{ analysis.slop.penalty }}</span></h3>
        <ul class="slop">
          <li v-for="h in analysis.slop.hits" :key="h.phrase">
            <button type="button" class="slop-btn" :title="`Selecionar “${h.phrase}” no texto`" @click="emit('select-phrase', h.phrase)">
              “{{ h.phrase }}” <span class="n">×{{ h.count }}</span>
            </button>
          </li>
        </ul>
      </section>

      <section v-if="analysis.links.broken_internal.length" class="block" aria-labelledby="broken-title">
        <h3 id="broken-title">Links internos quebrados</h3>
        <ul class="plain">
          <li v-for="p in analysis.links.broken_internal" :key="p"><code>{{ p }}</code></li>
        </ul>
      </section>

      <section v-if="analysis.faq.length" class="block" aria-labelledby="faq-title">
        <h3 id="faq-title">Perguntas frequentes ({{ analysis.faq.length }})</h3>
        <ul class="plain">
          <li v-for="q in analysis.faq" :key="q.question">{{ q.question }}</li>
        </ul>
      </section>
    </template>
  </div>
</template>

<style scoped>
.analysis { display: grid; gap: 16px; min-width: 0; }
.empty, .updating { margin: 0; font-size: 13.5px; color: var(--muted); }
.err { margin: 0; padding: 10px 12px; border-radius: 8px; background: var(--a-danger-bg); color: var(--a-danger); font-size: 13px; font-weight: 600; }
.linkbtn { padding: 0; border: 0; background: none; color: inherit; font-weight: 700; text-decoration: underline; }
.top { display: flex; align-items: center; gap: 16px; }
.score { position: relative; flex: 0 0 auto; width: 84px; height: 84px; --c: var(--a-warn); }
.score[data-tone='ok'] { --c: #1f7a3a; }
.score[data-tone='fail'] { --c: var(--a-danger); }
.track { fill: none; stroke: #e4e8e3; stroke-width: 7; }
.arc { fill: none; stroke: var(--c); stroke-width: 7; stroke-linecap: round; transition: stroke-dasharray 0.3s; }
.num { position: absolute; inset: 0; display: grid; place-items: center; font-size: 24px; font-weight: 700; color: var(--c); font-variant-numeric: tabular-nums; }
.facts { display: grid; gap: 4px; min-width: 0; }
.fact { margin: 0; display: flex; flex-wrap: wrap; gap: 6px; font-size: 13px; }
.fact span { color: var(--muted); }
.fact strong { overflow-wrap: anywhere; }
.checks { display: grid; gap: 8px; margin: 0; padding: 0; list-style: none; }
.checks li { display: grid; grid-template-columns: 16px minmax(0, 1fr); gap: 10px; align-items: start; }
.checks li > :deep(svg) { margin-top: 2px; }
.checks li[data-status='ok'] { color: #1f7a3a; }
.checks li[data-status='warn'] { color: var(--a-warn); }
.checks li[data-status='fail'] { color: var(--a-danger); }
.c-label { margin: 0; font-size: 13.5px; font-weight: 650; color: var(--ink); }
.c-detail { margin: 0; font-size: 12.5px; color: var(--muted); overflow-wrap: anywhere; }
.block h3 { margin: 0 0 6px; font-size: 13px; font-weight: 700; }
.pen { margin-left: 4px; color: var(--a-danger); }
.slop { display: flex; flex-wrap: wrap; gap: 6px; margin: 0; padding: 0; list-style: none; }
.slop-btn { padding: 3px 10px; border: 1px solid #e3b7b2; border-radius: 999px; background: var(--a-danger-bg); color: var(--a-danger); font-size: 12.5px; font-weight: 600; }
.slop-btn:hover { background: #fbd9d4; }
.slop-btn:focus-visible { outline: 3px solid var(--green); outline-offset: 1px; }
.n { opacity: 0.8; }
.plain { display: grid; gap: 4px; margin: 0; padding-left: 18px; font-size: 13px; overflow-wrap: anywhere; }
</style>
