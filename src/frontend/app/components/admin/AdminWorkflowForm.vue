<script setup lang="ts">
/**
 * Editor visual de um fluxo (criar e editar). As etapas vivem numa trilha
 * vertical; clicar abre o painel de edição. Salvar/excluir são feitos aqui;
 * erros 422 (`steps.N.*`) vão para o cartão certo e `problems` do backend
 * aparecem no topo e na etapa afetada.
 */
import type { Agent, AgentCategory, ProviderCatalog } from '~~/shared/types/agents'
import type { Persona } from '~~/shared/types/personas'
import type {
  WorkflowDetail, WorkflowEstimate, WorkflowKind, WorkflowProblem, WorkflowStepKind, WorkflowTemplate,
} from '~~/shared/types/workflows'
import {
  buildWorkflowPayload, cloneStepForm, estimateByKey, formatUsdRange, createStepForm, emptyWorkflowForm, kindIcon, kindNeedsAgent, KIND_META, KIND_ORDER,
  mapWorkflowFieldErrors, problemsByStep, templateToForm, uniqueStepKey, validateWorkflowForm,
  workflowToForm, type WorkflowFormState, type WorkflowFormStep,
} from '~/utils/workflows'
import { formatDateTime } from '~/utils/admin'
import type { DiagramHighlight } from '~/utils/workflows'

const props = defineProps<{
  workflow?: WorkflowDetail | null
  template?: WorkflowTemplate | null
  agents: Agent[]
  categories: AgentCategory[]
  stepKinds: WorkflowStepKind[]
}>()
const emit = defineEmits<{ saved: [workflow: WorkflowDetail] }>()

const api = useAdminApi()
const toast = useToast()

const initial = props.workflow
  ? workflowToForm(props.workflow)
  : props.template
    ? templateToForm(props.template, props.stepKinds)
    : emptyWorkflowForm()
const form = reactive<WorkflowFormState>(initial)

const narrow = useNarrowScreen(1080)
const inlineEditorEl = ref<HTMLElement | null>(null)
const selected = ref<number | null>(null)
const selectedStep = computed(() => (selected.value === null ? null : (form.steps[selected.value] ?? null)))
const selectedKey = computed(() => selectedStep.value?.key ?? null)
const problems = ref<WorkflowProblem[]>([...(props.workflow?.problems ?? [])])
const problemMap = computed(() => problemsByStep(problems.value))

const pickerAt = ref<number | null>(null)
const picker = ref<HTMLDialogElement>()
const settings = ref<HTMLElement>()
const publication = ref<HTMLDetailsElement>()
const signature = ref<HTMLDetailsElement>()
const signatureOpen = ref(form.persona_mode !== 'none')
const schedule = ref<HTMLDetailsElement>()
const side = ref<HTMLElement>()
const map = ref<HTMLElement>()

function revealStep() {
  nextTick(() => {
    if (narrow.value) inlineEditorEl.value?.scrollIntoView?.({ block: 'start', behavior: 'smooth' })
    else {
      side.value?.scrollTo?.(0, 0)
      map.value?.querySelector('.node.selected')?.scrollIntoView?.({ block: 'nearest' })
    }
  })
}

function showSettings() {
  selected.value = null
  nextTick(() => settings.value?.scrollIntoView?.({ block: 'nearest', behavior: 'smooth' }))
}
// Sem o catálogo (endpoint falhou) o editor continua utilizável com os kinds conhecidos.
const catalog = computed<WorkflowStepKind[]>(() => {
  if (!props.stepKinds.length) {
    return KIND_ORDER.map((kind) => ({
      kind,
      label: KIND_META[kind].label,
      description: KIND_META[kind].description,
      needs_agent: kindNeedsAgent(kind),
      needs_article: kind !== 'research' && kind !== 'draft',
      terminal: kind === 'publish',
      config_fields: [],
      vars: [],
    }))
  }
  // Catálogo antigo sem a etapa nova: o editor continua oferecendo Aprovação manual.
  if (props.stepKinds.some((k) => k.kind === 'approval')) return props.stepKinds
  return [
    ...props.stepKinds,
    {
      kind: 'approval',
      label: KIND_META.approval.label,
      description: KIND_META.approval.description,
      needs_agent: false,
      needs_article: true,
      terminal: false,
      config_fields: [],
      vars: ['approved'],
    },
  ]
})
const pickerKinds = computed(() => {
  const ordered = KIND_ORDER.map((k) => catalog.value.find((sk) => sk.kind === k)).filter((k): k is WorkflowStepKind => !!k)
  const extra = catalog.value.filter((k) => !KIND_ORDER.includes(k.kind))
  return [...ordered, ...extra]
})

// Personas para a seção "Assinatura". Sem o endpoint (backend antigo) a seção fica só com "Sem persona".
const personas = ref<Persona[]>([])
onMounted(async () => {
  try {
    personas.value = await api.get<Persona[]>('/personas')
  } catch {
    // Seção acessória: o fluxo continua editável sem a lista.
  }
})

// Provedores (modelos disponíveis por agente): sem o endpoint o seletor mostra só o modelo do agente.
const providers = ref<ProviderCatalog[]>([])
onMounted(async () => {
  try {
    providers.value = await api.get<ProviderCatalog[]>('/agents/providers')
  } catch {
    // Seção acessória.
  }
})

const categoryOptions = computed(() => props.categories.map((c) => ({ value: c.id, label: c.name })))

// ---------- Etapas ----------

function selectStep(key: string) {
  const i = form.steps.findIndex((s) => s.key === key)
  if (i < 0) return
  selected.value = i
  // No celular o editor é renderizado logo abaixo do cartão escolhido.
  revealStep()
}
function updateSelected(step: WorkflowFormStep) {
  if (selected.value === null) return
  const previous = form.steps[selected.value]?.key
  form.steps[selected.value] = step
  if (previous && previous !== step.key && previous !== 'end' && step.key && step.key !== 'end'
    && !form.steps.some((item, i) => i !== selected.value && item.key === step.key)) {
    for (const item of form.steps) {
      for (const transition of item.transitions) {
        if (transition.goto === previous) transition.goto = step.key
      }
    }
  }
}
function openPicker(index: number) {
  pickerAt.value = index
  nextTick(() => picker.value?.showModal())
}
function pickKind(kind: WorkflowKind) {
  const at = pickerAt.value ?? form.steps.length
  const step = createStepForm(kind, props.stepKinds, form.steps.map((s) => s.key), {
    agentId: kindNeedsAgent(kind, props.stepKinds) ? (props.agents[0]?.id ?? null) : null,
  })
  form.steps.splice(at, 0, step)
  selected.value = at
  picker.value?.close()
  revealStep()
}
function moveStep(index: number, direction: -1 | 1) {
  const target = index + direction
  if (target < 0 || target >= form.steps.length) return
  const [step] = form.steps.splice(index, 1)
  form.steps.splice(target, 0, step!)
  if (selected.value === index) selected.value = target
  else if (selected.value === target) selected.value = index
}
function duplicateStep(key: string) {
  const index = form.steps.findIndex((s) => s.key === key)
  if (index < 0) return
  const original = form.steps[index]!
  const copy = cloneStepForm(original)
  copy.key = uniqueStepKey(`${original.key}_copia`, form.steps.map((s) => s.key))
  copy.name = `${original.name} (cópia)`
  copy.keyTouched = true
  form.steps.splice(index + 1, 0, copy)
  selected.value = index + 1
}
function removeStep(key: string) {
  const index = form.steps.findIndex((s) => s.key === key)
  if (index < 0) return
  const fallback = form.steps[index + 1]?.key ?? form.steps[index - 1]?.key ?? 'end'
  form.steps.splice(index, 1)
  // Condições que apontavam para a etapa excluída passam a terminar o fluxo (ou vão para a vizinha).
  for (const step of form.steps) {
    step.transitions = step.transitions.map((t) => (t.goto === key ? { ...t, goto: fallback } : t))
  }
  if (selected.value !== null) {
    if (selected.value === index) selected.value = form.steps.length ? Math.min(index, form.steps.length - 1) : null
    else if (selected.value > index) selected.value -= 1
  }
}

// ---------- Simulação ----------

const simOpen = ref(false)
const highlight = ref<DiagramHighlight | null>(null)
const simSteps = () => buildWorkflowPayload(form).steps
function toggleSim() {
  simOpen.value = !simOpen.value
  if (!simOpen.value) highlight.value = null
  else nextTick(() => side.value?.scrollIntoView?.({ block: 'nearest', behavior: 'smooth' }))
}

// ---------- Custo estimado ----------

const ESTIMATE_DEBOUNCE_MS = 600
const estimate = ref<WorkflowEstimate | null>(null)
const estimateFailed = ref(false)
const estimating = ref(false)
const estimates = computed(() => estimateByKey(estimate.value))
let estimateTimer: ReturnType<typeof setTimeout> | undefined
let estimateSeq = 0

async function runEstimate() {
  const seq = ++estimateSeq
  const body = buildWorkflowPayload(form)
  if (!body.steps.length) {
    estimate.value = null
    estimateFailed.value = false
    estimating.value = false
    return
  }
  estimating.value = true
  try {
    const res = await api.post<WorkflowEstimate>('/workflows/estimate', { steps: body.steps, mode: body.mode })
    if (seq !== estimateSeq) return
    estimate.value = res
    estimateFailed.value = false
  } catch {
    if (seq !== estimateSeq) return
    estimate.value = null
    estimateFailed.value = true
  } finally {
    if (seq === estimateSeq) estimating.value = false
  }
}
function scheduleEstimate() {
  clearTimeout(estimateTimer)
  estimateTimer = setTimeout(runEstimate, ESTIMATE_DEBOUNCE_MS)
}
// Só as etapas e o tipo mudam o custo: o resto do formulário não dispara a chamada.
watch(() => JSON.stringify([buildWorkflowPayload(form).steps, form.mode]), scheduleEstimate, { immediate: true })
onBeforeUnmount(() => {
  clearTimeout(estimateTimer)
  estimateSeq++
})
const estimateLabel = computed(() => (estimate.value ? formatUsdRange(estimate.value.total_min_usd, estimate.value.total_max_usd) : ''))

// ---------- Alterações não salvas ----------

const payloadSnapshot = () => JSON.stringify(buildWorkflowPayload(form))
const baseline = ref(payloadSnapshot())
const dirty = computed(() => payloadSnapshot() !== baseline.value)
const { askLeave, leave, stay, allowLeave } = useUnsavedGuard(dirty)

// ---------- Erros ----------

const formErrors = ref<Record<string, string>>({})
const stepErrors = ref<Record<number, Record<string, string>>>({})
const formError = ref('')

function clearErrors() {
  formErrors.value = {}
  stepErrors.value = {}
  formError.value = ''
}

function focusFirstError() {
  nextTick(() => document.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus())
}

function selectFirstError() {
  const indexes = Object.keys(stepErrors.value).map(Number).sort((a, b) => a - b)
  const fields = Object.keys(formErrors.value).filter(key => key !== 'steps')
  if (fields.length) {
    selected.value = null
    if (publication.value) publication.value.open = true
    if (signature.value && (formErrors.value.persona_id || formErrors.value.persona_category_id)) signature.value.open = true
    if (schedule.value) schedule.value.open = true
  } else if (indexes.length) selected.value = indexes[0]!
}

function validate(): boolean {
  const errs = validateWorkflowForm(form, catalog.value, personas.value)
  formErrors.value = errs.form
  stepErrors.value = errs.steps
  if (Object.keys(errs.form).length || Object.keys(errs.steps).length) {
    formError.value = 'Confira os campos destacados.'
    selectFirstError()
    focusFirstError()
    return false
  }
  return true
}

async function save() {
  formError.value = ''
  if (!validate()) return
  saving.value = true
  try {
    const body = buildWorkflowPayload(form)
    const saved = props.workflow
      ? await api.patch<WorkflowDetail>(`/workflows/${props.workflow.id}`, body)
      : await api.post<WorkflowDetail>('/workflows', body)
    baseline.value = payloadSnapshot()
    problems.value = saved.problems ?? []
    clearErrors()
    toast.success(props.workflow ? 'Fluxo salvo' : 'Fluxo criado')
    emit('saved', saved)
    if (!props.workflow) {
      allowLeave()
      await navigateTo(`/admin/fluxos/${saved.id}`)
    }
  } catch (e) {
    const err = e as AdminApiError
    const mapped = mapWorkflowFieldErrors(err.fields)
    formErrors.value = mapped.form
    stepErrors.value = mapped.steps
    formError.value = err.message
    selectFirstError()
    focusFirstError()
  } finally {
    saving.value = false
  }
}
const saving = ref(false)

// ---------- Excluir ----------

const askDelete = ref(false)
const deleting = ref(false)
async function remove() {
  if (!props.workflow) return
  deleting.value = true
  try {
    await api.del(`/workflows/${props.workflow.id}`)
    allowLeave()
    toast.success('Fluxo excluído')
    askDelete.value = false
    await navigateTo('/admin/fluxos')
  } catch (e) {
    toast.error((e as AdminApiError).message)
  } finally {
    deleting.value = false
  }
}

const workflowName = computed(() => props.workflow?.name ?? props.template?.name ?? '')

// Usuário sem nome (nem sobrenome) não vira "Criado por .": a linha some.
const createdLabel = computed(() => {
  const creator = props.workflow?.created_by
  if (!creator?.name?.trim()) return ''
  const when = formatDateTime(props.workflow?.created_at)
  return when ? `Criado por ${creator.name.trim()} em ${when}.` : `Criado por ${creator.name.trim()}.`
})
</script>

<template>
  <form class="wf-form" novalidate @submit.prevent="save">
    <p v-if="formError" class="banner err" role="alert">{{ formError }}</p>

    <section v-if="problems.length" class="banner warn" aria-label="Problemas do fluxo">
      <AppIcon name="triangle-alert" :size="18" />
      <ul>
        <li v-for="(p, i) in problems" :key="`${p.code}-${i}`">{{ p.message }}</li>
      </ul>
    </section>

    <section v-if="form.steps.length" class="cost-bar" aria-label="Custo estimado" data-testid="cost-bar">
      <p v-if="estimateFailed" class="cost-main muted" role="status">Estimativa indisponível</p>
      <template v-else-if="estimate">
        <p class="cost-main" role="status" :aria-busy="estimating">
          Custo estimado por artigo: <strong>{{ estimateLabel }}</strong>
        </p>
        <p class="cost-sub">Mínimo sem reescrita; máximo com todas as reescritas.</p>
        <details v-if="estimate.notes.length" class="cost-notes">
          <summary>Notas da estimativa</summary>
          <ul><li v-for="(note, i) in estimate.notes" :key="i">{{ note }}</li></ul>
        </details>
      </template>
      <p v-else class="cost-main muted" role="status">Calculando estimativa…</p>
    </section>

    <div class="editor-layout">
      <section ref="map" class="map">
        <header class="steps-head">
          <h2>Etapas <span class="count">{{ form.steps.length }}/12</span></h2>
          <button v-if="narrow || selectedStep" type="button" class="btn btn-ghost btn-sm" @click="showSettings">Configurações</button>
          <button type="button" class="btn btn-ghost btn-sm" :aria-pressed="simOpen" :disabled="!form.steps.length" @click="toggleSim">
            <AppIcon name="play" :size="15" /> Simular
          </button>
          <button type="button" class="btn btn-sm" @click="openPicker(form.steps.length)">
            <AppIcon name="plus" :size="15" /> Adicionar etapa
          </button>
        </header>
        <p v-if="formErrors.steps" class="banner err" role="alert">{{ formErrors.steps }}</p>
        <AdminWorkflowDiagram
          :steps="form.steps"
          :kinds="catalog"
          :agents="agents"
          mode="edit"
          :selected-key="selectedKey"
          :errors="stepErrors"
          :problems="problemMap"
          :highlight="highlight"
          :estimates="estimates"
          @select="selectStep"
          @add="openPicker"
          @move="moveStep"
          @duplicate="duplicateStep"
          @remove="removeStep"
        >
          <template #step-after="{ index }">
            <div v-if="narrow && selected === index" ref="inlineEditorEl" class="inline-editor">
              <AdminStepEditor
                v-if="selectedStep"
                :step="selectedStep"
                :index="index"
                :agents="agents"
                :kinds="catalog"
                :steps="form.steps"
                :errors="stepErrors[index]"
                :providers="providers"
                :estimate="estimates[selectedStep.key] ?? null"
                @update:step="updateSelected"
                @close="selected = null"
              />
            </div>
          </template>
        </AdminWorkflowDiagram>
      </section>

      <aside ref="side" :class="narrow ? 'mobile-settings' : 'side'">
        <div v-if="simOpen" class="sim-wrap" :class="{ drawer: narrow }">
          <AdminWorkflowSimulation
            :steps="simSteps"
            :mode="form.mode"
            @highlight="highlight = $event"
            @close="toggleSim"
          />
        </div>
        <AdminStepEditor
          v-if="!narrow && selectedStep"
          :step="selectedStep"
          :index="selected ?? 0"
          :agents="agents"
          :kinds="catalog"
          :steps="form.steps"
          :errors="stepErrors[selected ?? 0]"
          :providers="providers"
          :estimate="estimates[selectedStep.key] ?? null"
          @update:step="updateSelected"
          @close="selected = null"
        />
        <div v-show="narrow || !selectedStep" ref="settings" class="settings">
          <h2>Identidade</h2>
          <div class="stack">
            <AdminField label="Nome" required :error="formErrors.name">
              <AdminInput v-model="form.name" :maxlength="100" placeholder="Ex.: Fluxo completo de artigo" />
            </AdminField>
            <AdminField label="Descrição" hint="Descreva o que o fluxo produz." :error="formErrors.description">
              <AdminInput v-model="form.description" :maxlength="300" />
            </AdminField>
            <AdminField label="Tipo" hint="Escolha se o fluxo cria conteúdo ou atualiza artigos publicados que perderam desempenho." :error="formErrors.mode">
              <AdminSelect
                :model-value="form.mode"
                :options="[
                  { value: 'new', label: 'Criar artigos novos' },
                  { value: 'refresh', label: 'Atualizar artigos existentes' },
                ]"
                name="workflow-mode"
                @update:model-value="form.mode = $event === 'refresh' ? 'refresh' : 'new'"
              />
            </AdminField>
            <AdminField label="Fluxo ativo" hint="Desative para pausar execuções manuais e agendadas.">
              <AdminToggle v-model="form.is_active" :label="form.is_active ? 'Ativo' : 'Inativo'" />
            </AdminField>
          </div>
          <details ref="publication">
            <summary>Público e publicação</summary>
            <div class="stack">
              <AdminField label="Temas" hint="Informe pelo menos um tema para agendar o fluxo." :error="formErrors.topics">
                <AdminTagsInput v-model="form.topics" :max="30" placeholder="Digite um tema e tecle Enter" />
              </AdminField>
              <div class="cols">
                <AdminField label="Categoria" hint="Aplicada ao artigo salvo pelo fluxo." :error="formErrors.category_id">
                  <AdminSelect v-model="form.category_id" :options="categoryOptions" placeholder="Sem categoria" />
                </AdminField>
                <AdminField label="Tags padrão" hint="Aplicadas ao artigo salvo pelo fluxo." :error="formErrors.default_tags">
                  <AdminTagsInput v-model="form.default_tags" placeholder="Digite uma tag e tecle Enter" />
                </AdminField>
              </div>
            </div>
          </details>

          <details ref="signature" :open="signatureOpen" @toggle="signatureOpen = ($event.target as HTMLDetailsElement).open">
            <summary>Assinatura</summary>
            <div class="stack">
              <AdminWorkflowSignature
                v-model:mode="form.persona_mode"
                v-model:persona-id="form.persona_id"
                v-model:persona-category-id="form.persona_category_id"
                :category-id="form.category_id"
                :categories="categories"
                :personas="personas"
                :errors="formErrors"
              />
            </div>
          </details>

          <details ref="schedule">
            <summary>Agendamento</summary>
            <div class="stack">
              <AdminCronBuilder v-model="form.cron_expression" :error="formErrors.cron_expression" />
              <p v-if="createdLabel" class="created">{{ createdLabel }}</p>
            </div>
          </details>

        </div>
      </aside>
    </div>

    <dialog ref="picker" aria-label="Escolha o tipo da etapa" @close="pickerAt = null">
      <div v-if="pickerAt !== null" class="picker">
        <p class="picker-title">Que tipo de etapa?</p>
        <div class="picker-grid">
          <button v-for="kind in pickerKinds" :key="kind.kind" type="button" class="pick" @click="pickKind(kind.kind)">
            <span class="pick-icon" :class="`k-${kind.kind}`"><AppIcon :name="kindIcon(kind.kind)" :size="18" /></span>
            <span class="pick-text">
              <strong>{{ kind.label }}</strong>
              <small>{{ kind.description }}</small>
            </span>
            <span class="pick-tags">
              <span v-if="kind.needs_agent" class="tag">agente</span>
              <span v-if="kind.terminal" class="tag">final</span>
            </span>
          </button>
        </div>
        <button type="button" class="btn btn-ghost btn-sm" @click="picker?.close()">Cancelar</button>
      </div>
    </dialog>

    <div class="bar">
      <button type="submit" class="btn" :disabled="saving" :aria-busy="saving">{{ saving ? 'Salvando…' : workflow ? 'Salvar alterações' : 'Criar fluxo' }}</button>
      <NuxtLink to="/admin/fluxos" class="btn btn-ghost">Cancelar</NuxtLink>
      <span v-if="dirty" class="dirty">Alterações não salvas</span>
      <button v-if="workflow" type="button" class="btn btn-ghost del" @click="askDelete = true"><AppIcon name="trash" :size="16" /> Excluir</button>
    </div>

    <AdminConfirmDialog v-model:open="askDelete" title="Excluir este fluxo?" destructive confirm-label="Excluir" :loading="deleting" @confirm="remove">
      O fluxo "{{ workflowName }}" e o histórico das execuções dele serão apagados. Os artigos já gerados continuam no blog.
    </AdminConfirmDialog>

    <AdminConfirmDialog v-model:open="askLeave" title="Sair sem salvar?" confirm-label="Sair sem salvar" destructive @confirm="leave" @cancel="stay">
      Há alterações no fluxo que ainda não foram salvas.
    </AdminConfirmDialog>
  </form>
</template>

<style scoped>
.cost-bar { display: grid; gap: 4px; min-width: 0; padding: 12px 16px; border: 1px solid var(--line); border-radius: var(--radius); background: var(--white); }
.cost-main { margin: 0; font-size: 15px; overflow-wrap: anywhere; }
.cost-main strong { font-size: 17px; color: var(--forest); }
.cost-main.muted, .cost-sub { color: var(--muted); }
.cost-sub { margin: 0; font-size: 12.5px; }
.cost-notes { font-size: 13px; }
.cost-notes summary { cursor: pointer; font-weight: 650; }
.cost-notes ul { margin: 6px 0 0; padding-left: 18px; }
.sim-wrap { margin-bottom: 14px; }
.sim-wrap.drawer { position: fixed; inset: auto 0 0 0; z-index: 40; max-height: 80dvh; overflow: auto; margin: 0; padding: 8px; background: var(--white); box-shadow: 0 -8px 24px #19382033; border-radius: 16px 16px 0 0; }
.wf-form { display: grid; gap: 20px; min-width: 0; }
.stack { display: grid; gap: 18px; }
.cols { display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 16px; }
.banner { display: flex; align-items: flex-start; gap: 10px; margin: 0; padding: 12px 16px; border-radius: var(--radius); font-size: 14px; }
.banner.err { background: var(--a-danger-bg); color: var(--a-danger); font-weight: 600; }
.banner.warn { background: var(--a-warn-bg); color: var(--a-warn); }
.banner.info { background: var(--a-info-bg); color: var(--a-info); }
.banner ul { margin: 0; padding-left: 18px; }
h2 { font-size: 16px; font-weight: 650; }
.steps-head { display: flex; align-items: center; gap: 8px; padding: 12px 16px; flex-wrap: wrap; }
.steps-head h2 { margin-right: auto; }
.steps-head .count { margin-left: 4px; }
.count { font-size: 12px; font-weight: 700; color: var(--muted); font-variant-numeric: tabular-nums; }
dialog { margin: auto; padding: 0; width: min(620px, 94vw); border: 0; border-radius: var(--radius); }
dialog::backdrop { background: #102a1f66; }
.picker { display: grid; gap: 16px; padding: 20px; }
.picker-title { margin: 0; font-size: 14px; font-weight: 650; }
.picker-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(210px, 1fr)); gap: 10px; }
.pick { display: flex; align-items: flex-start; gap: 10px; padding: 12px; border: 1px solid var(--line); border-radius: 10px; background: var(--white); text-align: left; font: inherit; min-width: 0; }
.pick:hover, .pick:focus-visible { border-color: var(--green); }
.pick-icon { display: inline-flex; align-items: center; justify-content: center; flex: 0 0 auto; width: 32px; height: 32px; border-radius: 8px; background: #eef0ed; color: #4a524c; }
.pick-text { display: grid; gap: 2px; flex: 1 1 auto; min-width: 0; }
.pick-text strong { font-size: 14px; }
.pick-text small { font-size: 12px; color: var(--muted); }
.pick-tags { display: flex; flex-direction: column; gap: 4px; align-items: flex-end; }
.tag { padding: 1px 7px; border-radius: 999px; background: #eceeea; color: var(--muted); font-size: 10.5px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.04em; }
.k-research { background: var(--a-info-bg); color: var(--a-info); }
.k-draft { background: #eceeea; color: #3c443e; }
.k-rewrite { background: #f3ecff; color: #5f3d99; }
.k-image { background: #fff0dc; color: #8a5310; }
.k-review { background: var(--mint); color: var(--forest); }
.k-approval { background: #e6f4f1; color: #0f6b5c; }
.k-publish { background: #dff0ff; color: #155e8c; }
.editor-layout { display: grid; grid-template-columns: minmax(0, 1fr) minmax(340px, 38%); gap: 18px; align-items: start; }
.map, .settings { min-width: 0; border: 1px solid var(--line); border-radius: var(--radius); background: var(--white); }
.map :deep(.flow) { border-radius: 0 0 var(--radius) var(--radius); border-top: 1px solid var(--line); }
.settings { display: grid; gap: 16px; padding: 18px; }
details { border-top: 1px solid var(--line); padding-top: 14px; min-width: 0; }
summary { font-size: 14px; font-weight: 650; cursor: pointer; }
details .stack { margin-top: 14px; }
.inline-editor { margin-top: 10px; scroll-margin-top: 14px; }
.side { position: sticky; top: 16px; min-width: 0; max-height: calc(100dvh - 104px); overflow: auto; }
.mobile-settings { min-width: 0; scroll-margin-bottom: 90px; }
.created { margin: 0; font-size: 12.5px; color: var(--muted); }
.bar { position: sticky; bottom: 0; z-index: 10; display: flex; align-items: center; gap: 12px; padding: 14px 0; background: linear-gradient(to top, var(--paper, #fff) 70%, transparent); flex-wrap: wrap; }
.dirty { font-size: 13px; color: var(--a-warn); font-weight: 600; }
.del { margin-left: auto; color: var(--a-danger); }
@media (max-width: 1079px) {
  .editor-layout { grid-template-columns: minmax(0, 1fr); }
}
@media (max-width: 560px) {
  .picker-grid { grid-template-columns: minmax(0, 1fr); }
  .steps-head { padding: 10px; gap: 6px; }
  .steps-head .btn { font-size: 12px; padding: 8px; }
  .bar { position: static; padding: 0; gap: 8px; }
  .bar .btn { padding-inline: 12px; font-size: 14px; }
  .steps-head h2 { width: 100%; }
}
</style>
