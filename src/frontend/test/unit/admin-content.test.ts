import { describe, expect, it } from 'vitest'
import {
  buildArticlePayload,
  buildCasePayload,
  displayStatus,
  emptyArticleForm,
  emptyCaseForm,
  formatBytes,
  isoToLocalInput,
  listStateToQuery,
  localInputToIso,
  parseListQuery,
  readingMinutes,
  slugFromTitle,
  validateCase,
} from '../../app/utils/admin-content'
import { wordCount } from '../../app/utils/seo'

describe('datetime-local <-> ISO em America/Sao_Paulo', () => {
  it('ISO UTC vira horário de São Paulo (UTC-3)', () => {
    expect(isoToLocalInput('2026-12-11T15:30:00Z')).toBe('2026-12-11T12:30')
    expect(isoToLocalInput('2026-12-12T01:00:00Z')).toBe('2026-12-11T22:00')
  })
  it('local vira ISO UTC (+3h), independente do fuso da máquina', () => {
    expect(localInputToIso('2026-12-11T12:30')).toBe('2026-12-11T15:30:00.000Z')
    expect(localInputToIso('2026-12-11T23:00')).toBe('2026-12-12T02:00:00.000Z')
  })
  it('ida e volta preserva o valor', () => {
    const local = '2027-03-05T08:15'
    expect(isoToLocalInput(localInputToIso(local))).toBe(local)
  })
  it('data impossível e espaços', () => {
    expect(localInputToIso('2026-02-31T10:00')).toBeNull()
    expect(localInputToIso(' 2026-12-12T09:00 ')).toBe('2026-12-12T12:00:00.000Z')
    expect(isoToLocalInput('lixo')).toBe('')
  })
  it('vazio e inválido', () => {
    expect(isoToLocalInput(null)).toBe('')
    expect(isoToLocalInput('lixo')).toBe('')
    expect(localInputToIso('')).toBeNull()
    expect(localInputToIso('amanhã')).toBeNull()
  })
})

describe('displayStatus', () => {
  const now = Date.parse('2026-12-11T12:00:00Z')
  it('publicado com data futura é agendado', () => {
    expect(displayStatus('published', '2026-12-12T12:00:00Z', now)).toBe('scheduled')
  })
  it('publicado no passado ou sem data continua publicado', () => {
    expect(displayStatus('published', '2026-12-10T12:00:00Z', now)).toBe('published')
    expect(displayStatus('published', null, now)).toBe('published')
  })
  it('outros status não mudam, mesmo com data futura', () => {
    expect(displayStatus('draft', '2030-01-01T00:00:00Z', now)).toBe('draft')
  })
})

describe('helpers de texto', () => {
  it('slugFromTitle tira acentos e pontuação', () => {
    expect(slugFromTitle('Como vender mais? Guia 2026!')).toBe('como-vender-mais-guia-2026')
    expect(slugFromTitle('  ')).toBe('')
  })
  it('contagem de palavras e tempo de leitura (mínimo 1 min, 200 ppm)', () => {
    expect(wordCount('## Título\n\nUm **texto** curto')).toBe(4)
    expect(readingMinutes('')).toBe(1)
    expect(readingMinutes(Array(401).fill('palavra').join(' '))).toBe(3)
  })
  it('formatBytes', () => {
    expect(formatBytes(512)).toBe('512 B')
    expect(formatBytes(2048)).toBe('2 KB')
    expect(formatBytes(1.5 * 1024 * 1024)).toBe('1,5 MB')
  })
})

describe('buildArticlePayload', () => {
  const base = () => ({ ...emptyArticleForm(), title: 'T', slug: 't', content: 'c', status: 'draft' as const })

  it('criação: omite slug vazio, imagem vira null, published_at só quando publicado', () => {
    const p = buildArticlePayload({ ...base(), slug: '', published_at: '2026-12-11T12:00' })
    expect(p).not.toHaveProperty('slug')
    expect(p).not.toHaveProperty('published_at')
    expect(p.cover_image_url).toBeNull()
    const pub = buildArticlePayload({ ...base(), status: 'published', published_at: '2026-12-11T12:00' })
    expect(pub.published_at).toBe('2026-12-11T15:00:00.000Z')
  })
  it('PATCH envia só o que mudou', () => {
    const b = base()
    expect(buildArticlePayload({ ...b, title: 'Novo' }, b)).toEqual({ title: 'Novo' })
    expect(buildArticlePayload({ ...b, cover_image_url: '' }, { ...b, cover_image_url: 'https://x.com/a.webp' })).toEqual({ cover_image_url: null })
    expect(buildArticlePayload({ ...b, tags: ['a'] }, b)).toEqual({ tags: ['a'] })
  })
  it('PATCH publicando junta a data escolhida; sem data deixa o backend usar agora', () => {
    const b = base()
    expect(buildArticlePayload({ ...b, status: 'published', published_at: '2026-12-11T12:00' }, b)).toEqual({
      status: 'published',
      published_at: '2026-12-11T15:00:00.000Z',
    })
    expect(buildArticlePayload({ ...b, status: 'published' }, b)).toEqual({ status: 'published' })
  })
  it('PATCH: apagar a data de um artigo publicado envia published_at null', () => {
    const b = { ...base(), status: 'published' as const, published_at: '2099-01-01T12:00' }
    expect(buildArticlePayload({ ...b, published_at: '' }, b)).toEqual({ published_at: null })
  })
  it('PATCH: apagar a data de um artigo não publicado não envia nada', () => {
    const b = { ...base(), status: 'draft' as const, published_at: '2099-01-01T12:00' }
    expect(buildArticlePayload({ ...b, published_at: '' }, b)).toEqual({})
  })
  it('PATCH voltando a rascunho nunca envia published_at (o backend recusa)', () => {
    const b = { ...base(), status: 'published' as const, published_at: '2026-12-11T12:00' }
    expect(buildArticlePayload({ ...b, status: 'draft' }, b)).toEqual({ status: 'draft' })
  })
})

describe('case', () => {
  it('valida citação, destaque e posição', () => {
    const f = { ...emptyCaseForm(), customer_name: 'Ana', quote: 'x'.repeat(601), highlight_label: 'em vendas', position: -1 }
    expect(Object.keys(validateCase(f)).sort()).toEqual(['highlight', 'position', 'quote'])
    expect(validateCase({ ...f, quote: 'ok', highlight: '+38%', position: 0 })).toEqual({})
  })
  it('payload: fotos vazias viram null; PATCH só o diferente', () => {
    const b = { ...emptyCaseForm(), customer_name: 'Ana', quote: 'q' }
    expect(buildCasePayload(b).photo_url).toBeNull()
    expect(buildCasePayload({ ...b, quote: 'novo' }, b)).toEqual({ quote: 'novo' })
    expect(buildCasePayload({ ...b, photo_url: '' }, { ...b, photo_url: 'https://x.com/a.webp' })).toEqual({ photo_url: null })
  })
})

describe('estado da lista na URL', () => {
  it('parse com padrões e valores inválidos', () => {
    expect(parseListQuery({})).toEqual({ page: 1, search: '', status: '', origin: '', category: '', ordering: '-updated_at' })
    expect(parseListQuery({ page: '0', ordering: 'hack' }).page).toBe(1)
    expect(parseListQuery({ page: '3', ordering: 'title', search: ' x ' })).toMatchObject({ page: 3, ordering: 'title', search: 'x' })
  })
  it('query omite padrões', () => {
    expect(listStateToQuery(parseListQuery({}))).toEqual({})
    expect(listStateToQuery(parseListQuery({ page: '2', status: 'draft', ordering: '-published_at' }))).toEqual({
      page: '2',
      status: 'draft',
      ordering: '-published_at',
    })
  })
})
