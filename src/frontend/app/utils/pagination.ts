// Tamanho de página do backend (PageNumberPagination em api/endpoints/articles.py).
export const PAGE_SIZE = 12

export function totalPages(count: number, pageSize = PAGE_SIZE): number {
  return Math.max(1, Math.ceil(count / pageSize))
}

/** Lê `?pagina=` tolerando lixo: qualquer coisa que não seja inteiro >= 1 vira 1. */
export function parsePage(value: unknown): number {
  const raw = Array.isArray(value) ? value[0] : value
  const page = Number.parseInt(String(raw ?? ''), 10)
  return Number.isFinite(page) && page >= 1 ? page : 1
}

/** Primeira query string de um parâmetro de rota, ou undefined. */
export function queryString(value: unknown): string | undefined {
  const raw = Array.isArray(value) ? value[0] : value
  return typeof raw === 'string' && raw.trim() ? raw.trim() : undefined
}
