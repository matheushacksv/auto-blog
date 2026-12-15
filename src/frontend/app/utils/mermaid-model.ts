/**
 * Modelo editável dos diagramas Mermaid dos artigos (contrato: docs/visuais-nos-artigos.md).
 * parse -> modelo -> serialize é determinístico. Só entra no formulário o que o modelo cobre;
 * o resto cai no editor de código (`parseDiagram` devolve `ok: false`).
 */

export const MAX_DIAGRAM_ITEMS = 12
export const MAX_LABEL_WORDS = 5

export type FlowShape = 'rect' | 'round' | 'diamond'
export type FlowDirection = 'TD' | 'LR'

export interface FlowNode { id: string; label: string; shape: FlowShape }
export interface FlowEdge { from: string; to: string; label: string; dashed: boolean }
export interface FlowModel { type: 'flowchart'; keyword: 'flowchart' | 'graph'; direction: FlowDirection; nodes: FlowNode[]; edges: FlowEdge[] }

export interface MindNode { text: string; children: MindNode[] }
export interface MindModel { type: 'mindmap'; root: MindNode }

export interface TimelinePeriod { period: string; events: string[] }
export interface TimelineModel { type: 'timeline'; title: string; periods: TimelinePeriod[] }

export interface PieSlice { label: string; value: number }
export interface PieModel { type: 'pie'; title: string; showData: boolean; slices: PieSlice[] }

export type DiagramModel = FlowModel | MindModel | TimelineModel | PieModel
export type DiagramType = DiagramModel['type']

export type ParseResult = { ok: true; model: DiagramModel } | { ok: false; reason: string }

export const TYPE_LABELS: Record<string, string> = {
  flowchart: 'Fluxograma',
  graph: 'Fluxograma',
  mindmap: 'Mapa mental',
  timeline: 'Linha do tempo',
  pie: 'Gráfico de pizza',
}

/** Mesmas palavras que o validador do backend recusa em qualquer ponto do bloco. */
const FORBIDDEN = /%%\{|click|<script|javascript:|href/i

// ---------- Escape ----------

/** Rótulos viram texto seguro: `"`, `&`, `<` e `>` por entidade do Mermaid; quebras de linha por espaço. */
export function encodeLabel(text: string): string {
  return text
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/&/g, '#amp;')
    .replace(/"/g, '#quot;')
    .replace(/</g, '#lt;')
    .replace(/>/g, '#gt;')
}

export function decodeLabel(text: string): string {
  return text
    .replace(/#quot;/g, '"')
    .replace(/#lt;/g, '<')
    .replace(/#gt;/g, '>')
    .replace(/#58;/g, ':')
    .replace(/#amp;/g, '&')
}

const words = (text: string) => text.trim().split(/\s+/).filter(Boolean).length

// ---------- Contagem (espelha `_diagram_items` do backend) ----------

const FLOW_NODE = /(?:^|-->|---|-\.->|==>|&)\s*(?:\|[^|]*\|\s*)?([A-Za-z]\w*)/g
const FLOW_RESERVED = new Set(['subgraph', 'end', 'style', 'classDef', 'class', 'linkStyle', 'direction'])

export function diagramKind(code: string): string {
  return code.trim().split(/\s+/)[0]?.toLowerCase() ?? ''
}

/** Fluxograma conta nós distintos; os demais, linhas não vazias sem o cabeçalho e sem `%%`. */
export function countItems(code: string): number {
  const body = code.split(/\r?\n/).slice(1).filter((l) => l.trim() && !l.trim().startsWith('%%'))
  const kind = diagramKind(code)
  if (kind === 'flowchart' || kind === 'graph') {
    const nodes = new Set<string>()
    for (const line of body) for (const m of line.trim().matchAll(FLOW_NODE)) nodes.add(m[1]!)
    for (const r of FLOW_RESERVED) nodes.delete(r)
    return nodes.size
  }
  return body.length
}

// ---------- Avisos suaves ----------

export function modelLabels(model: DiagramModel): string[] {
  switch (model.type) {
    case 'flowchart': return [...model.nodes.map((n) => n.label), ...model.edges.map((e) => e.label)].filter(Boolean)
    case 'mindmap': {
      const out: string[] = []
      const walk = (n: MindNode) => { out.push(n.text); n.children.forEach(walk) }
      walk(model.root)
      return out
    }
    case 'timeline': return [model.title, ...model.periods.flatMap((p) => [p.period, ...p.events])].filter(Boolean)
    case 'pie': return [model.title, ...model.slices.map((s) => s.label)].filter(Boolean)
  }
}

export function longLabels(model: DiagramModel): string[] {
  return modelLabels(model).filter((l) => words(l) > MAX_LABEL_WORDS)
}

export function forbiddenWordUsed(model: DiagramModel): boolean {
  return modelLabels(model).some((l) => FORBIDDEN.test(l))
}

// ---------- Parse ----------

const fail = (reason: string): ParseResult => ({ ok: false, reason })

export function parseDiagram(code: string): ParseResult {
  try {
    const lines = code.replace(/\r\n?/g, '\n').split('\n')
    const first = lines.findIndex((l) => l.trim())
    if (first < 0) return fail('Diagrama vazio.')
    if (FORBIDDEN.test(code)) return fail('O diagrama usa uma instrução não permitida.')
    const header = lines[first]!.trim()
    const kind = diagramKind(header)
    const body = lines.slice(first + 1).filter((l) => l.trim() && !l.trim().startsWith('%%'))
    if (kind === 'flowchart' || kind === 'graph') return parseFlow(header, body)
    if (kind === 'mindmap') return parseMind(header, body)
    if (kind === 'timeline') return parseTimeline(header, body)
    if (kind === 'pie') return parsePie(header, body)
    return fail('Tipo de diagrama não suportado pelo formulário.')
  } catch {
    return fail('Não foi possível ler o diagrama.')
  }
}

// -- flowchart --

const SHAPE_PATTERNS: { re: RegExp; shape: FlowShape }[] = [
  { re: /^\["([^"]*)"\]/, shape: 'rect' },
  { re: /^\[([^[\]"(){}/\\][^[\]"(){}]*)\]/, shape: 'rect' },
  { re: /^\("([^"]*)"\)/, shape: 'round' },
  { re: /^\(([^[\]"(){}][^[\]"(){}]*)\)/, shape: 'round' },
  { re: /^\{"([^"]*)"\}/, shape: 'diamond' },
  { re: /^\{([^[\]"(){}][^[\]"(){}]*)\}/, shape: 'diamond' },
]

const UNSUPPORTED_FLOW = /^(subgraph|end|style|classDef|class|linkStyle|click|direction)\b/

function parseFlow(header: string, body: string[]): ParseResult {
  const h = /^(flowchart|graph)(?:\s+(TD|TB|LR))?\s*;?$/i.exec(header)
  if (!h) return fail('Direção ou cabeçalho do fluxograma não suportado.')
  const model: FlowModel = {
    type: 'flowchart',
    keyword: h[1]!.toLowerCase() as 'flowchart' | 'graph',
    direction: (h[2] ?? 'TD').toUpperCase() === 'LR' ? 'LR' : 'TD',
    nodes: [],
    edges: [],
  }
  const byId = new Map<string, FlowNode>()
  const declare = (id: string, label: string | null, shape: FlowShape) => {
    const known = byId.get(id)
    if (!known) {
      const node = { id, label: label ?? id, shape }
      byId.set(id, node)
      model.nodes.push(node)
    } else if (label !== null) {
      known.label = label
      known.shape = shape
    }
  }

  for (const raw of body) {
    let rest = raw.trim().replace(/;$/, '').trim()
    if (UNSUPPORTED_FLOW.test(rest)) return fail('O fluxograma usa recursos avançados.')

    const readNode = (): string | null => {
      const m = /^([A-Za-z]\w*)/.exec(rest)
      if (!m) return null
      const id = m[1]!
      rest = rest.slice(id.length)
      let label: string | null = null
      let shape: FlowShape = 'rect'
      if (/^[[({]/.test(rest)) {
        const hit = SHAPE_PATTERNS.map((p) => ({ m: p.re.exec(rest), shape: p.shape })).find((x) => x.m)
        if (!hit?.m) return null
        label = decodeLabel(hit.m[1]!.trim())
        shape = hit.shape
        rest = rest.slice(hit.m[0].length)
      }
      declare(id, label, shape)
      return id
    }

    let prev = readNode()
    if (!prev) return fail('Linha do fluxograma não reconhecida.')
    rest = rest.trimStart()
    while (rest) {
      const arrow = /^(-->|-\.->)/.exec(rest)
      if (!arrow) return fail('O fluxograma usa setas ou sintaxe não suportada.')
      rest = rest.slice(arrow[0].length)
      let label = ''
      const lm = /^\|\s*(?:"([^"]*)"|([^|"]*))\s*\|/.exec(rest)
      if (lm) {
        label = decodeLabel((lm[1] ?? lm[2] ?? '').trim())
        rest = rest.slice(lm[0].length)
      }
      rest = rest.trimStart()
      const next = readNode()
      if (!next) return fail('Linha do fluxograma não reconhecida.')
      model.edges.push({ from: prev, to: next, label, dashed: arrow[1] === '-.->' })
      prev = next
      rest = rest.trimStart()
    }
  }
  if (!model.nodes.length) return fail('Fluxograma sem nós.')
  return { ok: true, model }
}

// -- mindmap --

function parseMind(header: string, body: string[]): ParseResult {
  if (header.trim().toLowerCase() !== 'mindmap') return fail('Cabeçalho do mapa mental não suportado.')
  if (!body.length) return fail('Mapa mental sem itens.')
  const indentOf = (l: string) => /^[ \t]*/.exec(l)![0].replace(/\t/g, '    ').length
  let root: MindNode | null = null
  const stack: { indent: number; node: MindNode }[] = []
  for (const [i, raw] of body.entries()) {
    const indent = indentOf(raw)
    let text = raw.trim()
    if (i === 0) {
      const circle = /^[\w-]*\(\((.*)\)\)$/.exec(text)
      if (circle) text = circle[1]!
    }
    if (/[()[\]{}]|::/.test(text) || !text) return fail('O mapa mental usa formas ou ícones não suportados.')
    const node: MindNode = { text: decodeLabel(text), children: [] }
    if (i === 0) {
      root = node
      stack.push({ indent, node })
      continue
    }
    while (stack.length && stack.at(-1)!.indent >= indent) stack.pop()
    const parent = stack.at(-1)
    if (!parent) return fail('O mapa mental precisa de uma única raiz.')
    parent.node.children.push(node)
    stack.push({ indent, node })
  }
  return { ok: true, model: { type: 'mindmap', root: root! } }
}

// -- timeline --

function parseTimeline(header: string, body: string[]): ParseResult {
  if (header.trim().toLowerCase() !== 'timeline') return fail('Cabeçalho da linha do tempo não suportado.')
  const model: TimelineModel = { type: 'timeline', title: '', periods: [] }
  for (const raw of body) {
    const line = raw.trim()
    if (/^section\b/i.test(line)) return fail('A linha do tempo usa seções.')
    const t = /^title\s+(.+)$/i.exec(line)
    if (t && !model.periods.length && !model.title) {
      model.title = decodeLabel(t[1]!.trim())
      continue
    }
    const parts = line.split(':').map((p) => decodeLabel(p.trim()))
    if (line.startsWith(':')) {
      const last = model.periods.at(-1)
      if (!last) return fail('Evento sem período.')
      last.events.push(...parts.slice(1).filter(Boolean))
      continue
    }
    if (!parts[0]) return fail('Período sem nome.')
    model.periods.push({ period: parts[0], events: parts.slice(1).filter(Boolean) })
  }
  if (!model.periods.length) return fail('Linha do tempo sem períodos.')
  return { ok: true, model }
}

// -- pie --

function parsePie(header: string, body: string[]): ParseResult {
  const h = /^pie(\s+showData)?(?:\s+title\s+(.+))?$/i.exec(header.trim())
  if (!h) return fail('Cabeçalho do gráfico de pizza não suportado.')
  const model: PieModel = { type: 'pie', title: h[2] ? decodeLabel(h[2].trim()) : '', showData: !!h[1], slices: [] }
  for (const raw of body) {
    const line = raw.trim()
    const t = /^title\s+(.+)$/i.exec(line)
    if (t && !model.slices.length) {
      model.title = decodeLabel(t[1]!.trim())
      continue
    }
    const s = /^"([^"]*)"\s*:\s*(\d+(?:\.\d+)?)$/.exec(line)
    if (!s) return fail('Fatia do gráfico de pizza não reconhecida.')
    model.slices.push({ label: decodeLabel(s[1]!.trim()), value: Number(s[2]) })
  }
  if (!model.slices.length) return fail('Gráfico de pizza sem fatias.')
  return { ok: true, model }
}

// ---------- Serialize ----------

const SHAPE_WRAP: Record<FlowShape, [string, string]> = { rect: ['[', ']'], round: ['(', ')'], diamond: ['{', '}'] }

export function serializeDiagram(model: DiagramModel): string {
  switch (model.type) {
    case 'flowchart': return serializeFlow(model)
    case 'mindmap': return serializeMind(model)
    case 'timeline': return serializeTimeline(model)
    case 'pie': return serializePie(model)
  }
}

function serializeFlow(m: FlowModel): string {
  const out = [`${m.keyword} ${m.direction}`]
  for (const n of m.nodes) {
    const [open, close] = SHAPE_WRAP[n.shape]
    out.push(`  ${n.id}${open}"${encodeLabel(n.label || n.id)}"${close}`)
  }
  for (const e of m.edges) {
    const label = e.label.replace(/\|/g, '/').trim()
    out.push(`  ${e.from} ${e.dashed ? '-.->' : '-->'}${label ? `|"${encodeLabel(label)}"|` : ''} ${e.to}`)
  }
  return out.join('\n')
}

/** Dentro do mapa mental, parênteses/colchetes/chaves viram forma de nó: saem do texto. */
const mindText = (t: string) => encodeLabel(t.replace(/[()[\]{}]/g, ' ').replace(/::/g, ' '))

function serializeMind(m: MindModel): string {
  const out = ['mindmap', `  root((${mindText(m.root.text) || 'Tema'}))`]
  const walk = (n: MindNode, depth: number) => {
    for (const c of n.children) {
      out.push(`${'  '.repeat(depth + 1)}${mindText(c.text) || 'Item'}`)
      walk(c, depth + 1)
    }
  }
  walk(m.root, 1)
  return out.join('\n')
}

/** Dois-pontos separam períodos de eventos; dentro do texto viram o código numérico do Mermaid. */
const tlText = (t: string) => encodeLabel(t).replace(/:/g, '#58;')

function serializeTimeline(m: TimelineModel): string {
  const out = ['timeline']
  if (m.title.trim()) out.push(`  title ${tlText(m.title)}`)
  for (const p of m.periods) {
    out.push(`  ${[tlText(p.period) || 'Período', ...p.events.map(tlText).filter(Boolean)].join(' : ')}`)
  }
  return out.join('\n')
}

function serializePie(m: PieModel): string {
  const out = [`pie${m.showData ? ' showData' : ''}`]
  if (m.title.trim()) out.push(`  title ${encodeLabel(m.title)}`)
  for (const s of m.slices) out.push(`  "${encodeLabel(s.label) || 'Item'}" : ${Number.isFinite(s.value) && s.value > 0 ? s.value : 1}`)
  return out.join('\n')
}

// ---------- Ajudas do modelo ----------

/** Próximo id livre: A..Z, depois N1, N2... */
export function nextNodeId(nodes: { id: string }[]): string {
  const used = new Set(nodes.map((n) => n.id))
  for (let c = 65; c <= 90; c++) {
    const id = String.fromCharCode(c)
    if (!used.has(id)) return id
  }
  for (let i = 1; ; i++) if (!used.has(`N${i}`)) return `N${i}`
}

export function addFlowNode(m: FlowModel, label = 'Nova etapa', shape: FlowShape = 'rect'): FlowNode {
  const node = { id: nextNodeId(m.nodes), label, shape }
  m.nodes.push(node)
  return node
}

/** Remover uma caixa remove também as ligações dela. */
export function removeFlowNode(m: FlowModel, id: string): void {
  m.nodes = m.nodes.filter((n) => n.id !== id)
  m.edges = m.edges.filter((e) => e.from !== id && e.to !== id)
}

export function moveItem<T>(list: T[], index: number, delta: -1 | 1): void {
  const to = index + delta
  if (to < 0 || to >= list.length) return
  const [item] = list.splice(index, 1)
  list.splice(to, 0, item!)
}

/** "Ligar em sequência": caixa1 -> caixa2 -> ... (substitui as ligações existentes). */
export function linkInSequence(m: FlowModel): void {
  m.edges = m.nodes.slice(1).map((n, i) => ({ from: m.nodes[i]!.id, to: n.id, label: '', dashed: false }))
}

// Mapa mental: operações na árvore por caminho (índices de filhos a partir da raiz).
export type MindPath = number[]

export function mindFlatten(root: MindNode): { path: MindPath; node: MindNode; depth: number }[] {
  const out: { path: MindPath; node: MindNode; depth: number }[] = []
  const walk = (n: MindNode, path: MindPath) => {
    out.push({ path, node: n, depth: path.length })
    n.children.forEach((c, i) => walk(c, [...path, i]))
  }
  walk(root, [])
  return out
}

function mindAt(root: MindNode, path: MindPath): MindNode {
  return path.reduce((n, i) => n.children[i]!, root)
}

export function mindAddChild(root: MindNode, path: MindPath, text = 'Novo item'): void {
  mindAt(root, path).children.push({ text, children: [] })
}

export function mindAddSibling(root: MindNode, path: MindPath, text = 'Novo item'): void {
  if (!path.length) return mindAddChild(root, path, text)
  const parent = mindAt(root, path.slice(0, -1))
  parent.children.splice(path.at(-1)! + 1, 0, { text, children: [] })
}

export function mindRemove(root: MindNode, path: MindPath): void {
  if (!path.length) return
  mindAt(root, path.slice(0, -1)).children.splice(path.at(-1)!, 1)
}

export function mindMove(root: MindNode, path: MindPath, delta: -1 | 1): void {
  if (!path.length) return
  moveItem(mindAt(root, path.slice(0, -1)).children, path.at(-1)!, delta)
}

/** Recuar: vira filho do irmão de cima. */
export function mindIndent(root: MindNode, path: MindPath): void {
  const i = path.at(-1)
  if (!path.length || !i) return
  const siblings = mindAt(root, path.slice(0, -1)).children
  const [node] = siblings.splice(i, 1)
  siblings[i - 1]!.children.push(node!)
}

/** Avançar: vira irmão do pai, logo abaixo dele. */
export function mindOutdent(root: MindNode, path: MindPath): void {
  if (path.length < 2) return
  const parentPath = path.slice(0, -1)
  const [node] = mindAt(root, parentPath).children.splice(path.at(-1)!, 1)
  mindAt(root, parentPath.slice(0, -1)).children.splice(parentPath.at(-1)! + 1, 0, node!)
}

// ---------- Blocos ```mermaid no markdown ----------

export interface MermaidFence {
  /** Posição do primeiro caractere da linha de abertura. */
  start: number
  /** Início e fim (exclusivo) do conteúdo, entre as cercas. */
  bodyStart: number
  bodyEnd: number
  /** Fim da linha de fechamento (ou do texto, se a cerca não fechar). */
  end: number
  code: string
}

/** Acha os blocos ```mermaid (ignorando os que estão dentro de outras cercas de código). */
export function findMermaidFences(markdown: string): MermaidFence[] {
  const out: MermaidFence[] = []
  const lines: { text: string; start: number }[] = []
  let pos = 0
  for (const text of markdown.split('\n')) {
    lines.push({ text, start: pos })
    pos += text.length + 1
  }
  for (let i = 0; i < lines.length; i++) {
    const open = /^ {0,3}(`{3,}|~{3,})\s*([^\s`]*)/.exec(lines[i]!.text)
    if (!open) continue
    const fence = open[1]!
    const isMermaid = open[2]!.toLowerCase() === 'mermaid'
    let close = -1
    for (let j = i + 1; j < lines.length; j++) {
      const c = /^ {0,3}(`{3,}|~{3,})\s*$/.exec(lines[j]!.text.replace(/\r$/, ''))
      if (c && c[1]![0] === fence[0] && c[1]!.length >= fence.length) { close = j; break }
    }
    const bodyStart = i + 1 < lines.length ? lines[i + 1]!.start : markdown.length
    const bodyEnd = close >= 0 ? lines[close]!.start : markdown.length
    if (isMermaid) {
      out.push({
        start: lines[i]!.start,
        bodyStart,
        bodyEnd,
        end: close >= 0 ? lines[close]!.start + lines[close]!.text.length : markdown.length,
        code: markdown.slice(bodyStart, bodyEnd).replace(/\r?\n$/, ''),
      })
    }
    i = close >= 0 ? close : lines.length
  }
  return out
}

/** Troca só o conteúdo do bloco `index`; o resto do texto fica idêntico, byte a byte. */
export function replaceMermaidFence(markdown: string, index: number, code: string): string {
  const fence = findMermaidFences(markdown)[index]
  if (!fence) return markdown
  const closed = fence.end > fence.bodyEnd
  const keepNewline = closed || /\n$/.test(markdown)
  const body = `${code.replace(/\s+$/, '')}${keepNewline ? '\n' : ''}`
  return markdown.slice(0, fence.bodyStart) + body + markdown.slice(fence.bodyEnd)
}

/** Resumo para a lista de escolha: tipo + primeiros rótulos. */
export function describeDiagram(code: string): { type: string; labels: string[] } {
  const kind = diagramKind(code)
  const parsed = parseDiagram(code)
  const labels = parsed.ok
    ? modelLabels(parsed.model)
    : code.split('\n').slice(1).map((l) => l.trim()).filter((l) => l && !l.startsWith('%%'))
  return { type: TYPE_LABELS[kind] ?? 'Diagrama', labels: labels.slice(0, 3) }
}
