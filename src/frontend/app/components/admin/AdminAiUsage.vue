<script setup lang="ts">
import type { AdminColumn } from '~/components/admin/AdminDataTable.vue'

interface UsageRow {
  source: 'agent' | 'workflow'
  provider: 'anthropic' | 'openai' | 'unknown'
  model: string
  image: boolean
  input_tokens: number
  output_tokens: number
  cost_usd: string | number | null
}

interface Usage {
  start: string
  end: string
  input_tokens: number
  output_tokens: number
  unpriced_tokens: number
  cost_usd: string | number | null
  rows: UsageRow[]
}

const api = useAdminApi()
const filters = reactive({ start: '', end: '', provider: '', source: '' })
const applied = ref({ ...filters })
const { data, status, refresh } = useAsyncData('admin-ai-usage', () => api.get<Usage>('/admin/ai-usage', {
  query: applied.value,
}), { server: false, watch: [applied] })
const validation = ref('')
watch(data, (result) => {
  if (!result) return
  filters.start ||= result.start
  filters.end ||= result.end
}, { immediate: true })

function apply() {
  validation.value = ''
  if (filters.start && filters.end && filters.start > filters.end) {
    validation.value = 'A data inicial precisa ser anterior ou igual à final.'
    return
  }
  if (Object.keys(filters).some(key => filters[key as keyof typeof filters] !== applied.value[key as keyof typeof filters])) {
    applied.value = { ...filters }
  } else {
    void refresh()
  }
}

const numbers = new Intl.NumberFormat('pt-BR')
const usd = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'USD', maximumFractionDigits: 6 })
function money(value: UsageRow['cost_usd']) {
  return value === null ? 'Sem estimativa' : usd.format(Number(value))
}

const providers = { anthropic: 'Anthropic', openai: 'OpenAI', unknown: 'Não identificado' }
const sources = { agent: 'Agente', workflow: 'Etapa de fluxo' }
const columns: AdminColumn[] = [
  { key: 'model', label: 'Modelo' },
  { key: 'source', label: 'Origem' },
  { key: 'input_tokens', label: 'Entrada', align: 'right' },
  { key: 'output_tokens', label: 'Saída', align: 'right' },
  { key: 'cost_usd', label: 'Custo estimado', align: 'right' },
]
</script>

<template>
  <AdminCard title="Consumo de IA" class="usage">
    <form class="filters" @submit.prevent="apply">
      <AdminField label="De">
        <AdminInput v-model="filters.start" type="date" :max="filters.end || undefined" />
      </AdminField>
      <AdminField label="Até">
        <AdminInput v-model="filters.end" type="date" :min="filters.start || undefined" />
      </AdminField>
      <AdminField label="Provedor">
        <AdminSelect v-model="filters.provider" :options="[{ value: '', label: 'Todos' }, ...Object.entries(providers).map(([value, label]) => ({ value, label }))]" />
      </AdminField>
      <AdminField label="Origem">
        <AdminSelect v-model="filters.source" :options="[{ value: '', label: 'Todas' }, ...Object.entries(sources).map(([value, label]) => ({ value, label }))]" />
      </AdminField>
      <button type="submit" class="btn btn-sm" :disabled="status === 'pending'">Aplicar filtros</button>
    </form>

    <p v-if="validation" class="notice" role="alert">{{ validation }}</p>
    <div v-if="status === 'error'" class="notice" role="alert">
      {{ 'Não foi possível carregar o consumo. Confira o período e tente novamente.' }}
    </div>
    <p v-else-if="status === 'pending' || !data" class="note" role="status">Carregando consumo…</p>
    <template v-else>
      <div class="totals" aria-live="polite">
        <AdminStat label="Tokens registrados" :value="numbers.format(data.input_tokens + data.output_tokens)" />
        <AdminStat label="Tokens de entrada" :value="numbers.format(data.input_tokens)" />
        <AdminStat label="Tokens de saída" :value="numbers.format(data.output_tokens)" />
        <AdminStat :label="data.unpriced_tokens ? 'Custo parcial estimado' : 'Custo estimado'" :value="money(data.cost_usd)" />
      </div>

      <AdminDataTable v-if="data.rows.length" class="desktop-rows" :columns="columns" :rows="data.rows" caption="Consumo por modelo e origem"
        :row-key="row => [row.source, row.provider, row.model, row.image].join(':')">
        <template #cell-model="{ row }">
          <strong class="model">{{ row.model || 'Não identificado' }}</strong>
          <small class="note">{{ providers[row.provider] }}</small>
        </template>
        <template #cell-source="{ row }">{{ row.image ? 'Capa de fluxo' : sources[row.source] }}</template>
        <template #cell-input_tokens="{ row }">{{ numbers.format(row.input_tokens) }}</template>
        <template #cell-output_tokens="{ row }">{{ numbers.format(row.output_tokens) }}</template>
        <template #cell-cost_usd="{ row }">{{ money(row.cost_usd) }}</template>
      </AdminDataTable>
      <ul v-if="data.rows.length" class="mobile-rows" aria-label="Consumo por modelo e origem">
        <li v-for="row in data.rows" :key="[row.source, row.provider, row.model, row.image].join(':')">
          <strong class="model">{{ row.model || 'Não identificado' }}</strong>
          <small class="note">{{ providers[row.provider] }} · {{ row.image ? 'Capa de fluxo' : sources[row.source] }}</small>
          <dl>
            <div><dt>Entrada</dt><dd>{{ numbers.format(row.input_tokens) }}</dd></div>
            <div><dt>Saída</dt><dd>{{ numbers.format(row.output_tokens) }}</dd></div>
            <div><dt>Custo estimado</dt><dd>{{ money(row.cost_usd) }}</dd></div>
          </dl>
        </li>
      </ul>
      <p v-if="!data.rows.length" class="note">Nenhum consumo registrado neste período.</p>
      <p v-if="data.unpriced_tokens" class="note">{{ numbers.format(data.unpriced_tokens) }} tokens sem estimativa de preço.</p>
    </template>

    <details>
      <summary>Como a estimativa é calculada</summary>
      <p class="note">
        O período usa a data de conclusão no horário de Brasília. O valor em dólar aplica as tarifas padrão de texto
        aos tokens registrados. Cache, contexto longo, imagens, chamadas de pesquisa e tentativas sem métricas
        podem gerar diferenças em relação à fatura.
        <a href="https://developers.openai.com/api/docs/pricing" target="_blank" rel="noopener">Preços OpenAI</a> ·
        <a href="https://platform.claude.com/docs/en/about-claude/pricing" target="_blank" rel="noopener">Preços Anthropic</a>
      </p>
    </details>
  </AdminCard>
</template>

<style scoped>
.usage { margin-bottom: 28px; min-width: 0; }
.filters { display: flex; flex-wrap: wrap; align-items: end; gap: 12px; }
.filters > :not(button) { min-width: 0; flex: 1 1 150px; }
.filters :deep(.a-control) { width: 100%; min-width: 0; }
.totals { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 170px), 1fr)); gap: 10px; margin: 16px 0; }
.totals :deep(.value) { font-size: clamp(19px, 2.1vw, 28px); overflow-wrap: anywhere; }
.model { display: block; overflow-wrap: anywhere; }
.note, details { margin: 12px 0 0; color: var(--muted); font-size: 13px; }
.model + .note { margin: 0; }
summary { cursor: pointer; width: fit-content; }
.note a { color: var(--forest); text-decoration: underline; }
.notice { margin: 12px 0 0; color: var(--a-danger); font-size: 14px; }
.mobile-rows { display: none; }
@media (max-width: 650px) {
  .desktop-rows { display: none; }
  .totals { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .totals :deep(.stat) { padding: 12px; }
  .mobile-rows { display: grid; gap: 8px; list-style: none; margin: 0; padding: 0; }
  .mobile-rows li { padding: 12px; border: 1px solid var(--line); border-radius: var(--radius); }
  .mobile-rows dl { display: flex; flex-wrap: wrap; gap: 8px 16px; margin: 8px 0 0; font-size: 13px; }
  .mobile-rows :is(dt, dd) { margin: 0; }
  .mobile-rows dt { color: var(--muted); }
  .mobile-rows dd { font-weight: 600; }
}
</style>
