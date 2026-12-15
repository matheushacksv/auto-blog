<script setup lang="ts">
// O HTML vem de renderArticle (markdown-it com html: false): é seguro para v-html.
const props = defineProps<{ html: string }>()

const root = ref<HTMLElement>()
let run = 0

const DIAGRAM_LABEL: Record<string, string> = {
  flowchart: 'Fluxograma',
  graph: 'Fluxograma',
  mindmap: 'Mapa mental',
  timeline: 'Linha do tempo',
  pie: 'Gráfico de pizza',
}

function cssVar(style: CSSStyleDeclaration, name: string, fallback: string) {
  return style.getPropertyValue(name).trim() || fallback
}

const MIN_DIAGRAM_WIDTH = 320
const BRANCH_TINTS = ['#d9f3e5', '#bfe8cf', '#a5dcbb', '#e8f6ee']

/** Desenha os diagramas no navegador. O mermaid só é baixado se o artigo tiver diagrama. */
async function drawDiagrams() {
  const el = root.value
  if (!el) return
  const figures = [...el.querySelectorAll<HTMLElement>('figure.diagram')].filter(
    (f) => f.querySelector('pre.mermaid-src'),
  )
  if (!figures.length) return
  const mine = ++run

  let mermaid: typeof import('mermaid').default
  try {
    mermaid = (await import('mermaid')).default
  } catch {
    figures.forEach((f) => { f.hidden = true })
    return
  }
  if (mine !== run) return

  const style = getComputedStyle(document.documentElement)
  const ink = cssVar(style, '--ink', '#111311')
  const forest = cssVar(style, '--forest', '#286136')
  const mint = cssVar(style, '--mint', '#d9f3e5')
  const line = cssVar(style, '--line', '#dfe3de')
  const white = cssVar(style, '--white', '#ffffff')
  mermaid.initialize({
    startOnLoad: false,
    securityLevel: 'strict',
    theme: 'base',
    fontFamily: cssVar(style, '--font', 'sans-serif'),
    // Espaçamentos menores que o padrão: o diagrama apoia o texto, não ocupa a tela.
    flowchart: { nodeSpacing: 28, rankSpacing: 32, padding: 10 },
    mindmap: { padding: 8 },
    themeVariables: {
      fontSize: '14px',
      background: white,
      primaryColor: mint,
      primaryTextColor: ink,
      primaryBorderColor: forest,
      secondaryColor: white,
      tertiaryColor: white,
      lineColor: forest,
      textColor: ink,
      mainBkg: mint,
      nodeBorder: forest,
      clusterBkg: white,
      clusterBorder: line,
      edgeLabelBackground: white,
      // Mapa mental: ramos nas cores da marca (o padrão do mermaid usa azul, ciano e cinza).
      ...Object.fromEntries(
        Array.from({ length: 12 }, (_, i) => [
          [`cScale${i}`, i === 0 ? forest : BRANCH_TINTS[(i - 1) % BRANCH_TINTS.length]],
          [`cScaleLabel${i}`, i === 0 ? white : ink],
          [`cScaleInv${i}`, forest],
        ]).flat(),
      ),
    },
  })

  for (const [i, fig] of figures.entries()) {
    const src = fig.querySelector('pre.mermaid-src')?.textContent ?? ''
    try {
      const { svg } = await mermaid.render(`diagram-${mine}-${i}-${Math.random().toString(36).slice(2, 8)}`, src)
      if (mine !== run) return
      fig.innerHTML = svg
      const node = fig.querySelector('svg')
      const kind = src.trim().split(/\s+/)[0]?.toLowerCase() ?? ''
      node?.setAttribute('role', 'img')
      node?.setAttribute('aria-label', DIAGRAM_LABEL[kind] ?? 'Diagrama')
      // Diagrama largo: em vez de encolher até ficar ilegível, mantém um tamanho mínimo e rola de lado.
      const natural = node?.viewBox?.baseVal?.width ?? 0
      if (node && natural > 0) {
        // Largura natural explícita: com width 100% a caixa (fit-content) não teria de onde medir.
        node.style.width = `${Math.round(natural)}px`
        node.style.maxWidth = '100%'
        node.style.minWidth = `${Math.round(Math.min(natural, MIN_DIAGRAM_WIDTH))}px`
      }
      fig.dataset.rendered = 'true'
    } catch {
      if (mine !== run) return
      // O parágrafo de resumo logo abaixo cobre o conteúdo.
      fig.hidden = true
      // O mermaid pode deixar um nó de erro solto no body.
      document.querySelectorAll('[id^="ddiagram-"]').forEach((n) => n.remove())
    }
  }
}

onMounted(() => { void drawDiagrams() })
watch(() => props.html, async () => {
  await nextTick()
  void drawDiagrams()
})
onBeforeUnmount(() => { run++ })
</script>

<template>
  <!-- eslint-disable-next-line vue/no-v-html -->
  <div ref="root" class="prose" v-html="html" />
</template>

<style scoped>
.prose {
  font-size: 18px;
  line-height: 1.75;
  color: #2a2f2b;
}
.prose :deep(> * + *) { margin-top: 1.25em; }

.prose :deep(h2) {
  margin-top: 2.2em;
  color: var(--ink);
  font-size: clamp(26px, 2.4vw, 32px);
  font-weight: 630;
  line-height: 1.2;
  letter-spacing: -0.035em;
  scroll-margin-top: 100px;
}
.prose :deep(h3) {
  margin-top: 1.8em;
  color: var(--ink);
  font-size: 22px;
  font-weight: 600;
  line-height: 1.3;
  letter-spacing: -0.02em;
  scroll-margin-top: 100px;
}
.prose :deep(h4) { margin-top: 1.6em; font-size: 18px; font-weight: 600; color: var(--ink); }
.prose :deep(> :first-child) { margin-top: 0; }
.prose :deep(h2 + *),
.prose :deep(h3 + *) { margin-top: 0.7em; }

.prose :deep(a) {
  color: var(--forest);
  font-weight: 500;
  text-decoration: underline;
  text-decoration-color: rgba(40, 97, 54, 0.35);
  text-underline-offset: 3px;
  transition: text-decoration-color 0.2s;
}
.prose :deep(a:hover) { text-decoration-color: var(--green); }
.prose :deep(strong) { color: var(--ink); font-weight: 600; }

.prose :deep(ul),
.prose :deep(ol) { padding-left: 1.3em; }
.prose :deep(li + li) { margin-top: 0.45em; }
.prose :deep(li::marker) { color: var(--forest); font-weight: 600; }

/* Citação no estilo do design system: fio verde e fundo menta. */
.prose :deep(blockquote) {
  padding: 22px 26px;
  border-left: 4px solid var(--green);
  border-radius: 0 var(--radius) var(--radius) 0;
  background: var(--mint);
  color: var(--ink);
  font-size: 19px;
  font-weight: 500;
}
.prose :deep(blockquote > * + *) { margin-top: 0.8em; }

.prose :deep(img) {
  width: 100%;
  height: auto;
  border-radius: var(--radius);
}
.prose :deep(hr) {
  margin-block: 2.5em;
  border: 0;
  border-top: 1px solid var(--line);
}

.prose :deep(code) {
  padding: 0.15em 0.4em;
  border-radius: 6px;
  background: #e9ece8;
  font-size: 0.88em;
}
.prose :deep(pre) {
  overflow-x: auto;
  padding: 20px 22px;
  border-radius: var(--radius);
  background: var(--dark-2);
  color: var(--on-dark);
  font-size: 15px;
  line-height: 1.6;
}
.prose :deep(pre code) { padding: 0; background: none; font-size: inherit; }

.prose :deep(.table-wrap) {
  overflow-x: auto;
  border: 1px solid var(--line);
  border-radius: var(--radius);
  background: var(--white);
}
.prose :deep(table) {
  width: 100%;
  border-collapse: collapse;
  font-size: 15px;
  line-height: 1.5;
}
.prose :deep(th),
.prose :deep(td) {
  padding: 12px 16px;
  border-bottom: 1px solid var(--line);
  text-align: left;
  vertical-align: top;
}
.prose :deep(th) { background: #eef5f0; color: var(--forest); font-weight: 600; }
.prose :deep(tr:last-child td) { border-bottom: 0; }

/* Diagrama Mermaid: o SVG rola de lado dentro da figura em vez de estourar a página. */
.prose :deep(figure.diagram) {
  /* A caixa abraça o diagrama e fica centralizada, em vez de ocupar a coluna inteira. */
  width: fit-content;
  min-width: min(100%, 360px);
  max-width: 100%;
  margin-inline: auto;
  overflow-x: auto;
  padding: 14px 20px;
  border: 1px solid var(--line);
  border-radius: var(--radius);
  background: var(--white);
  text-align: center;
}
.prose :deep(figure.diagram svg) { max-width: 100%; height: auto; }
.prose :deep(figure.diagram[hidden]) { display: none; }
/* O mermaid usa a classe .label, que no site é o rótulo em caixa alta com traço: neutraliza dentro do diagrama. */
.prose :deep(figure.diagram .label) {
  display: inline;
  gap: 0;
  color: inherit;
  font-size: inherit;
  font-weight: inherit;
  letter-spacing: normal;
  text-transform: none;
}
.prose :deep(figure.diagram .label::before) { content: none; display: none; }
/* O mermaid mede o texto com line-height próprio: sem isso a prosa (mais alta) corta g, ç e p. */
.prose :deep(figure.diagram foreignObject) { overflow: visible; }
.prose :deep(figure.diagram foreignObject *) { line-height: 1.5; }
/* Antes do desenho (SSR/sem JS) o fonte aparece como código legível. */
.prose :deep(figure.diagram pre.mermaid-src) {
  margin: 0;
  background: none;
  color: var(--ink);
  text-align: left;
  font-size: 14px;
}
/* Enquanto o mermaid carrega, o código fica fora da tela (continua no HTML para busca e leitores) e a
   figura mostra um aviso no lugar. Se o desenho falhar, a figura some e o parágrafo de resumo cobre. */
.prose :deep(figure.diagram:not([data-rendered]) pre.mermaid-src) {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip-path: inset(50%);
  white-space: nowrap;
}
.prose :deep(figure.diagram:not([data-rendered])) {
  position: relative;
  display: grid;
  place-items: center;
  min-height: 180px;
}
.prose :deep(figure.diagram:not([data-rendered])::before) {
  content: 'Carregando diagrama…';
  color: var(--muted);
  font-size: 14px;
  animation: diagram-pulse 1.4s ease-in-out infinite;
}
@keyframes diagram-pulse { 50% { opacity: 0.4; } }
@media (prefers-reduced-motion: reduce) {
  .prose :deep(figure.diagram:not([data-rendered])::before) { animation: none; }
}

/* Blocos de destaque: cor + título textual (a cor nunca é o único sinal). */
.prose :deep(.callout) {
  max-width: 100%;
  overflow-wrap: anywhere;
  padding: 18px 22px;
  border: 1px solid var(--line);
  border-left-width: 4px;
  border-radius: 0 var(--radius) var(--radius) 0;
  font-size: 17px;
  line-height: 1.65;
  color: var(--ink);
}
.prose :deep(.callout > * + *) { margin-top: 0.6em; }
.prose :deep(.callout-title) {
  font-size: 13px;
  font-weight: 700;
  letter-spacing: 0.06em;
  text-transform: uppercase;
}
.prose :deep(.callout-dica) { border-color: var(--green); background: var(--mint); }
.prose :deep(.callout-dica .callout-title) { color: var(--forest); }
.prose :deep(.callout-atencao) { border-color: #d99a00; background: var(--a-warn-bg, #fff3d6); }
.prose :deep(.callout-atencao .callout-title) { color: var(--a-warn, #7a5200); }
.prose :deep(.callout-exemplo) { border-color: #3b6fd0; background: var(--a-info-bg, #e3edff); }
.prose :deep(.callout-exemplo .callout-title) { color: var(--a-info, #1f4b99); }

@media (max-width: 760px) {
  .prose { font-size: 17px; }
}
</style>
