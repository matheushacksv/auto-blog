<script setup lang="ts">
import type { ReviewArticle, ReviewPendingRefresh, ReviewQueue, ReviewWaitingRun } from '~~/shared/types/review'
import type { Persona, RunPersona } from '~~/shared/types/personas'
import type {
  ApprovalAction, ApprovalArticleInput, ApprovalInput, CompetitorMention, CoverJob, CoverRegenerateInput, Workflow, WorkflowArticleOutput, WorkflowRunDetail,
} from '~~/shared/types/workflows'
import { formatDateTime } from '~/utils/admin'
import { compatiblePersonas } from '~/utils/personas'
import { formatCompetitors } from '~/utils/sources'
import { findPhrase } from '~/utils/analysis'
import { refreshReasonLabel } from '~/utils/search-console'
import { buildPreviewPayload, openBlogPreview } from '~/utils/blog-preview'
import { formatDeadline, formatWaitingSince, originLabel } from '~/utils/review-queue'

definePageMeta({ layout: 'admin' })
useHead({ title: 'Para revisar' })

const api = useAdminApi()
const toast = useToast()
const route = useRoute()
const { refresh: refreshCount, set: setCounts } = useReviewQueueCount()

const { data, status, error, refresh } = await useAsyncData<ReviewQueue | null>(
  'admin-review-queue',
  () => api.get<ReviewQueue>('/review-queue'),
  { server: false, default: () => null },
)

const waiting = computed(() => data.value?.waiting_runs ?? [])
const articles = computed(() => data.value?.review_articles ?? [])
const pendingRefreshes = computed(() => data.value?.pending_refreshes ?? [])
const isEmpty = computed(() => !!data.value && !waiting.value.length && !articles.value.length && !pendingRefreshes.value.length)

watch(data, (queue) => {
  if (queue?.counts) setCounts(queue.counts)
}, { immediate: true })

async function reloadQueue() {
  await refresh()
  if (data.value?.counts) setCounts(data.value.counts)
  else await refreshCount()
}

// ---------- Painel de aprovação (run aguardando) ----------

const reviewingId = ref<number | null>(null)
const reviewingRun = computed<ReviewWaitingRun | null>(() => waiting.value.find((r) => r.run_id === reviewingId.value) ?? null)
const reviewPanel = ref<HTMLElement | null>(null)
const loadingArticle = ref(false)
const form = reactive<ApprovalArticleInput>({
  title: '',
  excerpt: '',
  meta_description: '',
  content: '',
  tags: [],
})
const { errors, clear, apply: applyError } = useFormErrors(['title', 'excerpt', 'meta_description', 'content', 'tags'])
const comment = ref('')
const commentError = ref('')
const acting = ref<ApprovalAction | null>(null)
const askReject = ref(false)

function fillForm(run: ReviewWaitingRun, full?: WorkflowArticleOutput | null) {
  const inline = run.article
  const src = full ?? {}
  form.title = src.title ?? inline.title ?? ''
  form.excerpt = src.excerpt ?? inline.excerpt ?? ''
  form.meta_description = src.meta_description ?? inline.meta_description ?? ''
  form.content = src.content ?? inline.content ?? ''
  form.tags = [...(src.tags ?? inline.tags ?? [])]
}

function articleFromRunDetail(detail: WorkflowRunDetail): WorkflowArticleOutput | null {
  for (const stepRun of [...(detail.steps ?? [])].reverse()) {
    const article = stepRun.output?.article
    if (article && (article.content !== undefined || article.title !== undefined)) return article
  }
  return null
}

/** Última capa gerada pelo fluxo (etapa de imagem) e fontes consultadas, vistas no detalhe da execução. */
function coverFromRunDetail(detail: WorkflowRunDetail): string | null {
  // A capa regerada (campo do detalhe) vence a das etapas.
  if (detail.cover_image_url) return detail.cover_image_url
  for (const stepRun of [...(detail.steps ?? [])].reverse()) {
    if (stepRun.output?.cover_image_url) return stepRun.output.cover_image_url
  }
  return null
}
function sourcesFromRunDetail(detail: WorkflowRunDetail): string[] {
  for (const stepRun of [...(detail.steps ?? [])].reverse()) {
    const sources = stepRun.output?.sources ?? stepRun.output?.article?.sources
    if (sources?.length) return sources
  }
  return []
}

const coverUrl = ref<string | null>(null)
const coverFailed = ref(false)
const runSources = ref<string[]>([])
const runCompetitors = ref<CompetitorMention[]>([])
const competitorsText = computed(() => formatCompetitors(runCompetitors.value))
const runCategory = ref<{ name: string; slug: string } | null>(null)
const runAuthor = ref('')
// Persona escolhida no início da execução: assina o artigo quando publicado.
const runPersona = ref<RunPersona | null>(null)
const runCategoryId = ref<number | null>(null)
const allPersonas = ref<Persona[]>([])
// Escolha do revisor ("Assinado por"); só vai na decisão se for diferente da persona da execução.
const selectedPersonaId = ref<number | null>(null)

const personaOptions = computed(() => {
  const opts = compatiblePersonas(allPersonas.value, runCategoryId.value).map((p) => ({ value: p.id, label: p.name }))
  const current = runPersona.value
  if (current && !opts.some((o) => o.value === current.id)) {
    const full = allPersonas.value.find((p) => p.id === current.id)
    opts.push({ value: current.id, label: `${current.name} (${!full || !full.is_active ? 'inativa' : 'incompatível'})` })
  }
  return opts
})
const personaChanged = computed(() => selectedPersonaId.value !== (runPersona.value?.id ?? null))
/** A persona da execução saiu da lista (inativa ou incompatível): publicar com ela seria recusado. */
const personaBlocked = computed(() => {
  const id = selectedPersonaId.value
  return id != null && !compatiblePersonas(allPersonas.value, runCategoryId.value).some((p) => p.id === id)
})
const selectedPersona = computed<RunPersona | null>(() => {
  const id = selectedPersonaId.value
  if (id == null) return null
  if (runPersona.value?.id === id) return runPersona.value
  const p = allPersonas.value.find((x) => x.id === id)
  return p ? { id: p.id, name: p.name, slug: p.slug, role: p.role, avatar_url: p.avatar_url, avatar_focus: p.avatar_focus } : null
})
watch(coverUrl, () => (coverFailed.value = false))

// ---------- Regerar a capa ----------

const COVER_POLL_MS = 3000
/** ~4 minutos de espera no total (80 consultas a cada 3 s). */
const COVER_POLL_MAX = 80
const coverPrompt = ref('')
const coverJob = ref<CoverJob | null>(null)
const coverError = ref('')
const coverStarting = ref(false)
const generatingCover = computed(() => coverStarting.value || coverJob.value?.status === 'pending' || coverJob.value?.status === 'running')
let pollTimer: ReturnType<typeof setTimeout> | undefined
let pollToken = 0

function stopCoverPolling() {
  pollToken++
  clearTimeout(pollTimer)
  pollTimer = undefined
}

/** Aplica o detalhe da execução à capa; `announce` mostra o resultado do trabalho (toast / erro). */
function applyCoverDetail(detail: WorkflowRunDetail, announce: boolean) {
  const job = detail.cover_job ?? null
  coverJob.value = job
  if (job?.status === 'done') {
    coverUrl.value = coverFromRunDetail(detail)
    if (announce) toast.success('Nova capa gerada.')
  } else if (job?.status === 'failed' && announce) {
    coverError.value = job.error || 'Não foi possível gerar a nova capa.'
  }
}

function pollCover(runId: number) {
  stopCoverPolling()
  const token = pollToken
  let polls = 0
  const tick = async () => {
    if (token !== pollToken || reviewingId.value !== runId) return
    polls++
    try {
      const detail = await api.get<WorkflowRunDetail>(`/workflow-runs/${runId}`)
      if (token !== pollToken || reviewingId.value !== runId) return
      applyCoverDetail(detail, true)
      if (detail.cover_job?.status !== 'pending' && detail.cover_job?.status !== 'running') return
    } catch {
      // Falha de rede passageira: tenta de novo no próximo ciclo.
    }
    if (polls >= COVER_POLL_MAX) {
      coverJob.value = null
      coverError.value = 'A nova capa está demorando mais que o esperado. Atualize a página para conferir.'
      return
    }
    pollTimer = setTimeout(tick, COVER_POLL_MS)
  }
  pollTimer = setTimeout(tick, COVER_POLL_MS)
}

async function regenerateCover() {
  const run = reviewingRun.value
  if (!run || generatingCover.value) return
  coverError.value = ''
  coverStarting.value = true
  const body: CoverRegenerateInput = {}
  const text = coverPrompt.value.trim()
  if (text) body.prompt = text
  try {
    const detail = await api.post<WorkflowRunDetail>(`/workflow-runs/${run.run_id}/cover`, body)
    if (reviewingId.value !== run.run_id) return
    applyCoverDetail(detail, true)
    if (detail.cover_job?.status === 'pending' || detail.cover_job?.status === 'running') pollCover(run.run_id)
  } catch (e) {
    coverError.value = e instanceof AdminApiError ? e.message : 'Não foi possível gerar a nova capa.'
    toast.error(coverError.value)
  } finally {
    coverStarting.value = false
  }
}
onBeforeUnmount(stopCoverPolling)

async function openReview(run: ReviewWaitingRun) {
  stopCoverPolling()
  reviewingId.value = run.run_id
  coverUrl.value = null
  coverJob.value = null
  coverError.value = ''
  coverPrompt.value = ''
  coverStarting.value = false
  runSources.value = []
  runCompetitors.value = []
  runCategory.value = null
  runAuthor.value = ''
  runPersona.value = null
  runCategoryId.value = null
  selectedPersonaId.value = null
  clear()
  comment.value = ''
  commentError.value = ''
  fillForm(run)
  nextTick(() => reviewPanel.value?.scrollIntoView?.({ block: 'start', behavior: 'smooth' }))
  const needsArticle = run.article.content === undefined
  if (needsArticle) loadingArticle.value = true
  try {
    const detail = await api.get<WorkflowRunDetail>(`/workflow-runs/${run.run_id}`)
    if (reviewingId.value === run.run_id) {
      if (needsArticle) {
        const full = articleFromRunDetail(detail)
        if (full) fillForm(run, full)
      }
      coverUrl.value = coverFromRunDetail(detail)
      // Trabalho de capa já em andamento (aberto em outra sessão): retoma a consulta.
      applyCoverDetail(detail, false)
      if (detail.cover_job?.status === 'pending' || detail.cover_job?.status === 'running') pollCover(run.run_id)
      runSources.value = sourcesFromRunDetail(detail)
      runCompetitors.value = detail.competitor_mentions ?? []
      runAuthor.value = detail.created_by?.name ?? ''
      runPersona.value = detail.persona ?? null
      selectedPersonaId.value = runPersona.value?.id ?? null
    }
  } catch {
    // Sem o detalhe da execução, o painel continua com título e resumo da fila.
  } finally {
    if (needsArticle && reviewingId.value === run.run_id) loadingArticle.value = false
  }
  try {
    const list = await api.get<Persona[]>('/personas')
    if (reviewingId.value === run.run_id) allPersonas.value = list
  } catch {
    // Sem a lista, só a persona da execução fica selecionável.
  }
  // Categoria do fluxo (a que o artigo recebe ao ser salvo). Só enfeita o painel e a prévia.
  try {
    const wf = await api.get<Workflow>(`/workflows/${run.workflow.id}`)
    if (reviewingId.value === run.run_id && wf.category) {
      runCategory.value = { name: wf.category.name, slug: wf.category.slug }
      runCategoryId.value = wf.category.id
    }
    if (reviewingId.value === run.run_id && !runAuthor.value) runAuthor.value = wf.created_by?.name ?? ''
  } catch {
    // Sem categoria: a prévia mostra o artigo sem ela.
  }
}

const adminUser = useState<{ name: string | null } | null>('adminUser', () => null)

/** Abre o artigo como ficará no blog em outra aba. A mesma chave por execução atualiza a aba aberta. */
function openPreviewTab() {
  const run = reviewingRun.value
  if (!run) return
  const payload = buildPreviewPayload({
    ...articlePayload(),
    cover_image_url: coverUrl.value,
    category: runCategory.value,
    sources: runSources.value,
    // Quem publica é run.created_by -> criador do fluxo -> primeiro staff; sem isso, o admin logado.
    author_name: selectedPersona.value?.name || runAuthor.value || adminUser.value?.name,
    author_role: selectedPersona.value?.role,
    author_avatar_url: selectedPersona.value?.avatar_url,
    author_avatar_focus: selectedPersona.value?.avatar_focus,
  })
  openBlogPreview(`run-${run.run_id}`, payload)
}

const reviewEditor = ref<{ select: (start: number, end: number) => void }>()
const previewing = ref(false)
function selectPhrase(phrase: string) {
  const at = findPhrase(form.content, phrase)
  if (!at) return void toast.info('Esse trecho não está mais no texto.')
  reviewEditor.value?.select(at.start, at.end)
}

function closeReview() {
  stopCoverPolling()
  coverStarting.value = false
  previewing.value = false
  reviewingId.value = null
  loadingArticle.value = false
  askReject.value = false
  clear()
  comment.value = ''
  commentError.value = ''
}

// `?run=ID` (vindo do botão "Revisar agora" na execução) abre o painel direto.
let autoOpened = ''
watch([waiting, () => String(route.query.run ?? '')], ([list, queryRun]) => {
  if (!queryRun || queryRun === autoOpened) return
  const id = Number(queryRun)
  if (!Number.isFinite(id) || id <= 0) return
  const run = list.find((r) => r.run_id === id)
  if (!run) return
  autoOpened = queryRun
  openReview(run)
}, { immediate: true })

function articlePayload(): ApprovalArticleInput {
  return {
    title: form.title,
    excerpt: form.excerpt,
    meta_description: form.meta_description,
    content: form.content,
    tags: [...form.tags],
  }
}

function decide(action: ApprovalAction) {
  if (action === 'reject') {
    askReject.value = true
    return
  }
  sendDecision(action)
}

async function sendDecision(action: ApprovalAction) {
  const run = reviewingRun.value
  if (!run || acting.value) return
  if (action === 'approve' && personaBlocked.value) return
  clear()
  commentError.value = ''
  const text = comment.value.trim()
  if (action === 'changes' && !text) {
    commentError.value = 'Escreva um comentário para pedir ajustes.'
    return
  }
  acting.value = action
  const body: ApprovalInput = { action, article: articlePayload() }
  if (text) body.comment = text
  if (action !== 'reject' && personaChanged.value) body.persona_id = selectedPersonaId.value
  try {
    await api.post(`/workflows/runs/${run.run_id}/approval`, body)
    toast.success(
      action === 'approve' ? 'Artigo aprovado e fluxo retomado.'
        : action === 'changes' ? 'Ajustes pedidos ao fluxo.'
          : 'Execução rejeitada; artigo salvo como rascunho.',
    )
    askReject.value = false
    stopCoverPolling()
    reviewingId.value = null
    comment.value = ''
    await reloadQueue()
  } catch (e) {
    if (e instanceof AdminApiError && (e.code === 'comment_required' || e.fields.comment)) {
      commentError.value = e.fields.comment ?? e.message
      toast.error(commentError.value)
    } else {
      const painted = applyError(e)
      if (!painted && e instanceof AdminApiError && e.code === 'run_not_waiting') {
        askReject.value = false
        await reloadQueue()
      }
    }
  } finally {
    acting.value = null
  }
}

// ---------- Ações sobre artigos em revisão ----------

const articleAction = ref<{ kind: 'publish' | 'archive'; article: ReviewArticle } | null>(null)
const articleDialogOpen = computed({
  get: () => !!articleAction.value,
  set: (open: boolean) => { if (!open) articleAction.value = null },
})
const articleBusy = ref(false)

async function runArticleAction() {
  const action = articleAction.value
  if (!action || articleBusy.value) return
  articleBusy.value = true
  try {
    await api.patch(`/articles/${action.article.slug}`, { status: action.kind === 'publish' ? 'published' : 'archived' })
    toast.success(action.kind === 'publish' ? 'Artigo publicado.' : 'Artigo arquivado.')
    articleAction.value = null
    await reloadQueue()
  } catch (e) {
    toast.error(e instanceof AdminApiError ? e.message : 'Não foi possível concluir a ação.')
  } finally {
    articleBusy.value = false
  }
}

// ---------- Atualizações pendentes (refresh de artigos publicados) ----------

const refreshAction = ref<{ kind: 'apply' | 'discard'; item: ReviewPendingRefresh } | null>(null)
const refreshDialogOpen = computed({
  get: () => !!refreshAction.value,
  set: (open: boolean) => { if (!open) refreshAction.value = null },
})
const refreshBusy = ref(false)

async function runRefreshAction() {
  const action = refreshAction.value
  if (!action || refreshBusy.value) return
  refreshBusy.value = true
  const path = action.kind === 'apply' ? 'apply-refresh' : 'discard-refresh'
  try {
    await api.post(`/workflow-runs/${action.item.run_id}/${path}`)
    toast.success(action.kind === 'apply' ? 'Atualização aplicada ao artigo.' : 'Atualização descartada.')
    refreshAction.value = null
    await reloadQueue()
  } catch (e) {
    toast.error(e instanceof AdminApiError ? e.message : 'Não foi possível concluir a ação.')
    if (e instanceof AdminApiError && e.code === 'run_not_pending_refresh') {
      refreshAction.value = null
      await reloadQueue()
    }
  } finally {
    refreshBusy.value = false
  }
}

function originText(article: ReviewArticle): string {
  if (article.origin === 'agent') return 'Agente'
  if (article.origin === 'workflow') return 'Fluxo'
  if (article.origin === 'human') return 'Humano'
  // Artigos de IA: ligados a uma execução de fluxo são "Fluxo"; senão, do agente.
  if (article.origin === 'ai' && article.workflow_run_id == null && article.agent) return 'Agente'
  if (article.workflow_run_id != null) return 'Fluxo'
  return originLabel(article.origin)
}

function hasReview(review: { score?: number | null; issues?: string[] } | null | undefined): boolean {
  return !!review && ((review.score !== null && review.score !== undefined) || !!review.issues?.length)
}
</script>

<template>
  <div class="queue-page">
    <AdminPageHeader title="Para revisar" subtitle="Artigos aguardando aprovação e artigos em revisão humana.">
      <template #actions>
        <button type="button" class="btn btn-ghost btn-sm" :disabled="status === 'pending'" @click="reloadQueue()">
          <AppIcon name="refresh-cw" :size="14" /> Atualizar
        </button>
      </template>
    </AdminPageHeader>

    <div v-if="error && !data" class="notice" role="alert">
      <p>Não foi possível carregar a fila de revisão. {{ error.message }}</p>
      <button type="button" class="btn btn-ghost btn-sm" @click="reloadQueue()">Tentar de novo</button>
    </div>
    <p v-else-if="!data" class="muted" role="status">Carregando…</p>

    <template v-else>
      <div v-if="isEmpty" class="empty-queue">
        <AdminEmptyState
          title="Fila vazia"
          description="Nada para revisar. A automação está cuidando de tudo."
          icon="circle-check"
        />
      </div>

      <section class="queue-section" aria-labelledby="title-waiting">
        <div class="section-head">
          <h2 id="title-waiting">Aguardando aprovação</h2>
          <span v-if="waiting.length" class="count">{{ waiting.length }}</span>
        </div>

        <div v-if="waiting.length" class="cards">
          <article v-for="run in waiting" :key="run.run_id" class="review-card" :data-run="run.run_id">
            <header class="card-head">
              <div class="card-titles">
                <h3>{{ run.article.title || 'Artigo sem título' }}</h3>
                <p class="meta">{{ run.workflow.name }} · {{ run.step.name }}</p>
              </div>
              <span class="pill">{{ run.article.word_count }} palavras</span>
            </header>
            <p v-if="run.article.excerpt" class="excerpt">{{ run.article.excerpt }}</p>
            <p class="timing">
              <span class="timing-item">{{ formatWaitingSince(run.waiting_since) || 'aguardando' }}</span>
              <span class="timing-item">· {{ formatDeadline(run.waiting_until) }}</span>
            </p>
            <div v-if="run.last_review && hasReview(run.last_review)" class="last-review">
              <p class="review-score"><strong>Nota da IA:</strong> {{ run.last_review.score ?? '–' }}</p>
              <template v-if="run.last_review.issues?.length">
                <p class="issues-title">Problemas apontados</p>
                <ul class="issues">
                  <li v-for="(issue, i) in run.last_review.issues" :key="i">{{ issue }}</li>
                </ul>
              </template>
            </div>
            <div class="card-actions">
              <button type="button" class="btn btn-sm" @click="openReview(run)"><AppIcon name="user-check" :size="14" /> Revisar</button>
            </div>
          </article>
        </div>
        <p v-else-if="!isEmpty" class="muted section-empty">Nenhuma execução aguardando aprovação.</p>

        <div v-if="reviewingRun" ref="reviewPanel" class="review-panel" :data-run="reviewingRun.run_id">
          <AdminCard :title="`Revisar: ${reviewingRun.article.title || 'artigo'}`">
            <template #actions>
              <button type="button" class="btn btn-ghost btn-sm" @click="closeReview">Fechar</button>
            </template>
            <p v-if="runCompetitors.length" class="competitors-alert" role="alert" data-testid="competitors-alert">
              <AppIcon name="triangle-alert" :size="16" />
              <span>Cita concorrentes: {{ competitorsText }}. Remova antes de publicar.</span>
            </p>
            <p class="panel-meta">{{ reviewingRun.workflow.name }} · {{ reviewingRun.step.name }}</p>
            <div class="cover-box" data-testid="review-cover">
              <img
                v-if="coverUrl && !coverFailed"
                :src="coverUrl"
                alt="Capa gerada para o artigo"
                loading="lazy"
                decoding="async"
                @error="coverFailed = true"
              >
              <p v-else class="cover-none">Sem capa gerada</p>
            </div>
            <div class="cover-regen">
              <AdminField label="Instruções para a nova capa (opcional)" hint="Gera uma nova imagem com a OpenAI (usa créditos).">
                <AdminTextarea v-model="coverPrompt" :rows="2" :maxlength="1000" :disabled="generatingCover" />
              </AdminField>
              <div class="cover-actions">
                <button type="button" class="btn btn-ghost btn-sm" :disabled="generatingCover" :aria-busy="generatingCover" @click="regenerateCover">
                  <AppIcon name="refresh-cw" :size="14" /> Regerar capa
                </button>
                <p v-if="generatingCover" class="cover-status" role="status">Gerando nova capa… pode levar até 1 minuto</p>
              </div>
              <p v-if="coverError" class="cover-error" role="alert">{{ coverError }}</p>
            </div>
            <p v-if="runCategory" class="cover-meta">
              <span>Categoria: {{ runCategory.name }}</span>
            </p>
            <div class="signed" data-testid="run-persona">
              <AuthorAvatar v-if="selectedPersona" :name="selectedPersona.name" :src="selectedPersona.avatar_url" :focus="selectedPersona.avatar_focus" :size="28" />
              <AdminField label="Assinado por" :error="personaBlocked ? 'Esta persona não pode assinar o artigo (inativa ou fora da categoria). Escolha outra para aprovar.' : undefined">
                <AdminSelect v-model="selectedPersonaId" :options="personaOptions" placeholder="Usuário (padrão)" />
              </AdminField>
            </div>
            <p v-if="loadingArticle" class="muted" role="status">Carregando artigo…</p>
            <div class="review-grid" :class="{ previewing }">
            <form class="panel-form" novalidate @submit.prevent>
              <AdminField label="Título" required :error="errors.title">
                <AdminInput v-model="form.title" :maxlength="200" @update:model-value="clear('title')" />
              </AdminField>
              <AdminField label="Resumo" :error="errors.excerpt" hint="Até 300 caracteres.">
                <AdminTextarea v-model="form.excerpt" :rows="3" :maxlength="300" @update:model-value="clear('excerpt')" />
              </AdminField>
              <AdminField label="Meta description" :error="errors.meta_description" hint="Até 160 caracteres.">
                <AdminTextarea v-model="form.meta_description" :rows="2" :maxlength="160" @update:model-value="clear('meta_description')" />
              </AdminField>
              <AdminField label="Conteúdo" required :error="errors.content">
                <AdminMarkdownEditor ref="reviewEditor" v-model="form.content" blog-preview @open-blog-preview="openPreviewTab" @update:model-value="clear('content')" @tab-change="previewing = $event === 'preview'" />
              </AdminField>
              <AdminField label="Tags" :error="errors.tags" hint="Até 10. Enter ou vírgula adiciona.">
                <AdminTagsInput v-model="form.tags" :max="10" placeholder="Digite uma tag" />
              </AdminField>
              <AdminField label="Comentário" :error="commentError" hint="Obrigatório para pedir ajustes; opcional para aprovar ou rejeitar.">
                <AdminTextarea v-model="comment" :rows="3" @update:model-value="commentError = ''" />
              </AdminField>
              <div class="panel-actions">
                <button type="button" class="btn btn-sm" :disabled="!!acting || personaBlocked" :aria-busy="acting === 'approve'" @click="decide('approve')">
                  {{ acting === 'approve' ? 'Aprovando…' : 'Aprovar' }}
                </button>
                <button type="button" class="btn btn-ghost btn-sm" :disabled="!!acting" :aria-busy="acting === 'changes'" @click="decide('changes')">
                  {{ acting === 'changes' ? 'Enviando…' : 'Pedir ajustes' }}
                </button>
                <button type="button" class="btn btn-danger btn-sm" :disabled="!!acting" @click="decide('reject')">
                  Rejeitar
                </button>
              </div>
            </form>
            <div class="analysis-wrap">
              <AdminArticlePanel
                tab="analysis"
                :preview="false"
                :title="form.title"
                :excerpt="form.excerpt"
                :meta-description="form.meta_description"
                :content="form.content"
                :tags="form.tags"
                @select-phrase="selectPhrase"
              />
            </div>
            </div>
          </AdminCard>
        </div>
      </section>

      <section class="queue-section" aria-labelledby="title-refreshes">
        <div class="section-head">
          <h2 id="title-refreshes">Atualizações pendentes</h2>
          <span v-if="pendingRefreshes.length" class="count">{{ pendingRefreshes.length }}</span>
        </div>

        <div v-if="pendingRefreshes.length" class="cards">
          <article v-for="item in pendingRefreshes" :key="item.run_id" class="review-card" :data-refresh="item.run_id">
            <header class="card-head">
              <div class="card-titles">
                <h3><NuxtLink :to="`/artigos/${item.target_article.slug}`" class="link" target="_blank" rel="noopener" data-testid="refresh-target">{{ item.target_article.title }}</NuxtLink></h3>
                <p class="meta">{{ item.workflow.name }}<template v-if="item.finished_at"> · {{ formatDateTime(item.finished_at) }}</template></p>
              </div>
              <span class="pill">{{ item.article.word_count }} palavras</span>
            </header>
            <p v-if="item.reason" class="reason" data-testid="refresh-reason">{{ refreshReasonLabel(item.reason, item.metrics) }}</p>
            <p v-if="item.article.excerpt" class="excerpt">{{ item.article.excerpt }}</p>
            <div v-if="hasReview(item.last_review)" class="last-review">
              <p class="review-score"><strong>Nota da IA:</strong> {{ item.last_review.score ?? '–' }}</p>
              <template v-if="item.last_review.issues?.length">
                <p class="issues-title">Problemas apontados</p>
                <ul class="issues">
                  <li v-for="(issue, i) in item.last_review.issues" :key="i">{{ issue }}</li>
                </ul>
              </template>
            </div>
            <div class="card-actions">
              <button type="button" class="btn btn-sm" @click="refreshAction = { kind: 'apply', item }">
                <AppIcon name="check" :size="14" /> Aplicar atualização
              </button>
              <button type="button" class="btn btn-ghost btn-sm danger" @click="refreshAction = { kind: 'discard', item }">
                <AppIcon name="trash" :size="14" /> Descartar
              </button>
              <NuxtLink :to="`/admin/fluxos/execucoes/${item.run_id}`" class="btn btn-ghost btn-sm">
                <AppIcon name="eye" :size="14" /> Ver execução
              </NuxtLink>
            </div>
          </article>
        </div>
        <p v-else-if="!isEmpty" class="muted section-empty">Nenhuma atualização pendente.</p>
      </section>

      <section class="queue-section" aria-labelledby="title-articles">
        <div class="section-head">
          <h2 id="title-articles">Artigos em revisão</h2>
          <span v-if="articles.length" class="count">{{ articles.length }}</span>
        </div>

        <div v-if="articles.length" class="cards">
          <article v-for="article in articles" :key="article.id" class="review-card" :data-article="article.slug">
            <header class="card-head">
              <div class="card-titles">
                <h3>{{ article.title }}</h3>
                <p class="meta">
                  Origem: {{ originText(article) }}<template v-if="article.agent"> · {{ article.agent.name }}</template>
                </p>
              </div>
              <span class="pill origin">{{ originText(article) }}</span>
            </header>
            <p v-if="article.excerpt" class="excerpt">{{ article.excerpt }}</p>
            <p v-if="article.updated_at" class="timing">Atualizado em {{ formatDateTime(article.updated_at) }}</p>
            <div v-if="article.last_review && hasReview(article.last_review)" class="last-review">
              <p class="review-score"><strong>Nota da IA:</strong> {{ article.last_review.score ?? '–' }}</p>
              <template v-if="article.last_review.issues?.length">
                <p class="issues-title">Problemas apontados</p>
                <ul class="issues">
                  <li v-for="(issue, i) in article.last_review.issues" :key="i">{{ issue }}</li>
                </ul>
              </template>
            </div>
            <div class="card-actions">
              <button type="button" class="btn btn-sm" @click="articleAction = { kind: 'publish', article }">
                <AppIcon name="send" :size="14" /> Publicar
              </button>
              <NuxtLink :to="`/admin/artigos/${article.slug}`" class="btn btn-ghost btn-sm">
                <AppIcon name="pencil" :size="14" /> Editar
              </NuxtLink>
              <button type="button" class="btn btn-ghost btn-sm danger" @click="articleAction = { kind: 'archive', article }">
                <AppIcon name="trash" :size="14" /> Arquivar
              </button>
            </div>
          </article>
        </div>
        <p v-else-if="!isEmpty" class="muted section-empty">Nenhum artigo em revisão.</p>
      </section>
    </template>

    <AdminConfirmDialog
      v-model:open="askReject"
      title="Rejeitar este artigo?"
      confirm-label="Rejeitar"
      destructive
      :loading="acting === 'reject'"
      @confirm="sendDecision('reject')"
    >
      O fluxo será encerrado e o texto atual será salvo como rascunho. Você poderá continuar editando depois.
    </AdminConfirmDialog>

    <AdminConfirmDialog
      v-model:open="refreshDialogOpen"
      :title="refreshAction?.kind === 'apply' ? 'Aplicar esta atualização?' : 'Descartar esta atualização?'"
      :confirm-label="refreshAction?.kind === 'apply' ? 'Aplicar atualização' : 'Descartar'"
      :destructive="refreshAction?.kind === 'discard'"
      :loading="refreshBusy"
      @confirm="runRefreshAction"
    >
      <template v-if="refreshAction?.kind === 'apply'">
        O texto novo substitui o conteúdo publicado de “{{ refreshAction.item.target_article.title }}”. O texto anterior fica guardado na execução.
      </template>
      <template v-else-if="refreshAction">
        O texto novo de “{{ refreshAction.item.target_article.title }}” será descartado e o artigo publicado continua como está.
      </template>
    </AdminConfirmDialog>

    <AdminConfirmDialog
      v-model:open="articleDialogOpen"
      :title="articleAction?.kind === 'publish' ? 'Publicar este artigo?' : 'Arquivar este artigo?'"
      :confirm-label="articleAction?.kind === 'publish' ? 'Publicar' : 'Arquivar'"
      :destructive="articleAction?.kind === 'archive'"
      :loading="articleBusy"
      @confirm="runArticleAction"
    >
      <template v-if="articleAction?.kind === 'publish'">
        “{{ articleAction.article.title }}” ficará visível no blog agora (ou na data de publicação, se houver).
      </template>
      <template v-else-if="articleAction">
        “{{ articleAction.article.title }}” sai do ar e vai para o arquivo. Você pode publicar de novo depois.
      </template>
    </AdminConfirmDialog>
  </div>
</template>

<style scoped>
.queue-page { display: grid; gap: 24px; min-width: 0; }
.queue-section { display: grid; gap: 14px; min-width: 0; }
.section-head { display: flex; align-items: center; gap: 8px; }
.section-head h2 { font-size: 16px; font-weight: 650; letter-spacing: -0.01em; }
.count { display: inline-flex; align-items: center; justify-content: center; min-width: 22px; height: 22px; padding: 0 7px; border-radius: 999px; background: var(--mint); color: var(--forest); font-size: 12px; font-weight: 700; font-variant-numeric: tabular-nums; }
.cards { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(100%, 340px), 1fr)); gap: 14px; min-width: 0; }
.review-card { display: grid; gap: 10px; align-content: start; min-width: 0; padding: 16px; border: 1px solid var(--line); border-radius: var(--radius); background: var(--white); }
.card-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 10px; min-width: 0; }
.card-titles { min-width: 0; }
.card-titles h3 { font-size: 15.5px; font-weight: 650; line-height: 1.3; overflow-wrap: anywhere; }
.meta { margin: 2px 0 0; font-size: 12.5px; color: var(--muted); overflow-wrap: anywhere; }
.pill { flex: 0 0 auto; padding: 2px 9px; border-radius: 999px; background: #eceeea; color: #4a524c; font-size: 11.5px; font-weight: 650; white-space: nowrap; }
.pill.origin { background: var(--a-info-bg); color: var(--a-info); }
.reason { margin: 0; font-size: 13px; font-weight: 650; color: var(--forest); }
.excerpt { margin: 0; font-size: 13.5px; color: var(--ink); overflow-wrap: anywhere; }
.timing { display: flex; flex-wrap: wrap; gap: 4px; margin: 0; font-size: 12.5px; color: var(--muted); }
.timing-item { overflow-wrap: anywhere; }
.last-review { display: grid; gap: 4px; padding: 10px 12px; border-radius: 8px; background: #f6f7f5; min-width: 0; }
.review-score { margin: 0; font-size: 13px; }
.issues-title { margin: 4px 0 0; font-size: 12.5px; font-weight: 700; }
.issues { margin: 0; padding-left: 18px; font-size: 13px; overflow-wrap: anywhere; }
.card-actions { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 4px; }
.btn.danger { color: var(--a-danger); }
.empty-queue { padding: 18px; border: 1px solid var(--line); border-radius: var(--radius); background: var(--white); }
.review-panel { min-width: 0; scroll-margin-top: 14px; }
.panel-meta { margin: 0 0 14px; font-size: 13px; color: var(--muted); overflow-wrap: anywhere; }
.cover-box { display: grid; place-items: center; max-width: 640px; margin: 0 0 8px; overflow: hidden; border-radius: var(--a-radius); background: #e9ece8; aspect-ratio: 16 / 9; max-height: 360px; }
.cover-box img { width: 100%; height: 100%; object-fit: cover; }
.cover-none { margin: 0; font-size: 13px; color: var(--muted); }
.cover-regen { display: grid; gap: 8px; max-width: 640px; margin: 0 0 14px; min-width: 0; }
.cover-actions { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; }
.cover-status { margin: 0; font-size: 13px; color: var(--muted); }
.cover-error { margin: 0; font-size: 13px; color: var(--a-danger); overflow-wrap: anywhere; }
.cover-meta { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 16px; margin: 0 0 14px; font-size: 13px; color: var(--muted); overflow-wrap: anywhere; }
.signed { display: flex; align-items: flex-start; gap: 10px; margin: 0 0 14px; min-width: 0; }
.signed > :last-child { flex: 1; min-width: 0; max-width: 360px; }
.signed > :first-child:not(:last-child) { margin-top: 24px; flex: none; }
.review-grid { display: grid; gap: 16px; min-width: 0; }
.analysis-wrap { min-width: 0; }
@media (min-width: 1200px) {
  .review-grid { grid-template-columns: minmax(0, 1fr) minmax(340px, 400px); align-items: start; }
  .analysis-wrap { position: sticky; top: 16px; max-height: calc(100vh - 32px); overflow-y: auto; }
  /* Na pré-visualização o texto ganha a largura e a análise vira uma coluna estreita. */
  .review-grid.previewing { grid-template-columns: minmax(0, 1fr) 260px; }
}
.panel-form { display: grid; gap: 16px; min-width: 0; }
.panel-form > * { min-width: 0; }
.panel-actions { display: flex; flex-wrap: wrap; gap: 10px; padding-top: 4px; }
.muted { margin: 0; color: var(--muted); font-size: 14px; }
.section-empty { padding: 14px 16px; border: 1px dashed #c9d0ca; border-radius: var(--radius); }
.competitors-alert { display: flex; align-items: flex-start; gap: 8px; margin: 0 0 12px; padding: 10px 14px; border-radius: var(--radius); background: var(--a-warn-bg); color: var(--a-warn); font-weight: 600; font-size: 14px; }
.notice { display: flex; flex-direction: column; align-items: flex-start; gap: 10px; padding: 14px 18px; border-radius: var(--radius); background: var(--white); border: 1px solid var(--line); }
.notice p { margin: 0; }
@media (max-width: 560px) {
  .review-card { padding: 14px; }
  .panel-actions .btn { flex: 1 1 auto; }
}
</style>
