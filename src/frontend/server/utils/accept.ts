interface Range {
  type: string
  q: number
  order: number
}

function parseAccept(header: string): Range[] {
  return header
    .split(',')
    .map((part, order) => {
      const [type = '', ...params] = part.trim().split(';')
      const qParam = params.map((p) => p.trim()).find((p) => /^q=/i.test(p))
      const q = qParam ? Number.parseFloat(qParam.slice(2)) : 1
      return { type: type.trim().toLowerCase(), q: Number.isFinite(q) ? q : 0, order }
    })
    .filter((r) => r.type)
}

/**
 * True quando o cliente pede Markdown de forma explícita e o prefere ao HTML.
 * Curinga (asterisco/asterisco) e `text/*` não contam: navegadores e curl sem -H mandam curinga e
 * devem continuar recebendo a página. Empate de q: vale quem veio primeiro.
 */
export function prefersMarkdown(accept: string | null | undefined): boolean {
  if (!accept) return false
  const ranges = parseAccept(accept)
  const md = ranges.find((r) => r.type === 'text/markdown')
  if (!md || md.q <= 0) return false
  const html = ranges.find((r) => r.type === 'text/html')
  const wildcard = ranges.find((r) => r.type === 'text/*') ?? ranges.find((r) => r.type === '*/*')
  const htmlRange = html ?? wildcard
  if (!htmlRange) return true
  if (md.q !== htmlRange.q) return md.q > htmlRange.q
  return html ? md.order < html.order : true
}
