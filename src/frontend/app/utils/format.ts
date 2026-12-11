// Data em America/Sao_Paulo fixo: o SSR roda em UTC e o navegador no fuso de
// quem lê; sem fixar, um artigo publicado às 23h sai com dias diferentes no
// HTML e na hidratação.
const dateFormatter = new Intl.DateTimeFormat('pt-BR', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  timeZone: 'America/Sao_Paulo',
})

/** "11 de dez. de 2026"; vazio quando não há data. */
export function formatDate(iso: string | null | undefined): string {
  if (!iso) return ''
  const date = new Date(iso)
  return Number.isNaN(date.getTime()) ? '' : dateFormatter.format(date)
}

/** "1 min de leitura"; o backend nunca manda menos que 1, mas o front não confia. */
export function readingTimeLabel(minutes: number): string {
  return `${Math.max(1, Math.round(minutes || 0))} min de leitura`
}
