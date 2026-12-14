<script setup lang="ts">
/**
 * Painel "Simulação": roda `POST /workflows/simulate` com os passos atuais
 * (mesmo sem salvar) e devolve ao pai o destaque do caminho para o diagrama.
 * Nenhuma IA é chamada; o backend só avalia as transições.
 */
import type {
  SimulationDecision, SimulationResult, SimulationScenario, WorkflowMode, WorkflowStepInput,
} from '~~/shared/types/workflows'
import {
  DECISION_OPTIONS, defaultScenario, highlightFromPath, OUTCOME_LABEL, SCENARIO_PRESETS,
  type DiagramHighlight,
} from '~/utils/workflows'

const props = defineProps<{
  /** Passos atuais do formulário, já no formato do payload. */
  steps: () => WorkflowStepInput[]
  mode: WorkflowMode
}>()
const emit = defineEmits<{ highlight: [value: DiagramHighlight | null]; close: [] }>()

const api = useAdminApi()
const scenario = reactive<SimulationScenario>(defaultScenario())
const result = ref<SimulationResult | null>(null)
const running = ref(false)
const error = ref('')

const clampScore = (n: number) => Math.min(100, Math.max(0, Math.round(Number.isFinite(n) ? n : 0)))
function setScore(i: number, e: Event) {
  scenario.review_scores[i] = clampScore(Number((e.target as HTMLInputElement).value))
}
const addScore = () => scenario.review_scores.push(scenario.review_scores.at(-1) ?? 85)
const removeScore = (i: number) => {
  if (scenario.review_scores.length > 1) scenario.review_scores.splice(i, 1)
}
const addApproval = () => scenario.approvals.push('approve')
const removeApproval = (i: number) => {
  if (scenario.approvals.length > 1) scenario.approvals.splice(i, 1)
}
function preset(scores: number[]) {
  scenario.review_scores = [...scores]
}

async function run() {
  running.value = true
  error.value = ''
  try {
    const res = await api.post<SimulationResult>('/workflows/simulate', {
      steps: props.steps(),
      mode: props.mode,
      scenario: {
        review_scores: [...scenario.review_scores],
        approvals: [...scenario.approvals],
        has_cover: scenario.has_cover,
        penalties: scenario.penalties,
      },
    })
    result.value = res
    emit('highlight', res.valid ? highlightFromPath(res.path) : null)
  } catch (e) {
    result.value = null
    emit('highlight', null)
    error.value = (e as AdminApiError).message || 'Não foi possível simular.'
  } finally {
    running.value = false
  }
}

function clear() {
  result.value = null
  error.value = ''
  emit('highlight', null)
}
onBeforeUnmount(() => emit('highlight', null))

const outcomeLabel = computed(() => (result.value ? (OUTCOME_LABEL[result.value.outcome] ?? result.value.outcome) : ''))
const approvalLabel = (d: SimulationDecision) => DECISION_OPTIONS.find((o) => o.value === d)?.label ?? d
</script>

<template>
  <section class="sim" aria-label="Simulação">
    <header class="head">
      <h2>Simulação</h2>
      <button type="button" class="btn btn-ghost btn-sm" @click="emit('close')">Fechar</button>
    </header>
    <p class="free"><AppIcon name="info" :size="15" /> Simulação sem custo: nenhuma IA é chamada.</p>

    <fieldset class="group">
      <legend>Cenário</legend>

      <div class="shortcuts" role="group" aria-label="Atalhos de cenário">
        <button v-for="p in SCENARIO_PRESETS" :key="p.key" type="button" class="chip-btn" @click="preset(p.scores)">{{ p.label }}</button>
      </div>

      <div class="row">
        <span class="lbl">Notas da revisão (por visita)</span>
        <div class="chips">
          <span v-for="(_, i) in scenario.review_scores" :key="i" class="chip">
            <input
              type="number" min="0" max="100" class="score" :aria-label="`Nota da visita ${i + 1}`"
              :value="scenario.review_scores[i]" @change="setScore(i, $event)"
            >
            <button v-if="scenario.review_scores.length > 1" type="button" class="x" :aria-label="`Remover nota ${i + 1}`" @click="removeScore(i)">×</button>
          </span>
          <button type="button" class="chip-btn add" aria-label="Adicionar nota" @click="addScore"><AppIcon name="plus" :size="14" /></button>
        </div>
      </div>

      <div class="row">
        <span class="lbl">Decisões da aprovação (por visita)</span>
        <div class="chips">
          <span v-for="(_, i) in scenario.approvals" :key="i" class="chip">
            <select v-model="scenario.approvals[i]" class="a-control sel" :aria-label="`Decisão da visita ${i + 1}`">
              <option v-for="o in DECISION_OPTIONS" :key="o.value" :value="o.value">{{ o.label }}</option>
            </select>
            <button v-if="scenario.approvals.length > 1" type="button" class="x" :aria-label="`Remover decisão ${i + 1}`" @click="removeApproval(i)">×</button>
          </span>
          <button type="button" class="chip-btn add" aria-label="Adicionar decisão" @click="addApproval"><AppIcon name="plus" :size="14" /></button>
        </div>
      </div>

      <label class="row">
        <span class="lbl">Desconto por clichês/fontes: <b>{{ scenario.penalties }}</b></span>
        <input v-model.number="scenario.penalties" type="range" min="0" max="40" step="1" aria-label="Desconto por clichês/fontes">
      </label>

      <label class="check">
        <input v-model="scenario.has_cover" type="checkbox"> Gerar capa ok
      </label>
    </fieldset>

    <div class="actions">
      <button type="button" class="btn btn-sm" :disabled="running" @click="run">
        <AppIcon name="play" :size="14" /> {{ running ? 'Simulando…' : 'Rodar simulação' }}
      </button>
      <button v-if="result || error" type="button" class="btn btn-ghost btn-sm" @click="clear">Limpar simulação</button>
    </div>

    <p v-if="error" class="banner err" role="alert">{{ error }}</p>

    <div v-if="result" class="result" aria-live="polite">
      <ul v-if="result.problems.length" class="problems" aria-label="Problemas do fluxo">
        <li v-for="(p, i) in result.problems" :key="i">{{ p.message }}</li>
      </ul>

      <p class="outcome" :data-outcome="result.outcome">
        <span>Resultado</span> <strong>{{ outcomeLabel }}</strong>
      </p>
      <p v-if="result.summary" class="summary">{{ result.summary }}</p>

      <ol v-if="result.path.length" class="timeline" aria-label="Caminho percorrido">
        <li v-for="(item, i) in result.path" :key="i" class="step">
          <span class="n">{{ i + 1 }}</span>
          <div>
            <strong>{{ item.step_name }}</strong>
            <span class="visit">visita {{ item.visit }}</span>
            <span v-if="item.decision" class="visit">{{ approvalLabel(item.decision as SimulationDecision) }}</span>
            <p class="reason">{{ item.reason }}</p>
          </div>
        </li>
      </ol>

      <ul v-if="result.warnings.length" class="warnings" aria-label="Avisos">
        <li v-for="(w, i) in result.warnings" :key="i"><AppIcon name="triangle-alert" :size="14" /> {{ w }}</li>
      </ul>
    </div>
  </section>
</template>

<style scoped>
.sim { display: grid; gap: 12px; padding: 16px; background: var(--white); border: 1px solid var(--line); border-radius: var(--radius); min-width: 0; }
.head { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.head h2 { margin: 0; font-size: 18px; }
.free { display: flex; align-items: center; gap: 6px; margin: 0; padding: 8px 10px; border-radius: 8px; background: var(--a-info-bg); color: var(--a-info); font-size: 13px; font-weight: 600; }
.group { display: grid; gap: 12px; margin: 0; padding: 0; border: 0; min-width: 0; }
.group legend { padding: 0; font-weight: 650; margin-bottom: 8px; }
.shortcuts, .chips, .actions { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; }
.row { display: grid; gap: 6px; }
.lbl { font-size: 13px; color: var(--muted); }
.chip { display: inline-flex; align-items: center; gap: 2px; padding: 2px 4px 2px 6px; border: 1px solid var(--line); border-radius: 999px; background: #f6f9f7; }
.score { width: 54px; border: 0; background: transparent; font: inherit; text-align: center; }
.sel { padding: 4px 8px; min-height: 0; }
.x { border: 0; background: none; font-size: 16px; line-height: 1; cursor: pointer; color: var(--muted); }
.chip-btn { padding: 5px 10px; border: 1px solid var(--line); border-radius: 999px; background: var(--white); font: inherit; font-size: 13px; cursor: pointer; }
.chip-btn:hover { border-color: var(--green); }
.chip-btn.add { display: inline-flex; align-items: center; }
.check { display: flex; align-items: center; gap: 8px; font-size: 14px; }
.result { display: grid; gap: 10px; }
.outcome { display: flex; align-items: baseline; gap: 8px; margin: 0; padding: 10px 12px; border-radius: 10px; background: var(--mint); color: var(--forest); }
.outcome strong { font-size: 18px; }
.outcome[data-outcome='loop_limit'] { background: var(--a-danger-bg); color: var(--a-danger); }
.summary { margin: 0; }
.timeline { display: grid; gap: 8px; margin: 0; padding: 0; list-style: none; }
.step { display: flex; gap: 10px; align-items: flex-start; }
.n { flex: 0 0 auto; display: grid; place-items: center; width: 24px; height: 24px; border-radius: 50%; background: var(--forest); color: white; font-size: 12px; font-weight: 700; }
.visit { margin-left: 8px; font-size: 12px; color: var(--muted); }
.reason { margin: 2px 0 0; font-size: 13px; color: var(--muted); overflow-wrap: anywhere; }
.warnings, .problems { display: grid; gap: 6px; margin: 0; padding: 0; list-style: none; }
.warnings li { display: flex; gap: 6px; padding: 8px 10px; border-radius: 8px; background: #fff7e0; color: #7a5200; font-size: 13px; }
.problems li { padding: 8px 10px; border-radius: 8px; background: var(--a-danger-bg); color: var(--a-danger); font-size: 13px; font-weight: 600; }
</style>
