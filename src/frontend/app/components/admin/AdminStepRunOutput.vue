<script setup lang="ts">
/**
 * Saída de uma etapa executada, por kind: notas da pesquisa, versão do artigo
 * (Markdown renderizado), capa, nota/feedback da revisão ou resultado da
 * publicação. Usado no painel da tela de execução.
 */
import type { WorkflowStepRun } from '~~/shared/types/workflows'
import { formatDateTime } from '~/utils/admin'
import { actorLabel, decisionLabel, describeWorkflowError, formatUsd, STEP_STATUS_LABEL } from '~/utils/workflows'

const props = withDefaults(defineProps<{ run: WorkflowStepRun; runId?: number | null }>(), { runId: null })

const errorInfo = computed(() => describeWorkflowError(props.run.error, null, { kind: props.run.kind }))
const approvalActor = computed(() => actorLabel(props.run.output?.decided_by))
const output = computed(() => props.run.output ?? {})
const article = computed(() => output.value.article ?? null)
const articleHtml = computed(() => (article.value?.content ? renderArticle(article.value.content).html : ''))
const PUBLISH_LABEL: Record<string, string> = { published: 'Publicado', review: 'Em revisão', draft: 'Rascunho' }
const tokens = computed(() => (props.run.input_tokens || props.run.output_tokens ? `${props.run.input_tokens ?? 0} / ${props.run.output_tokens ?? 0}` : ''))
</script>

<template>
  <article class="step-output" :data-kind="run.kind" :data-status="run.status">
    <header class="head">
      <span class="iter">{{ run.iteration }}ª volta</span>
      <AdminStatusBadge :status="run.status" :label="STEP_STATUS_LABEL[run.status]" />
    </header>
    <p v-if="run.summary" class="summary">{{ run.summary }}</p>
    <div v-if="run.error" class="errorbox">
      <p class="error" role="alert" data-testid="step-error">{{ errorInfo?.message }}</p>
      <NuxtLink v-if="errorInfo?.link" :to="errorInfo.link.href" class="error-link">{{ errorInfo.link.label }}</NuxtLink>
      <details class="tech">
        <summary>Detalhes técnicos</summary>
        <pre>{{ run.error }}</pre>
      </details>
    </div>

    <template v-if="run.kind === 'research'">
      <h4>Notas da pesquisa</h4>
      <p v-if="output.notes" class="notes">{{ output.notes }}</p>
      <p v-else class="muted">Sem notas registradas.</p>
    </template>

    <template v-else-if="run.kind === 'draft' || run.kind === 'rewrite'">
      <template v-if="article">
        <h4>{{ run.kind === 'rewrite' ? 'Versão reescrita' : 'Artigo gerado' }}</h4>
        <p v-if="article.title" class="article-title">{{ article.title }}</p>
        <p v-if="article.excerpt" class="excerpt">{{ article.excerpt }}</p>
        <p v-if="article.meta_description" class="meta"><strong>Meta descrição:</strong> {{ article.meta_description }}</p>
        <ul v-if="article.tags?.length" class="tags" aria-label="Tags do artigo">
          <li v-for="tag in article.tags" :key="tag">{{ tag }}</li>
        </ul>
        <!-- renderArticle usa markdown-it com html: false: seguro para v-html. -->
        <div v-if="articleHtml" class="article-body"><ArticleBody :html="articleHtml" /></div>
      </template>
      <p v-else class="muted">Nenhum artigo nesta volta.</p>
    </template>

    <template v-else-if="run.kind === 'image'">
      <h4>Capa gerada</h4>
      <img v-if="output.cover_image_url" class="cover" :src="output.cover_image_url" alt="Capa gerada pelo fluxo" loading="lazy">
      <p v-else class="muted">Nenhuma capa gerada.</p>
      <p v-if="output.prompt" class="prompt"><strong>Prompt:</strong> {{ output.prompt }}</p>
    </template>

    <template v-else-if="run.kind === 'review'">
      <h4>Revisão</h4>
      <p class="score">
        <strong>{{ output.score ?? '–' }}</strong><span>/100</span>
        <span class="verdict" :class="{ ok: output.approved, bad: !output.approved }">{{ output.approved ? 'Aprovado' : 'Reprovado' }}</span>
      </p>
      <dl v-if="output.penalties" class="score-breakdown" data-testid="review-score-breakdown">
        <div><dt>Nota da IA</dt><dd>{{ output.slop?.llm_score ?? '–' }}</dd></div>
        <div><dt>−clichês</dt><dd>−{{ output.penalties.slop ?? 0 }}</dd></div>
        <div><dt>−sem fonte</dt><dd>−{{ output.penalties.fact_check ?? 0 }}</dd></div>
        <div><dt>−sem experiência</dt><dd>−{{ output.penalties.experience ?? 0 }}</dd></div>
        <div><dt>−tema duplicado</dt><dd>−{{ output.penalties.duplicate ?? 0 }}</dd></div>
        <div v-if="output.penalties.competitors"><dt>−concorrentes</dt><dd>−{{ output.penalties.competitors }}</dd></div>
        <div class="final"><dt>Nota final</dt><dd>{{ output.score ?? '–' }}</dd></div>
      </dl>
      <p v-else-if="output.slop" class="meta" data-testid="review-slop">
        Nota da IA: {{ output.slop.llm_score ?? '–' }} · Penalidade por clichês: −{{ output.slop.penalty ?? 0 }} · Nota final: {{ output.score ?? '–' }}
      </p>
      <template v-if="output.slop?.hits?.length">
        <p class="issues-title">Clichês de IA</p>
        <ul class="issues" data-testid="review-slop-hits">
          <li v-for="(hit, i) in output.slop.hits" :key="i">{{ hit.phrase }} ({{ hit.count ?? 0 }}×)</li>
        </ul>
      </template>
      <template v-if="output.fact_check?.unsupported_claims?.length">
        <p class="issues-title">Afirmações sem fonte</p>
        <ul class="issues" data-testid="unsupported-claims">
          <li v-for="(claim, i) in output.fact_check.unsupported_claims" :key="i">{{ claim }}</li>
        </ul>
      </template>
      <p v-if="output.duplicate_of" class="duplicate" data-testid="duplicate-of">
        Parecido com:
        <NuxtLink :to="`/artigos/${output.duplicate_of.slug}`">{{ output.duplicate_of.title }}</NuxtLink>
        <span class="meta">(/artigos/{{ output.duplicate_of.slug }})</span>
      </p>
      <p v-if="output.feedback" class="feedback">{{ output.feedback }}</p>
      <template v-if="output.issues?.length">
        <p class="issues-title">Pontos a corrigir</p>
        <ul class="issues">
          <li v-for="(issue, i) in output.issues" :key="i">{{ issue }}</li>
        </ul>
      </template>
    </template>

    <template v-else-if="run.kind === 'approval'">
      <h4>Aprovação manual</h4>
      <template v-if="output.decision">
        <p class="approval-decision" data-testid="approval-decision">
          <strong>{{ decisionLabel(String(output.decision)) }}</strong>
          <span v-if="output.decided_at" class="meta"> · {{ formatDateTime(output.decided_at) }}</span>
        </p>
        <p class="meta" data-testid="approval-decided-by">
          {{ approvalActor ? `Decidido por ${approvalActor}` : 'Decidido automaticamente por prazo' }}
        </p>
        <p v-if="output.comment" class="feedback" data-testid="approval-comment"><strong>Comentário:</strong> {{ output.comment }}</p>
      </template>
      <template v-else-if="run.status === 'waiting'">
        <p class="meta">Aguardando aprovação do admin.</p>
        <NuxtLink :to="runId ? `/admin/revisao?run=${runId}` : '/admin/revisao'" class="review-link">Revisar agora</NuxtLink>
      </template>
      <p v-else class="muted">Sem decisão registrada.</p>
    </template>

    <template v-else-if="run.kind === 'publish'">
      <h4>Publicação</h4>
      <p v-if="output.status" class="publish">
        Artigo salvo como <strong>{{ PUBLISH_LABEL[output.status] ?? output.status }}</strong>.
        <NuxtLink v-if="output.slug" :to="`/admin/artigos/${output.slug}`">Abrir artigo</NuxtLink>
      </p>
      <p v-else class="muted">Sem resultado de publicação.</p>
    </template>

    <p v-else class="muted">Sem saída registrada para esta etapa.</p>

    <footer v-if="run.model_used || tokens || run.cost_usd" class="foot">
      <span v-if="run.model_used" class="mono">{{ run.model_used }}</span>
      <span v-if="tokens" class="mono">{{ tokens }} tokens</span>
      <span v-if="run.cost_usd" class="mono" data-testid="step-cost">{{ formatUsd(run.cost_usd) }}</span>
    </footer>
  </article>
</template>

<style scoped>
.step-output { display: grid; gap: 8px; min-width: 0; }
.head { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.iter { font-size: 11px; font-weight: 700; letter-spacing: 0.06em; text-transform: uppercase; color: var(--muted); }
.summary { margin: 0; font-size: 13px; color: var(--muted); }
h4 { margin: 6px 0 0; font-size: 13px; font-weight: 700; color: var(--ink); }
.notes { margin: 0; max-height: 320px; overflow: auto; padding: 10px 12px; border-radius: 8px; background: #f6f7f5; font-size: 13px; white-space: pre-wrap; overflow-wrap: anywhere; }
.article-title { margin: 0; font-size: 16px; font-weight: 650; }
.excerpt { margin: 0; font-size: 13.5px; color: var(--muted); }
.meta { margin: 0; font-size: 13px; color: var(--muted); }
.tags { display: flex; flex-wrap: wrap; gap: 4px; margin: 0; padding: 0; list-style: none; }
.tags li { padding: 2px 8px; border-radius: 999px; background: var(--mint); color: var(--forest); font-size: 11.5px; font-weight: 600; }
.article-body { max-height: 460px; overflow: auto; padding: 4px 12px; border: 1px solid var(--line); border-radius: 8px; }
.cover { width: 100%; height: auto; border-radius: 8px; border: 1px solid var(--line); }
.prompt { margin: 0; font-size: 12.5px; color: var(--muted); overflow-wrap: anywhere; }
.score { display: flex; align-items: baseline; gap: 4px; margin: 0; font-size: 14px; }
.score strong { font-size: 30px; line-height: 1; letter-spacing: -0.03em; color: var(--ink); }
.verdict { margin-left: 8px; padding: 2px 8px; border-radius: 999px; font-size: 11.5px; font-weight: 700; }
.verdict.ok { background: var(--mint); color: var(--forest); }
.verdict.bad { background: var(--a-danger-bg); color: var(--a-danger); }
.score-breakdown { display: grid; gap: 5px; margin: 4px 0; padding: 10px 12px; border-radius: 8px; background: #f6f7f5; font-size: 12.5px; }
.score-breakdown div { display: flex; align-items: center; justify-content: space-between; gap: 12px; }
.score-breakdown dt { color: var(--muted); }
.score-breakdown dd { margin: 0; font-variant-numeric: tabular-nums; font-weight: 650; }
.score-breakdown .final { margin-top: 3px; padding-top: 6px; border-top: 1px solid var(--line); color: var(--ink); }
.duplicate { margin: 0; font-size: 13px; overflow-wrap: anywhere; }
.duplicate a { color: var(--forest); font-weight: 650; text-decoration: underline; }
.duplicate .meta { margin-left: 4px; }
.feedback { margin: 0; font-size: 13.5px; white-space: pre-wrap; }
.approval-decision { margin: 0; font-size: 14px; }
.approval-decision strong { color: var(--ink); }
.review-link { justify-self: start; display: inline-flex; align-items: center; justify-content: center; padding: 8px 14px; border-radius: 8px; background: var(--forest); color: #fff; font-size: 13px; font-weight: 650; text-decoration: none; }
.review-link:hover { background: #1c4a2a; }
.issues-title { margin: 4px 0 0; font-size: 12.5px; font-weight: 700; }
.issues { margin: 0; padding-left: 18px; font-size: 13px; }
.publish { margin: 0; font-size: 13.5px; }
.publish a { margin-left: 6px; color: var(--forest); font-weight: 600; text-decoration: underline; }
.errorbox { display: grid; gap: 6px; }
.error { margin: 0; padding: 8px 10px; border-radius: 8px; background: var(--a-danger-bg); color: var(--a-danger); font-size: 13px; font-weight: 600; }
.error-link { justify-self: start; color: var(--forest); font-size: 12.5px; font-weight: 700; text-decoration: underline; }
.tech { font-size: 11.5px; color: var(--muted); }
.tech summary { cursor: pointer; }
.tech pre { margin: 6px 0 0; padding: 8px; max-height: 180px; overflow: auto; border-radius: 6px; background: #f6f7f5; font-family: ui-monospace, monospace; font-size: 11.5px; white-space: pre-wrap; word-break: break-word; }
.muted { margin: 0; font-size: 13px; color: var(--muted); }
.foot { display: flex; flex-wrap: wrap; gap: 10px; margin-top: 4px; font-size: 11px; color: var(--muted); }
.mono { font-family: ui-monospace, monospace; overflow-wrap: anywhere; }
</style>
