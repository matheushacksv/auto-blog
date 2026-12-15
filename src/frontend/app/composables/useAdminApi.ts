import { shrinkImageForUpload } from '~/utils/media'
import type { AdminUser } from '~~/shared/types/admin'
import { loginLocation } from '~/utils/admin'
import { parseApiError } from '~/utils/admin-errors'

/** Erro de API já traduzido: `message` em pt-BR e `fields` para pintar os campos do formulário. */
export class AdminApiError extends Error {
  constructor(
    public status: number,
    message: string,
    public fields: Record<string, string> = {},
    /** Código estável do backend (`slug_conflict`...), quando conhecido. */
    public code?: string,
    /** Campo do formulário a que o erro se refere, quando o backend o informa. */
    public field?: string,
  ) {
    super(message)
    this.name = 'AdminApiError'
  }
}

interface RequestOptions {
  body?: unknown
  query?: Record<string, string | number | boolean | null | undefined>
  /** Permite cancelar a requisição (AbortController). */
  signal?: AbortSignal
}

/** Remove chaves vazias da query para não mandar `?status=` ao Django. */
function cleanQuery(query: RequestOptions['query']) {
  if (!query) return undefined
  return Object.fromEntries(Object.entries(query).filter(([, v]) => v !== undefined && v !== null && v !== ''))
}

/**
 * Cliente da API de administração. Fala com o BFF `/admin-api/**`, que
 * injeta o token (cookie httpOnly) e repassa ao Django em `/api/**`:
 * `get('/articles')` -> Django `GET /api/articles`. O JS nunca vê o token.
 *
 * - 401 limpa a sessão local e leva ao login (`?next=` com a tela atual).
 * - Qualquer falha vira `AdminApiError` (mensagem pt-BR + erros por campo).
 *
 * @example
 * const api = useAdminApi()
 * const { items, count } = await api.get<AdminPage<Article>>('/articles', { query: { status: 'draft', page: 1 } })
 *
 * @example
 * try {
 *   await api.post('/articles', { title: '' })
 * } catch (e) {
 *   if (e instanceof AdminApiError) {
 *     errors.value = e.fields            // { title: 'Campo obrigatório.' } -> <AdminField :error="errors.title">
 *     toast.error(e.message)
 *   }
 * }
 *
 * @example
 * const media = await api.upload<Media>(file, (pct) => (progress.value = pct)) // POST /media, campo "file"
 */
export function useAdminApi() {
  const user = useState<AdminUser | null>('adminUser', () => null)
  const route = useRoute()

  async function fail(status: number, body: unknown): Promise<never> {
    const parsed = parseApiError(status, body)
    if (status === 401) {
      user.value = null
      if (route.path !== '/admin/login') await navigateTo(loginLocation(route.fullPath))
    }
    throw new AdminApiError(status, parsed.message, parsed.fields, parsed.code, parsed.field)
  }

  async function request<T>(method: string, path: string, opts: RequestOptions = {}): Promise<T> {
    try {
      return await $fetch<T>(path, {
        baseURL: '/admin-api',
        method: method as 'GET',
        body: opts.body as Record<string, unknown> | undefined,
        query: cleanQuery(opts.query),
        signal: opts.signal,
      })
    } catch (e) {
      const err = e as { response?: { status: number }; statusCode?: number; data?: unknown }
      return fail(err.response?.status ?? err.statusCode ?? 0, err.data)
    }
  }

  /**
   * Envia um arquivo (multipart) com progresso de upload (fetch não tem; usa XHR).
   * `path` padrão `/media`, campo `file`; `fields` acrescenta campos de texto.
   */
  function upload<T>(
    file: File | Blob,
    onProgress?: (percent: number) => void,
    opts: { path?: string; field?: string; fields?: Record<string, string> } = {},
  ): Promise<T> {
    // Imagens vão para /media: fotos grandes são reduzidas no navegador antes (ver shrinkImageForUpload).
    const prepared = file instanceof File && (opts.path ?? '/media') === '/media' ? shrinkImageForUpload(file) : Promise.resolve(file)
    return prepared.then((body) => new Promise<T>((resolve, reject) => {
      const form = new FormData()
      form.append(opts.field ?? 'file', body)
      for (const [k, v] of Object.entries(opts.fields ?? {})) form.append(k, v)
      const xhr = new XMLHttpRequest()
      xhr.open('POST', `/admin-api${opts.path ?? '/media'}`)
      xhr.responseType = 'text'
      xhr.upload.onprogress = (ev) => {
        if (ev.lengthComputable) onProgress?.(Math.round((ev.loaded / ev.total) * 100))
      }
      xhr.onerror = () => fail(0, null).catch(reject)
      xhr.onload = () => {
        let body: unknown = null
        try {
          body = xhr.responseText ? JSON.parse(xhr.responseText) : null
        } catch { /* corpo não-JSON: cai na mensagem do status */ }
        if (xhr.status >= 200 && xhr.status < 300) resolve(body as T)
        else fail(xhr.status, body).catch(reject)
      }
      xhr.send(form)
    }))
  }

  return {
    request,
    get: <T>(path: string, opts?: Pick<RequestOptions, 'query'>) => request<T>('GET', path, opts),
    post: <T>(path: string, body?: unknown) => request<T>('POST', path, { body }),
    put: <T>(path: string, body?: unknown) => request<T>('PUT', path, { body }),
    patch: <T>(path: string, body?: unknown) => request<T>('PATCH', path, { body }),
    del: <T>(path: string) => request<T>('DELETE', path),
    upload,
  }
}
