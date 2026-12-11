/** Escapa texto para XML (conteúdo e atributos). Remove caracteres de controle proibidos pelo XML 1.0. */
export function xmlEscape(value: unknown): string {
  return String(value ?? '')
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F￾￿]/g, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;')
}

/** Data RFC 822 (RSS exige); string vazia quando a data não existe ou é inválida. */
export function rfc822(date: string | null | undefined): string {
  if (!date) return ''
  const d = new Date(date)
  return Number.isNaN(d.getTime()) ? '' : d.toUTCString()
}

/** Data W3C (ISO 8601) para <lastmod>; vazia quando inválida. */
export function w3cDate(date: string | null | undefined): string {
  if (!date) return ''
  const d = new Date(date)
  return Number.isNaN(d.getTime()) ? '' : d.toISOString()
}
