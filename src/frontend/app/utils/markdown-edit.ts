// Transformações de texto da barra do editor Markdown. Puras: recebem o texto e a
// seleção e devolvem o novo texto e a nova seleção (o componente só aplica).

export interface Edit {
  value: string
  start: number
  end: number
}

/**
 * Envolve a seleção (negrito, itálico). Sem seleção insere um marcador e seleciona
 * o texto de exemplo. Se a seleção já está envolvida, desfaz (alterna).
 */
export function wrapSelection(value: string, start: number, end: number, before: string, after = before, placeholder = 'texto'): Edit {
  const sel = value.slice(start, end)
  if (value.slice(start - before.length, start) === before && value.slice(end, end + after.length) === after && before) {
    return {
      value: value.slice(0, start - before.length) + sel + value.slice(end + after.length),
      start: start - before.length,
      end: end - before.length,
    }
  }
  const text = sel || placeholder
  const out = value.slice(0, start) + before + text + after + value.slice(end)
  return { value: out, start: start + before.length, end: start + before.length + text.length }
}

/** Limites das linhas tocadas pela seleção. */
function lineRange(value: string, start: number, end: number): [number, number] {
  const from = value.lastIndexOf('\n', start - 1) + 1
  // Seleção que termina logo após um \n não inclui a linha seguinte.
  const stop = end > start && value[end - 1] === '\n' ? end - 1 : end
  const nl = value.indexOf('\n', stop)
  return [from, nl === -1 ? value.length : nl]
}

/** Aplica um prefixo por linha (lista, citação). Se todas já o têm, remove (alterna). */
export function prefixLines(value: string, start: number, end: number, prefix: (i: number) => string, detect: RegExp): Edit {
  const [from, to] = lineRange(value, start, end)
  const lines = value.slice(from, to).split('\n')
  const allHave = lines.every((l) => detect.test(l))
  const next = lines.map((l, i) => (allHave ? l.replace(detect, '') : prefix(i) + l.replace(detect, '')))
  const out = next.join('\n')
  return { value: value.slice(0, from) + out + value.slice(to), start: from, end: from + out.length }
}

export const bulletList = (v: string, s: number, e: number) => prefixLines(v, s, e, () => '- ', /^\s*[-*+]\s+/)
export const orderedList = (v: string, s: number, e: number) => prefixLines(v, s, e, (i) => `${i + 1}. `, /^\s*\d+\.\s+/)
export const quote = (v: string, s: number, e: number) => prefixLines(v, s, e, () => '> ', /^\s*>\s?/)

/** Título nível 2 ou 3 na(s) linha(s) da seleção; repetir o mesmo nível remove. */
export function heading(value: string, start: number, end: number, level: 2 | 3): Edit {
  const marker = '#'.repeat(level)
  const [from, to] = lineRange(value, start, end)
  const lines = value.slice(from, to).split('\n')
  const same = lines.every((l) => l.startsWith(`${marker} `))
  const next = lines.map((l) => {
    const bare = l.replace(/^#{1,6}\s+/, '')
    return same ? bare : `${marker} ${bare}`
  })
  const out = next.join('\n')
  return { value: value.slice(0, from) + out + value.slice(to), start: from, end: from + out.length }
}

/** Link: usa a seleção como texto e deixa a URL selecionada para colar/digitar. */
export function link(value: string, start: number, end: number): Edit {
  const text = value.slice(start, end) || 'texto do link'
  const url = 'https://'
  const out = `${value.slice(0, start)}[${text}](${url})${value.slice(end)}`
  const urlStart = start + text.length + 3
  return { value: out, start: urlStart, end: urlStart + url.length }
}

/** Insere um bloco (tabela, imagem) numa linha própria, separado por linhas em branco. */
export function insertBlock(value: string, start: number, end: number, block: string): Edit {
  const beforeText = value.slice(0, start)
  const afterText = value.slice(end)
  const lead = beforeText === '' || beforeText.endsWith('\n\n') ? '' : beforeText.endsWith('\n') ? '\n' : '\n\n'
  const trail = afterText === '' || afterText.startsWith('\n\n') ? '' : afterText.startsWith('\n') ? '\n' : '\n\n'
  const out = beforeText + lead + block + trail + afterText
  const caret = beforeText.length + lead.length + block.length
  return { value: out, start: caret, end: caret }
}

export const TABLE_TEMPLATE = '| Coluna 1 | Coluna 2 | Coluna 3 |\n| --- | --- | --- |\n| Valor | Valor | Valor |\n| Valor | Valor | Valor |'

export const table = (v: string, s: number, e: number) => insertBlock(v, s, e, TABLE_TEMPLATE)

export const DIAGRAM_TEMPLATE = '```mermaid\nflowchart LR\n  A[Etapa 1] --> B[Etapa 2] --> C[Etapa 3]\n```\n\nResuma em uma frase o que o diagrama mostra.'

export const CALLOUT_TEMPLATE = '> [!DICA]\n> Texto da dica.'

export const diagram = (v: string, s: number, e: number) => insertBlock(v, s, e, DIAGRAM_TEMPLATE)

export const callout = (v: string, s: number, e: number) => insertBlock(v, s, e, CALLOUT_TEMPLATE)

/** `![alt](url)` com o alt escapado (colchetes quebrariam a sintaxe). */
export function imageMarkdown(alt: string, url: string): string {
  return `![${alt.replace(/[[\]]/g, '')}](${url})`
}

/** Nome do arquivo -> alt legível: "foto-equipe_01.png" -> "foto equipe 01". */
export function altFromFilename(name: string): string {
  return name.replace(/\.[^.]+$/, '').replace(/[-_]+/g, ' ').trim()
}
