import { describe, expect, it } from 'vitest'
import { ADMIN_NAV, formatDateTime, isNavActive, loginLocation, safeNext } from '../../app/utils/admin'
import { parseApiError } from '../../app/utils/admin-errors'

describe('safeNext (open redirect)', () => {
  it.each([
    ['/admin', '/admin'],
    ['/admin/artigos', '/admin/artigos'],
    ['/admin/artigos?status=draft&page=2', '/admin/artigos?status=draft&page=2'],
    ['/admin/artigos/novo#x', '/admin/artigos/novo#x'],
  ])('aceita %s', (input, out) => expect(safeNext(input)).toBe(out))

  it.each([
    '//evil.com',
    '//admin',
    'https://evil.com',
    'https://evil.com/admin',
    'javascript:alert(1)',
    '/admin/../x',
    '/admin/%2e%2e/x',
    '/admin//evil.com',
    '/admin/..%2f..%2fx',
    '/admin\\evil.com',
    '/admin-api/auth/me',
    '/administrador',
    '/artigos',
    '/admin/login',
    '/admin%00',
    '/admin\n/x',
    '',
    null,
    undefined,
    ['/admin'],
  ])('rejeita %j', (input) => expect(safeNext(input)).toBe('/admin'))
})

describe('loginLocation', () => {
  it('preserva o destino', () => {
    expect(loginLocation('/admin/artigos?x=1')).toBe('/admin/login?next=%2Fadmin%2Fartigos%3Fx%3D1')
  })
  it('destino inválido ou painel vira login limpo', () => {
    expect(loginLocation('/admin')).toBe('/admin/login')
    expect(loginLocation('//evil.com')).toBe('/admin/login')
  })
})

describe('menu', () => {
  const item = (to: string) => ADMIN_NAV.find((i) => i.to === to)!
  it('Painel só no caminho exato; demais também em subpáginas', () => {
    expect(isNavActive(item('/admin'), '/admin')).toBe(true)
    expect(isNavActive(item('/admin'), '/admin/artigos')).toBe(false)
    expect(isNavActive(item('/admin/artigos'), '/admin/artigos/12/editar')).toBe(true)
    expect(isNavActive(item('/admin/artigos'), '/admin/artigos-x')).toBe(false)
  })
  it('mantém a ordem do menu e restringe Administradores a superusuários', () => {
    expect(ADMIN_NAV.map((i) => i.label)).toEqual(['Para revisar', 'Calendário', 'Painel', 'Artigos', 'Cases', 'Categorias', 'Mídia', 'Agentes de IA', 'Personas', 'Fontes', 'Fluxos', 'Execuções', 'Chaves de API', 'Administradores'])
    expect(ADMIN_NAV.find((item) => item.to === '/admin/administradores')?.superuserOnly).toBe(true)
  })
})

describe('formatDateTime', () => {
  it('usa o fuso de São Paulo', () => {
    expect(formatDateTime('2026-12-11T17:30:00Z')).toBe('11/12/2026 14:30')
    expect(formatDateTime(null)).toBe('')
    expect(formatDateTime('xx')).toBe('')
  })
})

describe('parseApiError', () => {
  it('detail string vira a mensagem', () => {
    expect(parseApiError(400, { detail: 'Slug já existe.' })).toEqual({ status: 400, message: 'Slug já existe.', fields: {} })
  })
  it('detail do BFF (h3) em data.detail', () => {
    expect(parseApiError(403, { data: { detail: 'Acesso restrito à equipe' }, message: 'x' }).message).toBe('Acesso restrito à equipe')
  })
  it('lista do Ninja vira erros por campo', () => {
    const r = parseApiError(422, {
      detail: [
        { type: 'missing', loc: ['body', 'payload', 'title'], msg: 'Field required' },
        { type: 'string_too_short', loc: ['body', 'payload', 'slug'], msg: 'x', ctx: { min_length: 3 } },
        { type: 'value_error', loc: ['body', 'payload', 'tags', 0], msg: 'Value error, tag inválida' },
        { type: 'value_error', loc: ['body', 'payload'], msg: 'Value error, datas incoerentes' },
      ],
    })
    expect(r.fields).toEqual({ title: 'Campo obrigatório.', slug: 'Mínimo de 3 caracteres.', tags: 'tag inválida' })
    expect(r.message).toBe('datas incoerentes')
  })
  it('sem corpo cai na mensagem do status; 5xx nunca vaza texto do servidor', () => {
    expect(parseApiError(0, null).message).toMatch(/Sem conexão/)
    expect(parseApiError(401, undefined).message).toMatch(/sessão expirou/)
    expect(parseApiError(500, { detail: 'Traceback secreto' }).message).toBe('Erro no servidor. Tente novamente em instantes.')
  })
  it('erro de serviço: code vira mensagem pt-BR e field vira o campo', () => {
    const r = parseApiError(409, { detail: 'slug already in use', code: 'slug_conflict', field: 'slug' })
    expect(r).toEqual({ status: 409, message: 'Este endereço (slug) já está em uso.', fields: { slug: 'Este endereço (slug) já está em uso.' }, code: 'slug_conflict', field: 'slug' })
  })
  it('erro de serviço sem field: só a mensagem, também no formato do BFF', () => {
    const r = parseApiError(409, { data: { detail: 'only pending jobs can be cancelled (job is running)', code: 'job_not_cancellable' } })
    expect(r.message).toBe('Só execuções na fila podem ser canceladas.')
    expect(r.fields).toEqual({})
    expect(r.code).toBe('job_not_cancellable')
  })
  it('code desconhecido ou ausente: usa o detail do servidor, mas respeita o field', () => {
    expect(parseApiError(422, { detail: 'algo novo', code: 'codigo_novo', field: 'title' })).toMatchObject({ message: 'algo novo', fields: { title: 'algo novo' }, code: 'codigo_novo' })
    expect(parseApiError(422, { detail: 'sem código' }).code).toBeUndefined()
  })
  it('422 de schema: type é o código e o campo vem do código quando o loc é o corpo', () => {
    const r = parseApiError(422, {
      detail: [{ type: 'invalid_cron', loc: ['body', 'payload'], msg: 'Value error, invalid cron expression' }],
    })
    expect(r.code).toBe('invalid_cron')
    expect(r.field).toBe('cron_expression')
    expect(r.fields.cron_expression).toMatch(/Expressão cron inválida/)
    expect(r.message).toMatch(/Expressão cron inválida/)
    const m = parseApiError(422, { detail: [{ type: 'invalid_model', loc: ['body', 'payload', 'model'], msg: 'x' }] })
    expect(m.fields).toEqual({ model: 'O id do modelo não é válido para este provedor.' })
    const h = parseApiError(422, { detail: [{ type: 'highlight_label_requires_highlight', loc: ['body', 'payload'], msg: 'x' }] })
    expect(h.field).toBe('highlight_label')
    expect(parseApiError(422, { detail: [{ type: 'cron_interval_too_short', loc: ['body', 'payload'], msg: 'x' }] }).message).toMatch(/1 hora/)
    expect(parseApiError(422, { detail: [{ type: 'recurring_needs_topics', loc: ['body', 'payload'], msg: 'x' }] }).field).toBe('cron_expression')
  })
  it('validadores sem código (ValueError) ainda são traduzidos', () => {
    const r = parseApiError(422, { detail: [{ type: 'value_error', loc: ['body', 'payload', 'scheduled_for'], msg: 'Value error, scheduled_for cannot be in the past' }] })
    expect(r.fields.scheduled_for).toBe('A data de execução não pode estar no passado.')
  })
  it('erros da aprovação manual têm mensagem própria', () => {
    expect(parseApiError(409, { detail: 'run is not waiting', code: 'run_not_waiting' }).message).toBe('Esta execução não está mais aguardando aprovação.')
    const r = parseApiError(422, { detail: 'comment required', code: 'comment_required', field: 'comment' })
    expect(r.message).toBe('Escreva um comentário para pedir ajustes.')
    expect(r.fields).toEqual({ comment: 'Escreva um comentário para pedir ajustes.' })
  })
})
