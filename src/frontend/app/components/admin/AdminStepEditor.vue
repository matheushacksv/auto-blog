<script setup lang="ts">
/**
 * Painel de edição de uma etapa. O formulário nunca pede JSON: a config é
 * montada a partir de `config_fields` do catálogo e as condições são selects de
 * variável/operador/valor/destino (com "senão" e "fim").
 */
import type { Agent, ProviderCatalog } from '~~/shared/types/agents'
import type { WorkflowOperator, WorkflowStepEstimate, WorkflowTransition, WorkflowVariable } from '~~/shared/types/workflows'
import {
  approvalOnTimeout, approvalTimeoutHours, APPROVAL_ON_TIMEOUT_OPTIONS,
  CONDITION_OPS, CONDITION_VARS, CUSTOM_CONFIG_FIELDS, effortLabel, IMAGE_QUALITY_OPTIONS, isBoolVar, modelLabel, MODEL_OVERRIDE_KINDS, modelPriceLabel, stepCostLabel, STEP_EFFORT_OPTIONS, kindLabel, kindNeedsAgent, OP_LABEL, stepKeyFromName,
  uniqueStepKey, VAR_LABEL, type WorkflowFormStep,
} from '~/utils/workflows'

const props = defineProps<{
  step: WorkflowFormStep
  agents: Agent[]
  kinds: import('~~/shared/types/workflows').WorkflowStepKind[]
  steps: WorkflowFormStep[]
  index: number
  errors?: Record<string, string>
  /** Catálogo de provedores (`/agents/providers`); sem ele o seletor mostra só o modelo do agente. */
  providers?: ProviderCatalog[]
  /** Custo estimado desta etapa; `null` enquanto não há estimativa. */
  estimate?: WorkflowStepEstimate | null
}>()
const emit = defineEmits<{ 'update:step': [step: WorkflowFormStep]; close: [] }>()


const meta = computed(() => props.kinds.find((k) => k.kind === props.step.kind) ?? null)
const isApproval = computed(() => props.step.kind === 'approval')
// Aprovação manual tem campos próprios (prazo com opção "sem prazo" e "Ao expirar").
// Modelo, esforço e qualidade têm seção própria (com rótulos e preços), então saem do laço genérico.
const configFields = computed(() => (meta.value?.config_fields ?? []).filter((f) =>
  !(isApproval.value && ['timeout_hours', 'on_timeout', 'max_visits'].includes(f.name))
  && !(CUSTOM_CONFIG_FIELDS.includes(f.name) && !(f.name === 'model' && props.step.kind === 'image')),
))
const hasModelSection = computed(() => MODEL_OVERRIDE_KINDS.includes(props.step.kind))
const isImage = computed(() => props.step.kind === 'image')
const stepAgent = computed(() => props.agents.find((a) => a.id === props.step.agent_id) ?? null)
const modelOptions = computed(() => {
  const agent = stepAgent.value
  const catalog = props.providers?.find((p) => p.provider === agent?.provider)
  const ids = [...(catalog?.models ?? (agent ? [agent.model] : []))]
  const current = String(props.step.config.model ?? '')
  if (current && !ids.includes(current)) ids.push(current)
  const suffix = (id: string) => (modelPriceLabel(id) ? ` · ${modelPriceLabel(id)}` : '')
  return [
    { value: '', label: agent ? `Padrão do agente (${modelLabel(agent.model)})` : 'Padrão do agente' },
    ...ids.map((id) => ({ value: id, label: `${modelLabel(id)}${suffix(id)}` })),
  ]
})
const effortOptions = computed(() => [
  { value: '', label: stepAgent.value ? `Padrão do agente (${effortLabel(stepAgent.value.effort)})` : 'Padrão do agente' },
  ...STEP_EFFORT_OPTIONS,
])
function setOverride(name: 'model' | 'effort', value: string | number | null) {
  setConfig(name, value ? String(value) : undefined)
}
const timeoutId = useId()
const timeoutHours = computed(() => approvalTimeoutHours(props.step.config))
const noDeadline = computed(() => timeoutHours.value === null)
// O catálogo do backend já traz max_visits em todo kind; só mostramos o campo
// próprio como fallback quando ele não vier.
const hasMaxVisitsField = computed(() => !!meta.value?.config_fields.some((f) => f.name === 'max_visits'))
const MAX_VISITS_HINT = 'Quantas vezes esta etapa pode rodar antes de o fluxo mandar para revisão.'
const agentOptions = computed(() => props.agents.map((a) => ({ value: a.id, label: a.name })))
const destinationOptions = computed(() => [
  ...props.steps.map((s) => ({ value: s.key, label: s.name || s.key })),
  { value: 'end', label: 'Fim do fluxo' },
])
const varOptions = computed(() => [
  { value: '__else__', label: 'Senão (sempre)' },
  ...CONDITION_VARS.map((v) => ({ value: v, label: VAR_LABEL[v] })),
])
const opOptions = CONDITION_OPS.map((op) => ({ value: op, label: OP_LABEL[op] }))
const error = (field: string) => props.errors?.[field]

function patch(change: Partial<WorkflowFormStep>) {
  emit('update:step', { ...props.step, ...change })
}

function onName(name: string) {
  const key = props.step.keyTouched ? props.step.key : uniqueStepKey(stepKeyFromName(name), props.steps.filter((s) => s.key !== props.step.key).map((s) => s.key))
  patch({ name, key })
}
function onKey(key: string) {
  patch({ key: key.toLowerCase(), keyTouched: true })
}
function setConfig(name: string, value: unknown) {
  patch({ config: { ...props.step.config, [name]: value } })
}
function setTimeoutField(value: string | number | null) {
  if (value === null || value === '') setConfig('timeout_hours', null)
  else setConfig('timeout_hours', typeof value === 'number' ? value : Number(value))
}
function setNoDeadline(checked: boolean) {
  setConfig('timeout_hours', checked ? null : (timeoutHours.value ?? 48))
}

function setTransitions(list: WorkflowTransition[]) {
  patch({ transitions: list })
}
function updateTransition(index: number, change: Partial<WorkflowTransition>) {
  setTransitions(props.step.transitions.map((t, i) => (i === index ? { ...t, ...change } : t)))
}
function removeTransition(index: number) {
  setTransitions(props.step.transitions.filter((_, i) => i !== index))
}
function addCondition() {
  const first = props.steps.find((s) => s.key !== props.step.key)?.key ?? 'end'
  const list = [...props.step.transitions]
  const otherwise = list.findIndex(t => !t.when)
  list.splice(otherwise < 0 ? list.length : otherwise, 0, { when: { var: 'score', op: '>=', value: 80 }, goto: first })
  setTransitions(list)
}
function addElse() {
  if (props.step.transitions.some((t) => !t.when)) return
  setTransitions([...props.step.transitions, { when: null, goto: 'end' }])
}
function setVar(index: number, value: string | number | null) {
  const t = props.step.transitions[index]!
  if (value === '__else__') {
    updateTransition(index, { when: null })
    return
  }
  const variable = value as WorkflowVariable
  const previous = t.when?.var
  const sameType = previous && isBoolVar(previous) === isBoolVar(variable)
  const keep = sameType && t.when ? t.when.value : undefined
  const fallback = isBoolVar(variable) ? true : variable === 'score' ? 80 : variable === 'iteration' ? 1 : 1000
  updateTransition(index, {
    when: {
      var: variable,
      op: sameType ? (t.when?.op ?? '>=') : isBoolVar(variable) ? '==' : '>=',
      value: keep ?? fallback,
    },
  })
}
function setOp(index: number, op: string | number | null) {
  const t = props.step.transitions[index]
  if (!t?.when || typeof op !== 'string') return
  updateTransition(index, { when: { ...t.when, op: op as WorkflowOperator } })
}
function setGoTo(index: number, goto: string | number | null) {
  updateTransition(index, { goto: String(goto ?? 'end') })
}
function setValue(index: number, value: string | number | null) {
  const t = props.step.transitions[index]
  if (!t?.when) return
  const next = isBoolVar(t.when.var) ? value === 'true' : Number(value)
  updateTransition(index, { when: { ...t.when, value: next } })
}
const boolValue = (index: number) => (props.step.transitions[index]?.when?.value ? 'true' : 'false')
</script>

<template>
  <section class="editor" aria-label="Editar etapa">
    <header class="head">
      <div class="titles">
        <span class="eyebrow">Etapa {{ index + 1 }} · {{ kindLabel(step.kind, kinds) }}</span>
        <h2>{{ step.name || 'Nova etapa' }}</h2>
      </div>
      <button type="button" class="close" aria-label="Fechar editor" title="Fechar" @click="emit('close')"><AppIcon name="x" :size="18" /></button>
    </header>

    <div class="stack">
      <AdminField label="Nome" required :error="error('name')">
        <AdminInput :model-value="step.name" :maxlength="80" placeholder="Ex.: Deixar apelativo" @update:model-value="onName(String($event ?? ''))" />
      </AdminField>

      <AdminField
        v-if="!isApproval"
        label="Agente"
        :hint="kindNeedsAgent(step.kind, kinds) ? 'Obrigatório nesta etapa.' : 'Opcional nesta etapa: ela não usa o texto de um agente.'"
        :error="error('agent_id')"
      >
        <AdminSelect
          :model-value="step.agent_id"
          :options="agentOptions"
          placeholder="Sem agente"
          @update:model-value="patch({ agent_id: typeof $event === 'number' ? $event : null })"
        />
      </AdminField>

      <AdminField label="Instruções da etapa" hint="Somadas às instruções do agente, só nesta etapa." :error="error('instructions')">
        <AdminTextarea :model-value="step.instructions" :rows="4" placeholder="Ex.: deixe o texto mais apelativo, sem exagerar." @update:model-value="patch({ instructions: $event })" />
      </AdminField>

      <div v-if="hasModelSection" class="config" data-testid="model-section">
        <p class="section-title">Modelo e esforço</p>
        <div class="grid">
          <AdminField label="Modelo" :error="error('config.model')">
            <AdminSelect :model-value="String(step.config.model ?? '')" :options="modelOptions" name="step-model" @update:model-value="setOverride('model', $event)" />
          </AdminField>
          <AdminField label="Esforço" :error="error('config.effort')">
            <AdminSelect :model-value="String(step.config.effort ?? '')" :options="effortOptions" name="step-effort" @update:model-value="setOverride('effort', $event)" />
          </AdminField>
        </div>
        <p class="hint">Modelos menores custam menos; teste a qualidade antes de trocar o redator.</p>
        <NuxtLink v-if="stepAgent" :to="`/admin/agentes/${stepAgent.id}`" target="_blank" rel="noopener" class="agent-link">Editar agente ↗</NuxtLink>
      </div>

      <div v-if="estimate" class="estimate" data-testid="step-estimate">
        <strong>{{ stepCostLabel(estimate) }}</strong>
        <span>por execução</span>
        <span v-if="estimate.basis === 'default'" class="tag">estimativa padrão</span>
        <span v-if="estimate.repeats.max > 1" class="note">até {{ estimate.repeats.max }} passagens</span>
      </div>

      <div v-if="meta || isApproval" class="config">
        <p class="section-title">Configuração</p>
        <div class="grid">
          <template v-if="isApproval">
            <AdminField
              label="Prazo (horas)"
              hint="Vazio ou Sem prazo: espera indefinidamente. Entre 1 e 720 horas."
              :error="error('config.timeout_hours')"
            >
              <div class="timeout-field">
                <AdminInput
                  :model-value="timeoutHours"
                  type="number"
                  :placeholder="noDeadline ? 'Sem prazo' : 'Ex.: 48'"
                  @update:model-value="setTimeoutField"
                />
                <label class="check" :for="timeoutId">
                  <input :id="timeoutId" type="checkbox" :checked="noDeadline" @change="setNoDeadline(($event.target as HTMLInputElement).checked)">
                  Sem prazo
                </label>
              </div>
            </AdminField>
            <AdminField label="Ao expirar" :error="error('config.on_timeout')">
              <AdminSelect
                :model-value="approvalOnTimeout(step.config)"
                :options="APPROVAL_ON_TIMEOUT_OPTIONS"
                @update:model-value="setConfig('on_timeout', $event ?? 'review')"
              />
            </AdminField>
          </template>
          <AdminField
            v-for="field in configFields"
            :key="field.name"
            :label="field.name === 'max_visits' ? 'Limite de voltas' : field.label"
            :hint="field.name === 'max_visits' ? MAX_VISITS_HINT : undefined"
            :error="error(`config.${field.name}`)"
          >
            <AdminSelect
              v-if="field.type === 'enum'"
              :model-value="String(step.config[field.name] ?? field.default ?? '')"
              :options="(field.options ?? []).map((o) => ({ value: o, label: o }))"
              @update:model-value="setConfig(field.name, $event)"
            />
            <AdminInput
              v-else-if="field.type === 'int'"
              :model-value="(step.config[field.name] as number | null | undefined) ?? (field.default as number | undefined) ?? null"
              type="number"
              @update:model-value="setConfig(field.name, $event)"
            />
            <AdminInput
              v-else
              :model-value="String(step.config[field.name] ?? field.default ?? '')"
              @update:model-value="setConfig(field.name, $event)"
            />
          </AdminField>
          <AdminField v-if="isImage" label="Qualidade" :error="error('config.quality')">
            <AdminSelect :model-value="String(step.config.quality ?? 'medium')" :options="IMAGE_QUALITY_OPTIONS" name="step-quality" @update:model-value="setConfig('quality', $event ?? 'medium')" />
          </AdminField>
          <AdminField v-if="!isApproval && !hasMaxVisitsField" label="Limite de voltas" :hint="MAX_VISITS_HINT" :error="error('config.max_visits')">
            <AdminInput
              :model-value="Number(step.config.max_visits ?? 3)"
              type="number"
              @update:model-value="setConfig('max_visits', $event === null ? 3 : $event)"
            />
          </AdminField>
        </div>
      </div>

      <div class="conditions">
        <div class="cond-head">
          <p class="section-title">Condições</p>
          <div class="cond-actions">
            <button type="button" class="btn btn-ghost btn-sm" @click="addCondition"><AppIcon name="plus" :size="14" /> Condição</button>
            <button type="button" class="btn btn-ghost btn-sm" :disabled="step.transitions.some((t) => !t.when)" @click="addElse">Senão</button>
          </div>
        </div>
        <p class="hint">Vale a primeira condição atendida. Se nenhuma valer, o fluxo segue para a próxima etapa.</p>

        <p v-if="error('transitions')" class="err" role="alert">{{ error('transitions') }}</p>
        <div v-if="!step.transitions.length" class="no-cond">Sem condições: segue em sequência.</div>

        <div v-for="(t, ti) in step.transitions" :key="ti" class="cond">
          <p v-if="step.transitions.slice(0, ti).some(rule => !rule.when)" class="err">O fluxo ignora condições após “Senão”.</p>
          <div class="cond-row">
            <AdminField label="Variável">
              <AdminSelect :model-value="t.when ? t.when.var : '__else__'" :options="varOptions" @update:model-value="setVar(ti, $event)" />
            </AdminField>
            <AdminField v-if="t.when" label="Operador">
              <AdminSelect :model-value="t.when.op" :options="opOptions" @update:model-value="setOp(ti, $event)" />
            </AdminField>
            <AdminField v-if="t.when" label="Valor">
              <AdminSelect v-if="isBoolVar(t.when.var)" :model-value="boolValue(ti)" :options="[{ value: 'true', label: 'Sim' }, { value: 'false', label: 'Não' }]" @update:model-value="setValue(ti, $event)" />
              <AdminInput v-else :model-value="(t.when.value as number)" type="number" @update:model-value="setValue(ti, $event)" />
            </AdminField>
            <AdminField label="Destino">
              <AdminSelect :model-value="t.goto" :options="destinationOptions" @update:model-value="setGoTo(ti, $event)" />
            </AdminField>
            <button type="button" class="btn btn-ghost btn-sm remove" :aria-label="`Remover condição ${ti + 1}`" @click="removeTransition(ti)">
              <AppIcon name="trash" :size="14" />
            </button>
          </div>
          <p v-if="error(`transitions.${ti}`)" class="err" role="alert">{{ error(`transitions.${ti}`) }}</p>
        </div>
      </div>

      <details :key="index" :open="!!error('key')">
        <summary>Chave da etapa</summary>
        <AdminField
          label="Chave"
          hint="A chave acompanha o nome até você editá-la."
          :error="error('key')"
        >
          <AdminInput :model-value="step.key" :maxlength="40" name="step-key" @update:model-value="onKey(String($event ?? ''))" />
        </AdminField>
      </details>
    </div>
  </section>
</template>

<style scoped>
.editor { display: flex; flex-direction: column; gap: 16px; min-width: 0; padding: 18px; border: 1px solid var(--line); border-radius: var(--radius); background: var(--white); }
.head { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; }
.titles { min-width: 0; }
.eyebrow { font-size: 11px; font-weight: 700; letter-spacing: 0.06em; text-transform: uppercase; color: var(--muted); }
h2 { margin-top: 2px; font-size: 18px; font-weight: 650; letter-spacing: -0.02em; overflow-wrap: anywhere; }
.close { display: inline-flex; padding: 8px; border: 1px solid var(--line); border-radius: 8px; background: var(--white); color: var(--ink); }
.close:hover { border-color: var(--green); }
.stack { display: grid; gap: 16px; min-width: 0; }
.stack > * { min-width: 0; }
summary { font-size: 13px; font-weight: 650; cursor: pointer; }
details[open] summary { margin-bottom: 10px; }
.section-title { font-size: 13px; font-weight: 700; color: var(--ink); }
.config { display: grid; gap: 10px; padding-top: 12px; border-top: 1px solid var(--line); }
.grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(160px, 1fr)); gap: 12px; }
.agent-link { justify-self: start; font-size: 13px; font-weight: 600; color: var(--forest); text-decoration: underline; }
.estimate { display: flex; flex-wrap: wrap; align-items: baseline; gap: 4px 8px; padding: 10px 12px; border-radius: 8px; background: var(--mint); color: var(--forest); font-size: 13px; }
.estimate strong { font-size: 15px; }
.tag { padding: 1px 8px; border-radius: 999px; background: var(--white); font-size: 12px; font-weight: 600; }
.note { color: var(--muted); }
.timeout-field { display: grid; gap: 8px; min-width: 0; }
.check { display: inline-flex; align-items: center; gap: 6px; font-size: 13px; color: var(--ink); cursor: pointer; }
.check input { width: 16px; height: 16px; accent-color: var(--forest); }
.conditions { display: grid; gap: 10px; padding-top: 12px; border-top: 1px solid var(--line); }
.cond-head { display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap; }
.cond-actions { display: flex; gap: 6px; flex-wrap: wrap; }
.hint { margin: 0; font-size: 12.5px; color: var(--muted); }
.no-cond { padding: 10px 12px; border-radius: 8px; background: #f6f7f5; color: var(--muted); font-size: 13px; }
.cond { padding: 10px; border: 1px solid var(--line); border-radius: 8px; background: #fafaf8; }
.cond-row { display: grid; grid-template-columns: repeat(auto-fit, minmax(126px, 1fr)); gap: 10px; align-items: end; }
.remove { color: var(--a-danger); align-self: end; }
.err { margin: 6px 0 0; font-size: 12.5px; font-weight: 600; color: var(--a-danger); }
@media (max-width: 560px) {
  .editor { padding: 14px; }
  .cond-row { grid-template-columns: minmax(0, 1fr); }
  .remove { justify-self: start; }
}
</style>
