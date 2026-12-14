// Formatação e rótulos dos dados do Search Console (sem auto-imports: testável em Node).
import type { RefreshMetrics, RefreshReason } from '~~/shared/types/search-console'

const numberFormatter = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 1 })
const integerFormatter = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 0 })

export const formatSearchNumber = (value: number | null | undefined): string => numberFormatter.format(typeof value === 'number' && Number.isFinite(value) ? value : 0)
export const formatSearchInteger = (value: number | null | undefined): string => integerFormatter.format(typeof value === 'number' && Number.isFinite(value) ? value : 0)
export const formatCtr = (value: number): string => `${formatSearchNumber(value * 100)}%`

/** Motivo legível de uma atualização, compartilhado pelo painel e pela execução. */
export function refreshReasonLabel(reason: RefreshReason | string, metrics: RefreshMetrics | null = null): string {
  if (reason === 'clicks_drop') {
    if (metrics && metrics.clicks_prev > 0) {
      const drop = Math.max(0, ((metrics.clicks_prev - metrics.clicks_now) / metrics.clicks_prev) * 100)
      return `Cliques caíram ${Math.round(drop)}%`
    }
    return 'Cliques em queda'
  }
  if (reason === 'position_drop') {
    if (metrics && metrics.position_now != null && metrics.position_prev != null) {
      const drop = Math.max(0, metrics.position_now - metrics.position_prev)
      return `Posição média piorou ${formatSearchNumber(drop)} ${drop === 1 ? 'posição' : 'posições'}`
    }
    return 'Posição média em queda'
  }
  if (reason === 'manual') return 'Atualização pedida manualmente'
  return 'Artigo desatualizado'
}

/** Variação percentual; sem base anterior válida não existe comparação. */
export function searchPercentChange(now: number, previous: number): number | null {
  if (previous <= 0) return null
  return ((now - previous) / previous) * 100
}

export function signedSearchNumber(value: number): string {
  return `${value > 0 ? '+' : ''}${formatSearchNumber(value)}`
}
