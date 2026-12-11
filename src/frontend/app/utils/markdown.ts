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
