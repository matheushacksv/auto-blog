import { describe, expect, it } from 'vitest'
import {
  addFlowNode, countItems, describeDiagram, decodeLabel, encodeLabel, findMermaidFences, linkInSequence, longLabels, mindAddChild, mindAddSibling,
  mindFlatten, mindIndent, mindOutdent, mindRemove, moveItem, nextNodeId, parseDiagram, removeFlowNode, replaceMermaidFence, serializeDiagram,
  type DiagramModel, type FlowModel,
} from '../../app/utils/mermaid-model'

function parsed(code: string): DiagramModel {
  const r = parseDiagram(code)
  if (!r.ok) throw new Error(r.reason)
  return r.model
}
const roundTrip = (code: string) => serializeDiagram(parsed(code))

describe('flowchart', () => {
  const code = 'flowchart LR\n  A["Lead"]\n  B("Qualificação")\n  C{"Fechou?"}\n  A --> B\n  B -.->|"sim"| C'

  it('round-trip é estável (parse -> serialize -> parse)', () => {
    expect(roundTrip(code)).toBe(code)
    expect(roundTrip(roundTrip(code))).toBe(code)
  })

  it('lê formas, rótulo de ligação e tracejado', () => {
    const m = parsed(code) as FlowModel
    expect(m.direction).toBe('LR')
    expect(m.nodes.map((n) => [n.id, n.label, n.shape])).toEqual([['A', 'Lead', 'rect'], ['B', 'Qualificação', 'round'], ['C', 'Fechou?', 'diamond']])
    expect(m.edges).toEqual([
      { from: 'A', to: 'B', label: '', dashed: false },
      { from: 'B', to: 'C', label: 'sim', dashed: true },
    ])
  })

  it('aceita sintaxe curta do fluxo do agente (cadeia, rótulo sem aspas, sem direção)', () => {
    const m = parsed('graph\n  A[Lead] --> B[Proposta] -->|ok| C[Fim];') as FlowModel
    expect(m.keyword).toBe('graph')
    expect(m.direction).toBe('TD')
    expect(m.edges).toHaveLength(2)
    expect(serializeDiagram(m)).toBe('graph TD\n  A["Lead"]\n  B["Proposta"]\n  C["Fim"]\n  A --> B\n  B -->|"ok"| C')
  })

  it('nó sem definição usa o id como rótulo; redefinição vence', () => {
    const m = parsed('flowchart TD\n  A --> B\n  B[Depois]') as FlowModel
    expect(m.nodes.map((n) => n.label)).toEqual(['A', 'Depois'])
  })

  it('escapa aspas e & nos rótulos e volta igual', () => {
    const m = parsed(code) as FlowModel
    m.nodes[0]!.label = 'Diga "olá" & saia <b>'
    m.edges[0]!.label = 'a|b'
    const out = serializeDiagram(m)
    expect(out).toContain('A["Diga #quot;olá#quot; #amp; saia #lt;b#gt;"]')
    expect(out).not.toContain('|b')
    expect((parsed(out) as FlowModel).nodes[0]!.label).toBe('Diga "olá" & saia <b>')
    expect(decodeLabel(encodeLabel('x "y" & z'))).toBe('x "y" & z')
  })

  it('o & escapado não cria nó fantasma na contagem do backend', () => {
    const m = parsed(code) as FlowModel
    m.nodes[0]!.label = 'P&D --> teste'
    expect(countItems(serializeDiagram(m))).toBe(3)
  })

  it.each([
    ['subgraph', 'flowchart TD\n  subgraph X\n  A --> B\n  end'],
    ['style', 'flowchart TD\n  A --> B\n  style A fill:#f00'],
    ['classDef', 'flowchart TD\n  classDef x fill:#f00\n  A --> B'],
    ['linkStyle', 'flowchart TD\n  A --> B\n  linkStyle 0 stroke:red'],
    ['click', 'flowchart TD\n  A --> B\n  click A callback'],
    ['forma círculo', 'flowchart TD\n  A((Início)) --> B'],
    ['forma estádio', 'flowchart TD\n  A([Início]) --> B'],
    ['seta grossa', 'flowchart TD\n  A ==> B'],
    ['direção RL', 'flowchart RL\n  A --> B'],
    ['&', 'flowchart TD\n  A & B --> C'],
  ])('cai no código: %s', (_n, c) => {
    expect(parseDiagram(c).ok).toBe(false)
  })

  it('tipo desconhecido e vazio caem no código', () => {
    expect(parseDiagram('sequenceDiagram\n  A->>B: oi').ok).toBe(false)
    expect(parseDiagram('   ').ok).toBe(false)
  })

  it('palavras proibidas caem no código', () => {
    expect(parseDiagram('flowchart TD\n  A["click aqui"] --> B').ok).toBe(false)
  })

  it('ajudas: ids estáveis, remover caixa remove ligações, sequência', () => {
    const m = parsed('flowchart TD\n  A["a"]\n  C["c"]\n  A --> C') as FlowModel
    expect(nextNodeId(m.nodes)).toBe('B')
    const n = addFlowNode(m)
    expect(n.id).toBe('B')
    removeFlowNode(m, 'C')
    expect(m.nodes.map((x) => x.id)).toEqual(['A', 'B'])
    expect(m.edges).toEqual([])
    linkInSequence(m)
    expect(m.edges.map((e) => `${e.from}>${e.to}`)).toEqual(['A>B'])
    expect(nextNodeId(Array.from({ length: 26 }, (_, i) => ({ id: String.fromCharCode(65 + i) })))).toBe('N1')
  })

  it('ligar em sequência cria caixa1->caixa2->...', () => {
    const m = parsed('flowchart TD\n  A["1"]\n  B["2"]\n  C["3"]\n  D["4"]') as FlowModel
    linkInSequence(m)
    expect(serializeDiagram(m).split('\n').slice(-3)).toEqual(['  A --> B', '  B --> C', '  C --> D'])
  })

  it('mover caixa muda a ordem sem trocar ids', () => {
    const m = parsed('flowchart TD\n  A["1"]\n  B["2"]') as FlowModel
    moveItem(m.nodes, 0, 1)
    expect(m.nodes.map((n) => n.id)).toEqual(['B', 'A'])
    moveItem(m.nodes, 1, 1)
    expect(m.nodes.map((n) => n.id)).toEqual(['B', 'A'])
  })
})

describe('mindmap', () => {
  const code = 'mindmap\n  root((Vendas))\n    Prospecção\n      Cold call\n    Fechamento'

  it('round-trip', () => {
    expect(roundTrip(code)).toBe(code)
    const m = parsed(code)
    expect(m.type === 'mindmap' && m.root.children.map((c) => c.text)).toEqual(['Prospecção', 'Fechamento'])
  })

  it('raiz sem círculo é aceita e normalizada', () => {
    expect(roundTrip('mindmap\n  Vendas\n    A\n    B')).toBe('mindmap\n  root((Vendas))\n    A\n    B')
  })

  it('operações da árvore', () => {
    const m = parsed(code)
    if (m.type !== 'mindmap') throw new Error()
    mindAddChild(m.root, [1], 'Contrato')
    mindAddSibling(m.root, [0], 'Meio')
    expect(mindFlatten(m.root).map((r) => `${r.depth}:${r.node.text}`)).toEqual(['0:Vendas', '1:Prospecção', '2:Cold call', '1:Meio', '1:Fechamento', '2:Contrato'])
    mindIndent(m.root, [1])
    mindOutdent(m.root, [0, 1])
    mindRemove(m.root, [0, 0])
    expect(serializeDiagram(m)).toBe('mindmap\n  root((Vendas))\n    Prospecção\n    Meio\n    Fechamento\n      Contrato')
  })

  it('formas e ícones caem no código; parênteses do texto saem na serialização', () => {
    expect(parseDiagram('mindmap\n  root((A))\n    B[caixa]').ok).toBe(false)
    expect(parseDiagram('mindmap\n  root((A))\n    B\n  C').ok).toBe(false)
    const m = parsed(code)
    if (m.type !== 'mindmap') throw new Error()
    m.root.children[0]!.text = 'Ligar (rápido)'
    expect(serializeDiagram(m)).toContain('    Ligar rápido')
  })
})

describe('timeline', () => {
  const code = 'timeline\n  title Jornada\n  Semana 1 : Contato : Diagnóstico\n  Semana 2 : Proposta'

  it('round-trip', () => {
    expect(roundTrip(code)).toBe(code)
    const m = parsed(code)
    expect(m.type === 'timeline' && m.periods[0]!.events).toEqual(['Contato', 'Diagnóstico'])
  })

  it('sem título; eventos em linhas de continuação', () => {
    expect(roundTrip('timeline\n  2024 : A\n       : B')).toBe('timeline\n  2024 : A : B')
  })

  it('dois-pontos no texto sobrevive', () => {
    const m = parsed(code)
    if (m.type !== 'timeline') throw new Error()
    m.periods[0]!.events[0] = 'Fase 1: início'
    const out = serializeDiagram(m)
    expect(out).toContain('Fase 1#58; início')
    const back = parsed(out)
    expect(back.type === 'timeline' && back.periods[0]!.events[0]).toBe('Fase 1: início')
  })

  it('seções caem no código', () => {
    expect(parseDiagram('timeline\n  section X\n  2024 : A').ok).toBe(false)
  })
})

describe('pie', () => {
  const code = 'pie showData\n  title Origem dos leads\n  "Indicação" : 45\n  "Anúncios" : 30.5'

  it('round-trip', () => {
    expect(roundTrip(code)).toBe(code)
  })

  it('título no cabeçalho vira linha própria; aspas escapadas', () => {
    const m = parsed('pie title Fontes\n  "A" : 1')
    if (m.type !== 'pie') throw new Error()
    expect(m.title).toBe('Fontes')
    m.slices[0]!.label = 'Diz "x"'
    expect(serializeDiagram(m)).toBe('pie\n  title Fontes\n  "Diz #quot;x#quot;" : 1')
  })

  it('valor inválido ou fatia fora do padrão', () => {
    expect(parseDiagram('pie\n  "A" : -3').ok).toBe(false)
    expect(parseDiagram('pie\n  A : 3').ok).toBe(false)
  })
})

describe('contagem e avisos', () => {
  it('fluxograma conta nós distintos, como o backend', () => {
    expect(countItems('flowchart LR\n  A[x] --> B[y] --> C[z]\n  A --> C\n%% nota\n  subgraph S\n  end')).toBe(3)
    expect(countItems('flowchart TD\n  A -->|oi| B\n  B -.->|"x"| C')).toBe(3)
  })

  it('demais tipos contam linhas não vazias sem cabeçalho e sem %%', () => {
    expect(countItems('pie\n  title T\n\n  "A" : 1\n  %% c\n  "B" : 2')).toBe(3)
    expect(countItems('mindmap\n  root((A))\n    B')).toBe(2)
  })

  it('avisa rótulos com mais de 5 palavras', () => {
    expect(longLabels(parsed('pie\n  "um dois três quatro cinco seis" : 1\n  "curto" : 2'))).toEqual(['um dois três quatro cinco seis'])
  })

  it('saída serializada é válida para o backend: cabeçalho na primeira linha', () => {
    for (const c of ['flowchart LR\n  A --> B', 'mindmap\n  root((A))', 'timeline\n  2024 : A', 'pie\n  "A" : 1']) {
      const out = roundTrip(c)
      expect(out.split('\n')[0]).toMatch(/^(flowchart|graph|mindmap|timeline|pie)\b/)
      expect(out).not.toMatch(/click|href|%%\{|<script|javascript:/i)
    }
  })
})

describe('blocos mermaid no markdown', () => {
  const md = 'Intro.\n\n```mermaid\nflowchart LR\n  A --> B\n```\n\nResumo.\n\n```js\n```mermaid\n```\n\n~~~mermaid\npie\n  "A" : 1\n~~~\n\nFim.\n'

  it('acha só os blocos mermaid (ignora os dentro de outras cercas)', () => {
    const f = findMermaidFences(md)
    expect(f.map((x) => x.code)).toEqual(['flowchart LR\n  A --> B', 'pie\n  "A" : 1'])
    expect(md.slice(f[0]!.start, f[0]!.end)).toBe('```mermaid\nflowchart LR\n  A --> B\n```')
  })

  it('troca só o conteúdo do bloco escolhido, o resto fica idêntico', () => {
    const out = replaceMermaidFence(md, 1, 'pie\n  "B" : 2')
    expect(out).toBe(md.replace('  "A" : 1', '  "B" : 2'))
    const first = replaceMermaidFence(md, 0, 'flowchart TD\n  X --> Y\n')
    expect(first).toBe(md.replace('flowchart LR\n  A --> B', 'flowchart TD\n  X --> Y'))
  })

  it('índice inexistente não muda nada; cerca sem fechamento', () => {
    expect(replaceMermaidFence(md, 5, 'x')).toBe(md)
    expect(replaceMermaidFence('a\n```mermaid\npie\n  "A" : 1', 0, 'pie\n  "B" : 1')).toBe('a\n```mermaid\npie\n  "B" : 1')
  })

  it('resume o diagrama para a lista', () => {
    expect(describeDiagram('flowchart LR\n  A["Lead"] --> B["Venda"]')).toEqual({ type: 'Fluxograma', labels: ['Lead', 'Venda'] })
    expect(describeDiagram('flowchart TD\n  subgraph S\n  A --> B\n  end').type).toBe('Fluxograma')
  })
})
