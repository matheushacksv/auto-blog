import MarkdownIt from 'markdown-it'

export interface TocItem {
  id: string
  text: string
}

/** "Objeção de preço?" -> "objecao-de-preco". Para âncoras de subtítulo. */
export function slugify(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
}

// html: false -> HTML cru no Markdown sai escapado. O texto vem de agente de
// IA e de staff; nada dele pode virar <script> na página. O markdown-it
// também já recusa links javascript:/vbscript:/data: (exceto imagens data:).
const md = new MarkdownIt({ html: false, linkify: true, typographer: false })

const defaultRender = (tokens: any[], idx: number, options: any, _env: unknown, self: any) =>
  self.renderToken(tokens, idx, options)

md.renderer.rules.link_open = (tokens, idx, options, env, self) => {
  const href = String(tokens[idx]!.attrGet('href') ?? '')
  if (/^https?:\/\//i.test(href)) {
    tokens[idx]!.attrSet('target', '_blank')
    tokens[idx]!.attrSet('rel', 'noopener noreferrer')
  }
  return defaultRender(tokens, idx, options, env, self)
}

// A regra padrão é quem monta o alt a partir do texto da imagem; só acrescentamos atributos.
const defaultImage = md.renderer.rules.image!
md.renderer.rules.image = (tokens, idx, options, env, self) => {
  tokens[idx]!.attrSet('loading', 'lazy')
  tokens[idx]!.attrSet('decoding', 'async')
  return defaultImage(tokens, idx, options, env, self)
}

// Tabela larga rola de lado dentro do próprio bloco, sem estourar o layout no celular.
md.renderer.rules.table_open = () => '<div class="table-wrap"><table>\n'
md.renderer.rules.table_close = () => '</table></div>\n'

// Diagrama Mermaid: o fonte fica escapado no HTML (legível para crawlers e IAs) e o
// navegador desenha o SVG depois (ArticleBody). Demais cercas seguem a regra padrão.
const defaultFence = md.renderer.rules.fence!
md.renderer.rules.fence = (tokens, idx, options, env, self) => {
  const token = tokens[idx]!
  if (token.info.trim().split(/\s+/)[0]?.toLowerCase() === 'mermaid') {
    return `<figure class="diagram" data-diagram><pre class="mermaid-src">${md.utils.escapeHtml(token.content)}</pre></figure>\n`
  }
  return defaultFence(tokens, idx, options, env, self)
}

// Blocos de destaque: `> [!DICA]` vira <aside class="callout callout-dica">. Marcador
// desconhecido vira blockquote comum, sem o marcador. Tudo sobre tokens: html:false segue valendo.
const CALLOUTS: Record<string, { cls: string; title: string }> = {
  DICA: { cls: 'dica', title: 'Dica' },
  ATENCAO: { cls: 'atencao', title: 'Atenção' },
  EXEMPLO: { cls: 'exemplo', title: 'Exemplo' },
}

md.core.ruler.push('callouts', (state) => {
  const tokens = state.tokens
  for (let i = 0; i < tokens.length - 2; i++) {
    const open = tokens[i]!
    if (open.type !== 'blockquote_open' || tokens[i + 1]!.type !== 'paragraph_open') continue
    const inline = tokens[i + 2]!
    const first = inline.children?.[0]
    const m = first?.type === 'text' ? /^\[!([^\]\s]+)\][ \t]*/.exec(first.content) : null
    if (!first || !m) continue

    const key = m[1]!.toUpperCase().replace('Ç', 'C').replace('Ã', 'A')
    const kind = CALLOUTS[key]

    first.content = first.content.slice(m[0].length)
    inline.content = inline.content.slice(m[0].length)
    const kids = inline.children!
    if (!first.content) kids.shift()
    if (!first.content && kids[0]?.type === 'softbreak') kids.shift()
    inline.content = inline.content.replace(/^\s*\n/, '')

    if (kind) {
      open.meta = { callout: kind }
      // Fecha o blockquote correspondente (nível igual).
      for (let j = i + 1; j < tokens.length; j++) {
        if (tokens[j]!.type === 'blockquote_close' && tokens[j]!.level === open.level) {
          tokens[j]!.meta = { callout: kind }
          break
        }
        // Dentro do destaque cada linha é uma fala ou um item: quebra de linha simples vira <br>.
        for (const child of tokens[j]!.children ?? []) {
          if (child.type === 'softbreak') child.type = 'hardbreak'
        }
      }
    }
    // Marcador sozinho na linha: o parágrafo ficou vazio.
    if (kids.length === 0) tokens.splice(i + 1, 3)
  }
})

md.renderer.rules.blockquote_open = (tokens, idx, options, env, self) => {
  const kind = tokens[idx]!.meta?.callout as { cls: string; title: string } | undefined
  if (!kind) return self.renderToken(tokens, idx, options)
  return `<aside class="callout callout-${kind.cls}" role="note">\n<p class="callout-title">${kind.title}</p>\n`
}
md.renderer.rules.blockquote_close = (tokens, idx, options, env, self) =>
  tokens[idx]!.meta?.callout ? '</aside>\n' : self.renderToken(tokens, idx, options)

/**
 * Renderiza o corpo do artigo e extrai o sumário dos `##`. O título da
 * página já é o único h1: um `#` no corpo vira h2. Cada h2/h3 ganha um id
 * estável para o sumário e para link direto.
 */
export function renderArticle(markdown: string): { html: string; toc: TocItem[] } {
  const tokens = md.parse(markdown ?? '', {})
  const toc: TocItem[] = []
  const used = new Map<string, number>()

  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i]!
    if (token.type !== 'heading_open' && token.type !== 'heading_close') continue
    if (token.tag === 'h1') token.tag = 'h2'
    if (token.type !== 'heading_open' || (token.tag !== 'h2' && token.tag !== 'h3')) continue

    const text = (tokens[i + 1]?.children ?? [])
      .filter((c) => c.type === 'text' || c.type === 'code_inline')
      .map((c) => c.content)
      .join('')
      .trim()
    const base = slugify(text) || 'secao'
    const n = used.get(base) ?? 0
    used.set(base, n + 1)
    const id = n ? `${base}-${n + 1}` : base
    token.attrSet('id', id)
    if (token.tag === 'h2') toc.push({ id, text })
  }

  return { html: md.renderer.render(tokens, md.options, {}), toc }
}
