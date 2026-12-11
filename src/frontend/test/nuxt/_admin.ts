// Apoio dos testes das telas de conteúdo do admin.
import type { VueWrapper } from '@vue/test-utils'
import { vi } from 'vitest'
import { createError, type H3Event } from 'h3'
import type { ArticleDetail } from '../../shared/types/api'
import { articleFactory } from '../fixtures'

type W = VueWrapper<any>

/** Acha o controle pelo texto do <label> (o AdminField liga label e controle por id). */
export function byLabel(w: W, text: string | RegExp) {
  const label = w.findAll('label').find((l) => (typeof text === 'string' ? l.text().replace(/\s*\*$/, '') === text : text.test(l.text())))
  if (!label) throw new Error(`label não encontrado: ${text}`)
  const el = w.find(`[id="${label.attributes('for')}"]`)
  if (!el.exists()) throw new Error(`controle de "${text}" não encontrado`)
  return el
}

export const button = (w: W, text: string | RegExp) => {
  const b = w.findAll('button, a.btn').find((x) => (typeof text === 'string' ? x.text() === text : text.test(x.text())))
  if (!b) throw new Error(`botão não encontrado: ${text}`)
  return b
}

export function articleDetail(over: Partial<ArticleDetail> = {}): ArticleDetail {
  return {
    ...articleFactory({ origin: 'human', status: 'draft', published_at: null, slug: 'meu-artigo', title: 'Meu artigo' }),
    content: '## Início\n\nTexto.',
    meta_description: 'Descrição.',
    sources: [],
    created_at: '2026-12-01T12:00:00Z',
    updated_at: '2026-12-10T12:00:00Z',
    ...over,
  }
}

export function apiError(statusCode: number, data: unknown) {
  return createError({ statusCode, data })
}

export const methodOf = (e: H3Event) => e.method

/** XHR falso: o upload do admin usa XMLHttpRequest, que o ambiente de teste não liga ao h3 em memória. */
export class FakeXHR {
  static sent: { url: string; file: File | null; field: string | null }[] = []
  static result: () => { status: number; body: unknown } = () => ({
    status: 201,
    body: { id: 1, url: 'https://cdn.test/img.webp', width: 800, height: 600, size: 2048, content_type: 'image/webp', original_name: 'img.png', created_at: '2026-12-11T12:00:00Z' },
  })
  upload: { onprogress?: (e: unknown) => void } = {}
  onload?: () => void
  onerror?: () => void
  status = 0
  responseText = ''
  responseType = ''
  private url = ''
  open(_m: string, url: string) { this.url = url }
  send(form: FormData) {
    const [field, file] = [...form.entries()][0] ?? [null, null]
    FakeXHR.sent.push({ url: this.url, file: file as File | null, field: field as string | null })
    this.upload.onprogress?.({ lengthComputable: true, loaded: 1, total: 2 })
    queueMicrotask(() => {
      const r = FakeXHR.result()
      this.status = r.status
      this.responseText = JSON.stringify(r.body)
      this.onload?.()
    })
  }
}
export function installFakeXHR() {
  FakeXHR.sent = []
  vi.stubGlobal('XMLHttpRequest', FakeXHR)
}

export function pickFile(input: ReturnType<W['find']>, file: File) {
  Object.defineProperty(input.element, 'files', { value: [file], configurable: true })
  return input.trigger('change')
}
