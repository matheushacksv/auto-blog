<script setup lang="ts">
import type { RefreshCandidate, SearchConsoleOverview, SearchConsoleTotals } from '~~/shared/types/search-console'
import type { WorkflowListItem, WorkflowRunListItem, WorkflowTemplate } from '~~/shared/types/workflows'
import { formatDateTime } from '~/utils/admin'
import {
  formatCtr, formatSearchInteger, formatSearchNumber, refreshReasonLabel, searchPercentChange, signedSearchNumber,
} from '~/utils/search-console'

const props = withDefaults(defineProps<{ workflows?: WorkflowListItem[] | null }>(), { workflows: null })
const api = useAdminApi()
const toast = useToast()
const days = ref<7 | 28 | 90>(28)

const { data, status, error, refresh } = await useAsyncData<SearchConsoleOverview | null>(
  'admin-search-console-overview',
  () => api.get<SearchConsoleOverview>('/search-console/overview', { query: { days: days.value } }),
  { server: false, default: () => null },
)
watch(days, () => refresh())

const refreshWorkflow = computed(() => props.workflows?.find((workflow) => workflow.mode === 'refresh' && workflow.is_active) ?? null)
const empty = computed(() => {
  const overview = data.value
  if (!overview?.configured) return false
  const totals = overview.totals
  return !overview.top_pages.length && !overview.top_queries.length && !overview.opportunities.length
    && !overview.refresh_candidates.length && !totals?.clicks && !totals?.impressions
})

function percentHint(now: number, previous: number): string {
  const change = searchPercentChange(now, previous)
  return change === null ? 'Sem base no período anterior' : `${signedSearchNumber(change)}% em relação ao período anterior`
}

function ctrHint(totals: SearchConsoleTotals): string {
  if (totals.impressions_prev <= 0) return 'Sem base no período anterior'
  const previous = totals.clicks_prev / totals.impressions_prev
  return `${signedSearchNumber((totals.ctr - previous) * 100)} p.p. em relação ao período anterior`
}

function positionHint(totals: SearchConsoleTotals): string {
  if (totals.position == null || totals.position_prev == null || totals.position_prev <= 0) return 'Sem base no período anterior'
  return `${signedSearchNumber(totals.position - totals.position_prev)} posições em relação ao período anterior`
}

const runBusy = ref<number | null>(null)
const runErrors = reactive<Record<number, string>>({})
const createdRun = ref<WorkflowRunListItem | null>(null)
const templateBusy = ref(false)

async function updateNow(candidate: RefreshCandidate) {
  const workflow = refreshWorkflow.value
  if (!workflow) {
    await createRefreshWorkflow()
    return
  }
  delete runErrors[candidate.article_id]
  createdRun.value = null
  runBusy.value = candidate.article_id
  try {
    createdRun.value = await api.post<WorkflowRunListItem>(`/workflows/${workflow.id}/runs`, { article_id: candidate.article_id })
    toast.success(`Atualização de “${candidate.title}” criada`)
  } catch (e) {
    runErrors[candidate.article_id] = (e as AdminApiError).message
  } finally {
    runBusy.value = null
  }
}

async function createRefreshWorkflow() {
  templateBusy.value = true
  try {
    const templates = await api.get<WorkflowTemplate[]>('/workflows/templates')
    const template = templates.find((item) => item.workflow.mode === 'refresh')
      ?? templates.find((item) => item.name === 'Atualizar artigos em queda')
    if (!template) {
      toast.error('O template “Atualizar artigos em queda” ainda não está disponível.')
      return
    }
    await navigateTo(`/admin/fluxos/novo?template=${encodeURIComponent(template.key)}`)
  } catch (e) {
    toast.error((e as AdminApiError).message)
  } finally {
    templateBusy.value = false
  }
}
</script>

<template>
  <section class="google-performance" aria-labelledby="h-google-performance">
    <header class="section-head">
      <div>
        <h2 id="h-google-performance">Desempenho no Google</h2>
        <p v-if="data?.configured && data.last_sync_at" class="sync">Sincronizado em {{ formatDateTime(data.last_sync_at) }}</p>
      </div>
      <div v-if="data?.configured" class="filters" aria-label="Período do desempenho">
        <button
          v-for="period in [7, 28, 90] as const"
          :key="period"
          type="button"
          class="filter"
          :class="{ selected: days === period }"
          :aria-pressed="days === period"
          @click="days = period"
        >
          {{ period }} dias
        </button>
      </div>
    </header>

    <p v-if="status === 'pending' && !data" class="loading">Carregando desempenho…</p>
    <div v-else-if="error && !data" class="load-error" role="alert">
      <p>Não foi possível carregar o desempenho no Google. {{ error.message }}</p>
      <button type="button" class="btn btn-ghost btn-sm" @click="refresh()">Tentar de novo</button>
    </div>

    <AdminCard v-else-if="data && !data.configured" title="Conecte o Search Console">
      <div class="configure">
        <p>Veja cliques, impressões, consultas e oportunidades reais de conteúdo. Sem essa conexão, o restante do painel continua funcionando normalmente.</p>
        <NuxtLink to="/admin/chaves" class="btn btn-sm">Configurar em Chaves de API</NuxtLink>
      </div>
    </AdminCard>

    <AdminCard v-else-if="empty" title="Ainda não há dados do Google">
      <AdminEmptyState
        title="Nenhum dado neste período"
        description="Depois da primeira sincronização, os cliques, as impressões e as consultas aparecem aqui."
        icon="search"
      />
    </AdminCard>

    <template v-else-if="data">
      <p v-if="createdRun" class="run-created" role="status">
        Execução #{{ createdRun.id }} criada para atualizar o artigo.
        <NuxtLink :to="`/admin/fluxos/execucoes/${createdRun.id}`">Ver execução</NuxtLink>
      </p>

      <div class="totals" aria-label="Totais do período">
        <AdminStat label="Cliques" :value="formatSearchInteger(data.totals?.clicks ?? 0)" :hint="percentHint(data.totals?.clicks ?? 0, data.totals?.clicks_prev ?? 0)" />
        <AdminStat label="Impressões" :value="formatSearchInteger(data.totals?.impressions ?? 0)" :hint="percentHint(data.totals?.impressions ?? 0, data.totals?.impressions_prev ?? 0)" />
        <AdminStat label="CTR" :value="formatCtr(data.totals?.ctr ?? 0)" :hint="data.totals ? ctrHint(data.totals) : 'Sem base no período anterior'" />
        <AdminStat label="Posição média" :value="formatSearchNumber(data.totals?.position ?? 0)" :hint="data.totals ? positionHint(data.totals) : 'Sem base no período anterior'" />
      </div>

      <div class="lists">
        <AdminCard title="Top páginas">
          <ul v-if="data.top_pages.length" class="metric-list" data-testid="top-pages">
            <li v-for="page in data.top_pages" :key="page.path">
              <NuxtLink :to="page.path" class="item-title">{{ page.title || page.path }}</NuxtLink>
              <span class="path">{{ page.path }}</span>
              <span class="metrics">{{ formatSearchInteger(page.clicks) }} cliques · {{ formatSearchInteger(page.impressions) }} impressões · posição {{ formatSearchNumber(page.position) }}</span>
            </li>
          </ul>
          <AdminEmptyState v-else title="Nenhuma página neste período" icon="file-text" />
        </AdminCard>

        <AdminCard title="Top consultas">
          <ul v-if="data.top_queries.length" class="metric-list" data-testid="top-queries">
            <li v-for="item in data.top_queries" :key="item.query">
              <strong class="item-title">{{ item.query }}</strong>
              <span class="metrics">{{ formatSearchInteger(item.clicks) }} cliques · {{ formatSearchInteger(item.impressions) }} impressões · posição {{ formatSearchNumber(item.position) }}</span>
            </li>
          </ul>
          <AdminEmptyState v-else title="Nenhuma consulta neste período" icon="search" />
        </AdminCard>

        <AdminCard title="Oportunidades de tema">
          <ul v-if="data.opportunities.length" class="metric-list" data-testid="topic-opportunities">
            <li v-for="item in data.opportunities" :key="item.query">
              <strong class="item-title">{{ item.query }}</strong>
              <span class="metrics">{{ formatSearchInteger(item.impressions) }} impressões · {{ formatSearchInteger(item.clicks) }} cliques · posição {{ formatSearchNumber(item.position) }}</span>
              <span v-if="item.path" class="path">Página atual: {{ item.path }}</span>
            </li>
          </ul>
          <AdminEmptyState v-else title="Nenhuma oportunidade identificada" icon="search" />
        </AdminCard>

        <AdminCard title="Artigos em queda">
          <template #actions>
            <button
              v-if="workflows && !refreshWorkflow"
              type="button"
              class="btn btn-ghost btn-sm"
              :disabled="templateBusy"
              @click="createRefreshWorkflow"
            >
              {{ templateBusy ? 'Carregando…' : 'Criar fluxo de atualização' }}
            </button>
          </template>
          <p v-if="workflows && !refreshWorkflow && data.refresh_candidates.length" class="flow-hint">
            Nenhum fluxo de atualização está ativo. Crie um a partir do template “Atualizar artigos em queda”.
          </p>
          <ul v-if="data.refresh_candidates.length" class="metric-list falling" data-testid="refresh-candidates">
            <li v-for="candidate in data.refresh_candidates" :key="candidate.article_id">
              <NuxtLink :to="`/admin/artigos/${candidate.slug}`" class="item-title">{{ candidate.title }}</NuxtLink>
              <span class="reason" :data-reason="candidate.reason">{{ refreshReasonLabel(candidate.reason, candidate.metrics) }}</span>
              <span v-if="candidate.metrics" class="metrics">
                {{ formatSearchInteger(candidate.metrics.clicks_now) }} cliques agora · {{ formatSearchInteger(candidate.metrics.clicks_prev) }} no período anterior
              </span>
              <p v-if="runErrors[candidate.article_id]" class="item-error" role="alert">{{ runErrors[candidate.article_id] }}</p>
              <button
                type="button"
                class="btn btn-sm update"
                :disabled="runBusy === candidate.article_id || templateBusy"
                :aria-busy="runBusy === candidate.article_id"
                :data-testid="`refresh-${candidate.article_id}`"
                @click="updateNow(candidate)"
              >
                <AppIcon name="refresh-cw" :size="14" />
                {{ runBusy === candidate.article_id ? 'Atualizando…' : 'Atualizar agora' }}
              </button>
            </li>
          </ul>
          <AdminEmptyState v-else title="Nenhum artigo precisa de atualização" icon="circle-check" />
        </AdminCard>
      </div>
    </template>
  </section>
</template>

<style scoped>
.google-performance { display: grid; gap: 16px; margin-bottom: 30px; min-width: 0; }
.section-head { display: flex; align-items: flex-end; justify-content: space-between; gap: 16px; flex-wrap: wrap; }
.section-head h2 { font-size: 18px; font-weight: 700; letter-spacing: -0.02em; }
.sync { margin: 3px 0 0; color: var(--muted); font-size: 12px; }
.filters { display: inline-flex; gap: 3px; padding: 3px; border: 1px solid var(--line); border-radius: 9px; background: var(--white); }
.filter { padding: 6px 10px; border: 0; border-radius: 6px; background: transparent; color: var(--muted); font: inherit; font-size: 12px; font-weight: 650; cursor: pointer; }
.filter.selected { background: var(--forest); color: #fff; }
.loading { margin: 0; color: var(--muted); font-size: 14px; }
.load-error, .run-created { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; margin: 0; padding: 14px 18px; border: 1px solid var(--line); border-radius: var(--radius); background: var(--white); font-size: 14px; }
.load-error p, .run-created { margin: 0; }
.run-created { justify-content: flex-start; background: #e1f3e6; border-color: #b7dcc2; color: #17653a; }
.run-created a { font-weight: 700; text-decoration: underline; }
.configure { display: flex; align-items: center; justify-content: space-between; gap: 18px; flex-wrap: wrap; }
.configure p { max-width: 700px; margin: 0; color: var(--muted); font-size: 14px; line-height: 1.55; }
.configure .btn { flex: 0 0 auto; }
.totals { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 14px; }
.totals :deep(.stat) { min-width: 0; height: 100%; }
.totals :deep(.hint) { line-height: 1.45; overflow-wrap: anywhere; }
.lists { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 18px; align-items: start; }
.lists > :deep(.card) { min-width: 0; }
.metric-list { display: grid; gap: 10px; margin: 0; padding: 0; list-style: none; }
.metric-list li { display: grid; grid-template-columns: minmax(0, 1fr); gap: 4px; min-width: 0; padding: 12px; border: 1px solid var(--line); border-radius: 9px; background: #fafbf9; }
.item-title { color: var(--forest); font-size: 14px; font-weight: 650; overflow-wrap: anywhere; }
a.item-title:hover { text-decoration: underline; }
.path, .metrics { color: var(--muted); font-size: 12px; line-height: 1.45; overflow-wrap: anywhere; }
.reason { color: var(--a-warn); font-size: 13px; font-weight: 650; }
.flow-hint { margin: 0 0 12px; color: var(--muted); font-size: 12.5px; line-height: 1.5; }
.falling .update { justify-self: start; margin-top: 6px; }
.item-error { margin: 4px 0 0; padding: 8px; border-radius: 6px; background: var(--a-danger-bg); color: var(--a-danger); font-size: 12px; overflow-wrap: anywhere; }
@media (max-width: 1100px) { .totals { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
@media (max-width: 760px) { .lists { grid-template-columns: minmax(0, 1fr); } }
@media (max-width: 480px) { .totals { grid-template-columns: minmax(0, 1fr); } .filters { width: 100%; } .filter { flex: 1 1 0; } }
</style>
