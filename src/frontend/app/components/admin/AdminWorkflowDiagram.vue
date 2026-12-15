<script setup lang="ts">
/**
 * Trilha visual do fluxo: cartões ligados por conectores, ramos de condição e
 * setas de volta. Em `mode="edit"` mostra as ações (adicionar, subir, descer,
 * duplicar, excluir); em `mode="read"` mostra o status de cada etapa quando
 * `stepRuns` é informado (tela de execução).
 */
import type { Agent } from '~~/shared/types/agents'
import type { WorkflowStepEstimate, WorkflowStepKind, WorkflowStepRun } from '~~/shared/types/workflows'
import {
  agentSummary, configSummary, diagramStepStatus, flowBranches, kindIcon,
  edgeId, latestStepRun, stepCostLabel, STEP_STATUS_LABEL, visitsLabel, type DiagramHighlight, type DiagramStep,
} from '~/utils/workflows'

const props = withDefaults(
  defineProps<{
    steps: DiagramStep[]
    kinds?: WorkflowStepKind[]
    agents?: Agent[]
    mode?: 'edit' | 'read'
    selectedKey?: string | null
    currentStep?: string | null
    runStatus?: string
    stepRuns?: Record<string, WorkflowStepRun[]>
    /** Índice da etapa -> campo -> mensagem. */
    errors?: Record<number, Record<string, string>>
    /** `step_key` -> problema vindo de `workflow.problems`. */
    problems?: Record<string, string>
    /** Resultado de simulação: etapas visitadas e setas percorridas; o resto esmaece. */
    highlight?: DiagramHighlight | null
    /** Custo estimado por `key` da etapa (editor). */
    estimates?: Record<string, WorkflowStepEstimate>
  }>(),
  { mode: 'edit', kinds: () => [], agents: () => [], selectedKey: null, currentStep: null, runStatus: '', stepRuns: () => ({}), errors: () => ({}), problems: () => ({}), highlight: null, estimates: () => ({}) },
)

const emit = defineEmits<{
  select: [key: string]
  add: [index: number]
  move: [index: number, direction: -1 | 1]
  duplicate: [key: string]
  remove: [key: string]
}>()

// A linha central só existe quando a execução pode seguir para o próximo cartão.
const routes = computed(() => {
  const explicit = flowBranches(props.steps)
  return props.steps.map((step, i) => {
    const branches = explicit.filter(b => b.fromIndex === i)
    const otherwise = step.transitions?.findIndex(t => !t.when) ?? -1
    if (otherwise >= 0) branches.splice(otherwise + 1)
    const fallback = step.kind !== 'publish' && otherwise < 0
    const next = props.steps[i + 1]
    if (branches.length && fallback) {
      branches.push({
        fromIndex: i, fromKey: step.key, loop: false,
        toIndex: next ? i + 1 : null, toKey: next?.key ?? 'end',
        label: `senão → ${next?.name ?? 'Fim'}`,
      })
    }
    return { branches, connected: !!next && (fallback || branches.some(b => b.toIndex === i + 1)) }
  })
})

const canvas = ref<HTMLElement>()
const paths = ref<{ d: string; loop: boolean; hit: boolean }[]>([])
let observer: ResizeObserver | undefined

// Os ramos saem da condição e chegam ao cartão real, mesmo após reordenação
// ou abertura do editor inline. As voltas ficam à direita e os saltos à esquerda.
function drawRoutes() {
  if (!canvas.value) return
  const bounds = canvas.value.getBoundingClientRect()
  const nodes = canvas.value.querySelectorAll<HTMLElement>('.node')
  const lines: typeof paths.value = []
  routes.value.forEach(({ branches }, i) => {
    const labels = nodes[i]?.querySelectorAll('.branch')
    branches.forEach(({ toIndex, loop, fromKey, toKey }, b) => {
      if (toIndex === null || toIndex === i + 1) return
      const label = labels?.[b]?.getBoundingClientRect()
      const target = nodes[toIndex]?.querySelector('.card')?.getBoundingClientRect()
      if (!label || !target) return
      const dir = loop ? 1 : -1
      const x = (loop ? target.right : target.left) - bounds.left
      const start = label.top + label.height / 2 - bounds.top
      const end = target.top + target.height / 2 - bounds.top
      const space = loop ? bounds.right - target.right : target.left - bounds.left
      const lane = x + dir * Math.min(space - 4, 28 + 10 * lines.length)
      const turn = loop ? -7 : 7
      const d = `M ${x} ${start} H ${lane - dir * 7} q ${dir * 7} 0 ${dir * 7} ${turn}
        V ${end - turn} q 0 ${turn} ${-dir * 7} ${turn} H ${x + dir * 2}
        m ${dir * 5} -4 l ${-dir * 5} 4 l ${dir * 5} 4`
      lines.push({ d, loop, hit: edgeTaken(fromKey, toKey) })
    })
  })
  paths.value = lines
}

function observeLayout() {
  observer?.disconnect()
  if (!canvas.value) return
  observer?.observe(canvas.value)
  canvas.value.querySelectorAll('.block, .node, .branch, .card').forEach(el => observer?.observe(el))
  drawRoutes()
}
onMounted(() => {
  if (typeof ResizeObserver !== 'undefined') observer = new ResizeObserver(drawRoutes)
  observeLayout()
})
watch(routes, observeLayout, { flush: 'post' })
watch(() => props.highlight, drawRoutes, { flush: 'post' })
onBeforeUnmount(() => observer?.disconnect())

const agentLine = (step: DiagramStep): string => {
  if (step.kind === 'image' || step.kind === 'publish' || step.kind === 'approval') return agentSummary(step)
  if (step.agent) return step.agent.name || agentSummary(step)
  const agent = step.agent_id ? props.agents.find((a) => a.id === step.agent_id) : null
  if (agent) return agent.name || agentSummary({ ...step, agent })
  return agentSummary(step)
}
const summary = (step: DiagramStep) => configSummary(step, props.kinds)
const statusOf = (step: DiagramStep) => {
  if (props.mode !== 'read' || !props.runStatus) return ''
  return diagramStepStatus(step.key, props.stepRuns[step.key], { runStatus: props.runStatus, currentStep: props.currentStep })
}
const iterations = (step: DiagramStep) => latestStepRun(props.stepRuns[step.key])?.iteration ?? 0
const stepErrors = (i: number) => Object.values(props.errors[i] ?? {})
const edgeTaken = (from: string, to: string) => !!props.highlight?.edges.includes(edgeId(from, to))
const visited = (step: DiagramStep) => props.highlight?.visits[step.key]
const isProblem = (step: DiagramStep) => !!props.problems[step.key]
</script>

<template>
  <div ref="canvas" class="flow" :class="{ routed: paths.length }">
    <svg class="links" aria-hidden="true">
      <path v-for="(path, i) in paths" :key="i" :d="path.d" :class="{ loop: path.loop, hit: path.hit, dim: highlight && !path.hit }" />
    </svg>
    <div v-if="!steps.length" class="empty">
      <AppIcon name="workflow" :size="36" />
      <strong>Como começa o fluxo?</strong>
      <button v-if="mode === 'edit'" type="button" class="btn" @click="emit('add', 0)">
        <AppIcon name="plus" :size="16" /> Adicionar a primeira etapa
      </button>
    </div>

    <div v-for="(step, i) in steps" :key="i" class="block" :data-step="step.key">
      <div
        class="node"
        :class="{ selected: selectedKey === step.key, visited: !!visited(step), dim: highlight && !visited(step) }"
        :data-visits="visitsLabel(visited(step)) || undefined"
      >
        <span v-if="visited(step)" class="visit-badge" :title="`Visitas: ${visitsLabel(visited(step))}`">{{ visitsLabel(visited(step)) }}</span>
        <button
          type="button"
          class="card"
          :class="{ invalid: stepErrors(i).length > 0 || isProblem(step) }"
          :data-key="step.key"
          :data-status="statusOf(step) || undefined"
          :aria-pressed="selectedKey === step.key"
          :aria-label="`Etapa ${i + 1}: ${step.name}, ${agentLine(step)} ${STEP_STATUS_LABEL[statusOf(step)] ?? ''}${estimates[step.key] ? `, custo ${stepCostLabel(estimates[step.key]!)}` : ''}`"
          :title="[step.name, step.key, summary(step)].filter(Boolean).join(' · ')"
          @click="emit('select', step.key)"
        >
          <span class="index">{{ i + 1 }}</span>
          <span class="kicon" :class="`k-${step.kind}`"><AppIcon :name="kindIcon(step.kind)" :size="18" /></span>
          <span class="body">
            <strong class="name">{{ step.name || 'Etapa sem nome' }}</strong>
            <span class="meta">{{ agentLine(step) }}<template v-if="step.kind === 'approval' && summary(step)"> · {{ summary(step) }}</template><b v-if="iterations(step) > 1"> · {{ iterations(step) }} voltas</b></span>
            <span v-if="estimates[step.key]" class="cost" :title="estimates[step.key]!.basis === 'default' ? 'Estimativa padrão: ainda sem histórico' : 'Média das últimas execuções'">{{ stepCostLabel(estimates[step.key]!) }}</span>
          </span>
          <AdminStatusBadge v-if="statusOf(step)" :status="statusOf(step)" :label="STEP_STATUS_LABEL[statusOf(step)]" />
          <AppIcon v-else name="chevron-right" :size="16" />
        </button>

        <div v-if="routes[i]?.branches.length" class="branches" aria-label="Condições da etapa">
          <button v-for="(branch, bi) in routes[i]?.branches" :key="bi" type="button"
            class="branch" :class="{ loop: branch.loop, missing: branch.toIndex === null && branch.toKey !== 'end', hit: edgeTaken(step.key, branch.toKey) }"
            :disabled="branch.toIndex === null" @click="emit('select', branch.toKey)">
            <AppIcon :name="branch.loop ? 'repeat' : branch.toKey === 'end' ? 'ban' : 'git-branch'" :size="14" />
            {{ branch.label }}
          </button>
        </div>
        <div v-if="mode === 'edit'" class="acts" v-show="selectedKey === step.key">
          <button type="button" class="act" :disabled="i === 0" :aria-label="`Subir ${step.name}`" title="Subir" @click="emit('move', i, -1)">
            <AppIcon name="arrow-up" :size="15" />
          </button>
          <button type="button" class="act" :disabled="i === steps.length - 1" :aria-label="`Descer ${step.name}`" title="Descer" @click="emit('move', i, 1)">
            <AppIcon name="arrow-down" :size="15" />
          </button>
          <button type="button" class="act" :aria-label="`Duplicar ${step.name}`" title="Duplicar" @click="emit('duplicate', step.key)">
            <AppIcon name="copy" :size="15" />
          </button>
          <button type="button" class="act danger" :aria-label="`Excluir ${step.name}`" title="Excluir" @click="emit('remove', step.key)">
            <AppIcon name="trash" :size="15" />
          </button>
        </div>
      </div>
      <div v-if="stepErrors(i).length || isProblem(step)" class="problems">
        <p v-for="message in stepErrors(i)" :key="message" class="problem" role="alert">{{ message }}</p>
        <p v-if="isProblem(step)" class="problem" role="alert">{{ problems[step.key] }}</p>
      </div>

      <!-- Conteúdo ligado ao cartão (editor/step output) entra aqui no mobile. -->
      <slot name="step-after" :step="step" :index="i" />

      <div v-if="i < steps.length - 1 || (mode === 'edit' && step.kind !== 'publish')" class="connector" :class="{ connected: routes[i]?.connected, hit: !!steps[i + 1] && edgeTaken(step.key, steps[i + 1]!.key) }">
        <button v-if="mode === 'edit'" type="button" class="add" :aria-label="`Adicionar etapa depois de ${step.name}`" title="Adicionar etapa aqui" @click="emit('add', i + 1)">
          <AppIcon name="plus" :size="14" />
        </button>
      </div>
    </div>
  </div>
</template>

<style scoped>
.flow {
  position: relative;
  padding: 22px 26px;
  background: radial-gradient(#d5dfd8 0.85px, transparent 1px) center / 16px 16px #f6f9f7;
  border-radius: var(--radius);
  container-type: inline-size;
  min-width: 0;
}
.links { position: absolute; inset: 0; width: 100%; height: 100%; pointer-events: none; fill: none; stroke: var(--forest); stroke-width: 1.8; stroke-linejoin: round; stroke-linecap: round; }
.links .loop { stroke: #8250b2; }
.links .hit { stroke-width: 3; }
.links .dim { opacity: 0.25; }
.node { position: relative; }
.node.dim { opacity: 0.4; }
.node.visited { border-color: var(--forest); box-shadow: 0 0 0 3px #28613633; }
.visit-badge { position: absolute; top: -9px; right: 10px; z-index: 1; min-width: 22px; padding: 1px 7px; border-radius: 999px; background: var(--forest); color: white; font-size: 12px; font-weight: 700; text-align: center; }
.branch.hit { outline: 2px solid var(--forest); outline-offset: -2px; }
.flow:has(.node.visited) .connector.connected:not(.hit) { opacity: 0.3; }
.connector.hit::before { width: 4px; }
.empty { display: grid; justify-items: center; gap: 16px; padding: 70px 0; color: var(--forest); text-align: center; }
.block { max-width: 354px; margin: auto; }
.node { scroll-margin-block: 16px 100px; background: var(--white); border: 1px solid #cdd8d0; border-radius: 12px; box-shadow: 0 2px 4px #1938200a; }
.node:hover { border-color: #85a38e; }
.node.selected { border-color: var(--forest); box-shadow: 0 0 0 3px #28613621; }
.node:has(.invalid) { border-color: var(--a-danger); }
.card { display: flex; align-items: center; gap: 10px; padding: 9px 12px; width: 100%; background: none; border: none; border-radius: inherit; font: inherit; text-align: left; color: var(--muted); }
.flow button:focus-visible { outline: 3px solid var(--green); outline-offset: 2px; }
.index { font-size: 12px; font-weight: 650; min-width: 14px; text-align: center; }
.kicon { display: inline-flex; align-items: center; justify-content: center; flex: 0 0 auto; width: 36px; height: 36px; border-radius: 10px; background: #eef0ed; color: #4a524c; }
.k-research { background: var(--a-info-bg); color: var(--a-info); }
.k-draft { background: #eceeea; color: #3c443e; }
.k-rewrite { background: #f3ecff; color: #5f3d99; }
.k-image { background: #fff0dc; color: #8a5310; }
.k-review { background: var(--mint); color: var(--forest); }
.k-approval { background: #e6f4f1; color: #0f6b5c; }
.k-publish { background: #dff0ff; color: #155e8c; }

.body { flex: 1; min-width: 0; display: grid; line-height: 1.35; overflow-wrap: anywhere; }
.name { font-size: 14px; color: var(--ink); }
.meta { font-size: 12px; }
.cost { justify-self: start; margin-top: 2px; padding: 0 8px; border-radius: 999px; background: var(--mint); color: var(--forest); font-size: 12px; font-weight: 650; }
.branches { display: grid; border-top: 1px solid var(--line); }
.branch { display: flex; align-items: center; gap: 8px; background: #edf7ef; color: var(--forest); padding: 7px 14px; border: 0; text-align: left; overflow-wrap: anywhere; line-height: 1.35; font-family: inherit; font-size: 12px; font-weight: 600; }
.branch:last-child { border-radius: 0 0 11px 11px; }
.branch.loop { background: #f5effc; color: #6c3b96; }
.branch:disabled { background: #f2f4f3; color: var(--muted); cursor: default; }
.branch.missing { color: var(--a-danger); }
.branch:enabled:hover { text-decoration: underline; }
.acts { display: flex; justify-content: center; gap: 8px; padding: 6px; border-top: 1px solid var(--line); }
.act { display: inline-flex; align-items: center; justify-content: center; width: 32px; height: 32px; border: 1px solid var(--line); border-radius: 8px; background: var(--white); color: var(--ink); }
.act:hover:not(:disabled) { border-color: var(--green); }
.act:disabled { opacity: 0.4; cursor: not-allowed; }
.act.danger { color: var(--a-danger); }
.problems { display: grid; gap: 4px; margin: 6px 0 0 12px; }
.problem { margin: 0; padding: 6px 10px; border-radius: 8px; background: var(--a-danger-bg); color: var(--a-danger); font-size: 13px; font-weight: 600; }

.connector { position: relative; display: grid; place-items: center; height: 32px; }
.connected::before, .connected::after { content: ''; position: absolute; background: #779784; }
.connected::before { width: 2px; height: 100%; }
.connected::after { bottom: 0; width: 10px; height: 6px; clip-path: polygon(0 0, 100% 0, 50% 100%); }
.add { position: relative; display: grid; place-items: center; width: 22px; height: 22px; margin-bottom: 4px; padding: 0; border-radius: 50%; border: 1px solid #aec2b4; background: white; color: var(--forest); }
.add:hover { color: white; background: var(--forest); }
@container (width < 300px) {
  .card { padding: 9px; gap: 7px; flex-wrap: wrap; }
  .body { min-width: 90px; }
  .index { display: none; }
}
@media (max-width: 560px) {
  .connector { height: 42px; }
  .add { width: 30px; height: 30px; }
  .flow { padding: 16px 10px; }
  .flow.routed { padding-inline: 20px; }
}
</style>
