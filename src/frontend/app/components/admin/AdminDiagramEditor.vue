<script setup lang="ts">
import {
  addFlowNode, countItems, describeDiagram, findMermaidFences, forbiddenWordUsed, linkInSequence, longLabels,
  MAX_DIAGRAM_ITEMS, MAX_LABEL_WORDS, mindAddChild, mindAddSibling, mindFlatten, mindIndent, mindMove, mindOutdent, mindRemove,
  moveItem, parseDiagram, removeFlowNode, replaceMermaidFence, serializeDiagram,
  type DiagramModel, type FlowShape, type MermaidFence, type MindPath,
} from '~/utils/mermaid-model'

/**
 * Editor visual de diagramas Mermaid ("Editor de etapas"). Abre num modal, deixa escolher um
 * diagrama do texto, edita por formulário (ou pelo código) com prévia igual à do blog e, ao
 * aplicar, devolve o markdown com SÓ aquele bloco trocado (`apply`).
 */
const props = defineProps<{ open: boolean; markdown: string }>()
const emit = defineEmits<{ 'update:open': [open: boolean]; apply: [markdown: string] }>()

const fences = ref<MermaidFence[]>([])
const picked = ref<number | null>(null)
const code = ref('')
const model = ref<DiagramModel | null>(null)
const mode = ref<'form' | 'code'>('form')
const notice = ref('')
const problem = ref('')
const previewCode = ref('')
const uid = useId()

const summaries = computed(() => fences.value.map((f) => describeDiagram(f.code)))

watch(
  () => props.open,
  (open) => {
    if (!open) return
    fences.value = findMermaidFences(props.markdown)
    problem.value = ''
    if (fences.value.length === 1) pick(0)
    else {
      picked.value = null
      model.value = null
    }
  },
  { immediate: true },
)

function pick(i: number) {
  const fence = fences.value[i]
  if (!fence) return
  picked.value = i
  code.value = fence.code
  problem.value = ''
  const parsed = parseDiagram(fence.code)
  if (parsed.ok) {
    fresh = true
    model.value = parsed.model
    mode.value = 'form'
    notice.value = ''
  } else {
    fresh = false
    model.value = null
    mode.value = 'code'
    notice.value = 'Este diagrama usa recursos avançados; edite pelo código.'
  }
}

// Cada edição do formulário reescreve o código; sem edição, o código original fica intocado.
let fresh = false
watch(model, (m) => {
  if (fresh) {
    fresh = false
    return
  }
  if (m && mode.value === 'form') code.value = serializeDiagram(m)
}, { deep: true })

function showCode() {
  mode.value = 'code'
}
function showForm() {
  const parsed = parseDiagram(code.value)
  if (!parsed.ok) {
    notice.value = 'Este diagrama usa recursos avançados; edite pelo código.'
    return
  }
  notice.value = ''
  fresh = true
  model.value = parsed.model
  mode.value = 'form'
}

let timer: ReturnType<typeof setTimeout> | undefined
watch(code, (c) => {
  clearTimeout(timer)
  timer = setTimeout(() => { previewCode.value = c }, 250)
}, { immediate: true })
onBeforeUnmount(() => clearTimeout(timer))

const previewHtml = computed(() => (picked.value === null || !previewCode.value.trim() ? '' : renderArticle(`\`\`\`mermaid\n${previewCode.value}\n\`\`\``).html))

const count = computed(() => countItems(code.value))
const atCap = computed(() => count.value >= MAX_DIAGRAM_ITEMS)
const overCap = computed(() => count.value > MAX_DIAGRAM_ITEMS)
const longOnes = computed(() => (model.value && mode.value === 'form' ? longLabels(model.value) : []))
const badWord = computed(() => (model.value && mode.value === 'form' ? forbiddenWordUsed(model.value) : /click|href/i.test(code.value)))
const invalidPie = computed(() => model.value?.type === 'pie' && model.value.slices.some((s) => !(Number(s.value) > 0)))

function close() { emit('update:open', false) }
function confirm() {
  if (picked.value === null) return close()
  if (mode.value === 'form' && invalidPie.value) {
    problem.value = 'Todas as fatias precisam de um valor maior que 0.'
    return
  }
  if (!code.value.trim()) {
    problem.value = 'O diagrama está vazio.'
    return
  }
  emit('apply', replaceMermaidFence(props.markdown, picked.value, code.value))
  close()
}

// ---------- Ajudas do formulário ----------

const SHAPES: { value: FlowShape; label: string }[] = [
  { value: 'rect', label: 'Retângulo' },
  { value: 'round', label: 'Arredondado' },
  { value: 'diamond', label: 'Decisão (losango)' },
]
const flow = computed(() => (model.value?.type === 'flowchart' ? model.value : null))
const mind = computed(() => (model.value?.type === 'mindmap' ? model.value : null))
const timeline = computed(() => (model.value?.type === 'timeline' ? model.value : null))
const pie = computed(() => (model.value?.type === 'pie' ? model.value : null))
const mindRows = computed(() => (mind.value ? mindFlatten(mind.value.root) : []))

function addEdge() {
  const f = flow.value
  if (!f || f.nodes.length < 2) return
  f.edges.push({ from: f.nodes[0]!.id, to: f.nodes[1]!.id, label: '', dashed: false })
}
const nodeName = (id: string) => flow.value?.nodes.find((n) => n.id === id)?.label || id
const pathKey = (p: MindPath) => `m-${p.join('-')}`
</script>

<template>
  <AdminConfirmDialog
    :open="open"
    title="Editar diagramas"
    xwide
    :confirm-label="picked === null ? 'Fechar' : 'Aplicar'"
    @update:open="emit('update:open', $event)"
    @confirm="confirm"
  >
    <div v-if="open" class="de">
      <p v-if="!fences.length" class="muted">Nenhum diagrama no texto.</p>

      <template v-else-if="picked === null">
        <p class="muted">Escolha o diagrama que quer editar.</p>
        <ul class="list">
          <li v-for="(s, i) in summaries" :key="i">
            <button type="button" class="pick" :data-diagram="i" @click="pick(i)">
              <strong>{{ i + 1 }}. {{ s.type }}</strong>
              <span>{{ s.labels.join(' · ') || 'sem rótulos' }}</span>
            </button>
          </li>
        </ul>
      </template>

      <template v-else>
        <div class="top">
          <button v-if="fences.length > 1" type="button" class="btn btn-ghost btn-sm" @click="picked = null">← Outros diagramas</button>
          <div class="seg" role="group" aria-label="Modo de edição">
            <button type="button" :aria-pressed="mode === 'form'" @click="showForm">Formulário</button>
            <button type="button" :aria-pressed="mode === 'code'" @click="showCode">Código</button>
          </div>
          <p class="count" :class="{ warn: atCap }" aria-live="polite" data-testid="diagram-count">{{ count }}/{{ MAX_DIAGRAM_ITEMS }} itens</p>
        </div>

        <p v-if="notice" class="note" role="status" data-testid="diagram-notice">{{ notice }}</p>
        <p v-if="overCap" class="note warn" role="status">Acima de {{ MAX_DIAGRAM_ITEMS }} itens: o validador remove o diagrama ao gerar. Corte itens.</p>
        <p v-else-if="atCap && mode === 'form'" class="note" role="status">Limite de {{ MAX_DIAGRAM_ITEMS }} itens atingido.</p>
        <p v-if="longOnes.length" class="note" role="status">{{ longOnes.length }} rótulo(s) com mais de {{ MAX_LABEL_WORDS }} palavras. Prefira rótulos curtos.</p>
        <p v-if="badWord" class="note warn" role="status">Evite as palavras “click” e “href” nos rótulos: o validador recusa o diagrama.</p>
        <p v-if="problem" class="note warn" role="alert">{{ problem }}</p>

        <div class="cols">
          <div class="form">
            <!-- Código -->
            <div v-if="mode === 'code'" class="field">
              <label :for="`${uid}-code`">Código do diagrama</label>
              <textarea :id="`${uid}-code`" v-model="code" class="a-control code" rows="14" spellcheck="false" />
            </div>

            <!-- Fluxograma -->
            <template v-else-if="flow">
              <div class="field">
                <label :for="`${uid}-dir`">Direção</label>
                <select :id="`${uid}-dir`" v-model="flow.direction" class="a-control">
                  <option value="TD">Vertical (de cima para baixo)</option>
                  <option value="LR">Horizontal (da esquerda para a direita)</option>
                </select>
              </div>

              <h3>Caixas</h3>
              <ul class="rows">
                <li v-for="(n, i) in flow.nodes" :key="n.id" class="row" data-testid="flow-node">
                  <input v-model="n.label" class="a-control grow" :aria-label="`Texto da caixa ${i + 1}`" maxlength="80">
                  <select v-model="n.shape" class="a-control shape" :aria-label="`Forma da caixa ${i + 1}`">
                    <option v-for="s in SHAPES" :key="s.value" :value="s.value">{{ s.label }}</option>
                  </select>
                  <span class="btns">
                    <button type="button" class="ico" :disabled="i === 0" :aria-label="`Subir caixa ${i + 1}`" @click="moveItem(flow.nodes, i, -1)">↑</button>
                    <button type="button" class="ico" :disabled="i === flow.nodes.length - 1" :aria-label="`Descer caixa ${i + 1}`" @click="moveItem(flow.nodes, i, 1)">↓</button>
                    <button type="button" class="ico" :disabled="flow.nodes.length <= 1" :aria-label="`Remover caixa ${i + 1}`" @click="removeFlowNode(flow, n.id)">×</button>
                  </span>
                </li>
              </ul>
              <div class="actions">
                <button type="button" class="btn btn-ghost btn-sm" :disabled="atCap" @click="addFlowNode(flow)">+ Adicionar caixa</button>
                <button type="button" class="btn btn-ghost btn-sm" :disabled="flow.nodes.length < 2" @click="linkInSequence(flow)">Ligar em sequência</button>
              </div>

              <h3>Ligações</h3>
              <p v-if="!flow.edges.length" class="muted">Sem ligações.</p>
              <ul class="rows">
                <li v-for="(e, i) in flow.edges" :key="i" class="row" data-testid="flow-edge">
                  <select v-model="e.from" class="a-control half" :aria-label="`De (ligação ${i + 1})`">
                    <option v-for="n in flow.nodes" :key="n.id" :value="n.id">{{ nodeName(n.id) }}</option>
                  </select>
                  <span aria-hidden="true">→</span>
                  <select v-model="e.to" class="a-control half" :aria-label="`Para (ligação ${i + 1})`">
                    <option v-for="n in flow.nodes" :key="n.id" :value="n.id">{{ nodeName(n.id) }}</option>
                  </select>
                  <input v-model="e.label" class="a-control grow" placeholder="Rótulo (opcional)" :aria-label="`Rótulo da ligação ${i + 1}`" maxlength="40">
                  <label class="check"><input v-model="e.dashed" type="checkbox"> Tracejada</label>
                  <button type="button" class="ico" :aria-label="`Remover ligação ${i + 1}`" @click="flow.edges.splice(i, 1)">×</button>
                </li>
              </ul>
              <div class="actions">
                <button type="button" class="btn btn-ghost btn-sm" :disabled="flow.nodes.length < 2" @click="addEdge">+ Adicionar ligação</button>
              </div>
            </template>

            <!-- Mapa mental -->
            <template v-else-if="mind">
              <ul class="rows">
                <li v-for="r in mindRows" :key="pathKey(r.path)" class="row mrow" :style="{ paddingLeft: `${Math.min(r.depth, 5) * 14}px` }" data-testid="mind-node">
                  <input v-model="r.node.text" class="a-control grow" :aria-label="r.depth ? `Item ${r.path.map((x) => x + 1).join('.')}` : 'Tema central'" maxlength="80">
                  <span class="btns">
                    <button type="button" class="ico" :disabled="atCap" aria-label="Adicionar filho" title="Adicionar filho" @click="mindAddChild(mind.root, r.path)">+↳</button>
                    <button v-if="r.depth" type="button" class="ico" :disabled="atCap" aria-label="Adicionar irmão" title="Adicionar irmão" @click="mindAddSibling(mind.root, r.path)">+↓</button>
                    <button v-if="r.depth" type="button" class="ico" aria-label="Subir" title="Subir" @click="mindMove(mind.root, r.path, -1)">↑</button>
                    <button v-if="r.depth" type="button" class="ico" aria-label="Descer" title="Descer" @click="mindMove(mind.root, r.path, 1)">↓</button>
                    <button v-if="r.depth" type="button" class="ico" aria-label="Recuar (vira filho do item acima)" title="Recuar" @click="mindIndent(mind.root, r.path)">→</button>
                    <button v-if="r.depth > 1" type="button" class="ico" aria-label="Avançar (sobe um nível)" title="Avançar" @click="mindOutdent(mind.root, r.path)">←</button>
                    <button v-if="r.depth" type="button" class="ico" aria-label="Remover" title="Remover" @click="mindRemove(mind.root, r.path)">×</button>
                  </span>
                </li>
              </ul>
            </template>

            <!-- Linha do tempo -->
            <template v-else-if="timeline">
              <div class="field">
                <label :for="`${uid}-tt`">Título (opcional)</label>
                <input :id="`${uid}-tt`" v-model="timeline.title" class="a-control" maxlength="80">
              </div>
              <ul class="rows">
                <li v-for="(p, i) in timeline.periods" :key="i" class="period" data-testid="timeline-period">
                  <div class="row">
                    <input v-model="p.period" class="a-control grow" :aria-label="`Período ${i + 1}`" placeholder="Período" maxlength="40">
                    <span class="btns">
                      <button type="button" class="ico" :disabled="i === 0" :aria-label="`Subir período ${i + 1}`" @click="moveItem(timeline.periods, i, -1)">↑</button>
                      <button type="button" class="ico" :disabled="i === timeline.periods.length - 1" :aria-label="`Descer período ${i + 1}`" @click="moveItem(timeline.periods, i, 1)">↓</button>
                      <button type="button" class="ico" :disabled="timeline.periods.length <= 1" :aria-label="`Remover período ${i + 1}`" @click="timeline.periods.splice(i, 1)">×</button>
                    </span>
                  </div>
                  <div v-for="(_, j) in p.events" :key="j" class="row ev">
                    <input v-model="p.events[j]" class="a-control grow" :aria-label="`Evento ${j + 1} do período ${i + 1}`" maxlength="80">
                    <button type="button" class="ico" :disabled="p.events.length <= 1" :aria-label="`Remover evento ${j + 1} do período ${i + 1}`" @click="p.events.splice(j, 1)">×</button>
                  </div>
                  <button type="button" class="btn btn-ghost btn-sm add-ev" @click="p.events.push('Novo evento')">+ Evento</button>
                </li>
              </ul>
              <div class="actions">
                <button type="button" class="btn btn-ghost btn-sm" :disabled="atCap" @click="timeline.periods.push({ period: 'Novo período', events: ['Novo evento'] })">+ Adicionar período</button>
              </div>
            </template>

            <!-- Pizza -->
            <template v-else-if="pie">
              <div class="field">
                <label :for="`${uid}-pt`">Título (opcional)</label>
                <input :id="`${uid}-pt`" v-model="pie.title" class="a-control" maxlength="80">
              </div>
              <ul class="rows">
                <li v-for="(s, i) in pie.slices" :key="i" class="row" data-testid="pie-slice">
                  <input v-model="s.label" class="a-control grow" :aria-label="`Rótulo da fatia ${i + 1}`" maxlength="60">
                  <input v-model.number="s.value" type="number" min="0" step="any" class="a-control num" :aria-label="`Valor da fatia ${i + 1}`" :aria-invalid="!(Number(s.value) > 0)">
                  <span class="btns">
                    <button type="button" class="ico" :disabled="i === 0" :aria-label="`Subir fatia ${i + 1}`" @click="moveItem(pie.slices, i, -1)">↑</button>
                    <button type="button" class="ico" :disabled="i === pie.slices.length - 1" :aria-label="`Descer fatia ${i + 1}`" @click="moveItem(pie.slices, i, 1)">↓</button>
                    <button type="button" class="ico" :disabled="pie.slices.length <= 1" :aria-label="`Remover fatia ${i + 1}`" @click="pie.slices.splice(i, 1)">×</button>
                  </span>
                </li>
              </ul>
              <div class="actions">
                <button type="button" class="btn btn-ghost btn-sm" :disabled="atCap" @click="pie.slices.push({ label: 'Nova fatia', value: 10 })">+ Adicionar fatia</button>
              </div>
            </template>
          </div>

          <div class="prev" aria-label="Prévia do diagrama">
            <p class="prev-title">Prévia</p>
            <ArticleBody v-if="previewHtml" :html="previewHtml" />
            <p v-else class="muted">Nada para mostrar.</p>
            <p class="muted small">Se o desenho não aparecer, o código tem erro de sintaxe.</p>
          </div>
        </div>
      </template>
    </div>
  </AdminConfirmDialog>
</template>

<style scoped>
.de { display: grid; gap: 12px; min-width: 0; color: var(--ink); }
.muted { margin: 0; color: var(--muted); font-size: 13.5px; }
.small { font-size: 12.5px; }
.list { display: grid; gap: 8px; margin: 0; padding: 0; list-style: none; }
.pick { display: grid; gap: 2px; width: 100%; padding: 10px 14px; border: 1px solid #c9d0ca; border-radius: 8px; background: var(--white); text-align: left; font-size: 14px; overflow-wrap: anywhere; }
.pick:hover { background: #f0f2ef; }
.pick:focus-visible, .ico:focus-visible, .seg button:focus-visible { outline: 3px solid var(--green); outline-offset: 1px; }
.pick span { color: var(--muted); font-size: 13px; }
.top { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; }
.seg { display: inline-flex; padding: 3px; border-radius: 10px; background: #e9ece8; }
.seg button { padding: 6px 14px; border: 0; border-radius: 8px; background: transparent; font-size: 13.5px; font-weight: 600; color: var(--muted); }
.seg button[aria-pressed='true'] { background: var(--white); color: var(--ink); box-shadow: 0 1px 2px rgba(0, 0, 0, 0.12); }
.count { margin: 0 0 0 auto; font-size: 13px; font-weight: 700; font-variant-numeric: tabular-nums; }
.count.warn { color: var(--a-danger); }
.note { margin: 0; padding: 8px 12px; border-radius: 8px; background: #f6f7f5; font-size: 13px; overflow-wrap: anywhere; }
.note.warn { background: #fdeceb; color: var(--a-danger); }
.cols { display: grid; gap: 16px; min-width: 0; }
@media (min-width: 860px) { .cols { grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); align-items: start; } }
.form { display: grid; gap: 10px; min-width: 0; }
.form h3 { margin: 6px 0 0; font-size: 14px; font-weight: 650; }
.field { display: grid; gap: 4px; }
.field label { font-size: 13px; font-weight: 600; }
.code { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 13px; line-height: 1.5; resize: vertical; }
.rows { display: grid; gap: 8px; margin: 0; padding: 0; list-style: none; }
.row { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; min-width: 0; }
.grow { flex: 3 1 150px; min-width: 0; }
.half { flex: 1 1 110px; min-width: 0; }
.shape { flex: 0 0 122px; min-width: 0; }
.num { flex: 0 1 110px; min-width: 0; }
.btns { display: inline-flex; gap: 4px; flex-wrap: wrap; }
.ico { min-width: 34px; height: 34px; padding: 0 6px; border: 1px solid #c9d0ca; border-radius: 8px; background: var(--white); color: var(--ink); font-size: 14px; font-weight: 700; }
.ico:hover:not(:disabled) { background: #f0f2ef; }
.ico:disabled { opacity: 0.4; cursor: not-allowed; }
.check { display: inline-flex; align-items: center; gap: 4px; font-size: 13px; }
.actions { display: flex; flex-wrap: wrap; gap: 8px; }
.period { display: grid; gap: 6px; padding: 10px; border: 1px solid var(--line); border-radius: 8px; }
.ev { padding-left: 16px; }
.add-ev { justify-self: start; }
.prev { min-width: 0; padding: 12px; border: 1px solid var(--line); border-radius: var(--a-radius); background: var(--white); overflow-x: auto; }
.prev-title { margin: 0 0 6px; font-size: 12.5px; font-weight: 700; color: var(--muted); text-transform: uppercase; letter-spacing: 0.04em; }
</style>
