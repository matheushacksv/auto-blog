import { describe, expect, it } from 'vitest'
import {
  articleCountLabel, authorLink, avatarImageStyle, dragFocus, normalizeFocus, authorPersonLd, buildPersonaPayload, compatiblePersonas, deletePersonaWarning,
  effectivePersonaCategory, emptyPersonaForm, personaAllowsCategory, personaToForm, profilePageLd, randomPoolPersonas, validatePersona,
} from '../../app/utils/personas'
import { authorPath } from '../../shared/utils/url'
import { buildWorkflowPayload, emptyWorkflowForm, validateWorkflowForm, workflowToForm } from '../../app/utils/workflows'
import { buildArticlePayload, emptyArticleForm } from '../../app/utils/admin-content'
import { buildSitemap } from '../../server/utils/sitemap'
import { workflowFx } from '../workflows-fixtures'
import { marketingRef, personaFx, vendasRef } from '../personas-fixtures'

const abs = (p: string) => `https://blog.test${p}`

describe('compatibilidade persona/categoria', () => {
  const livre = personaFx({ name: 'Livre' })
  const vendas = personaFx({ name: 'Vendas', categories: [vendasRef] })
  const inativa = personaFx({ name: 'Inativa', is_active: false })
  const all = [livre, vendas, inativa]

  it('lista vazia aceita qualquer categoria; com restrição só as listadas; sem categoria só sem restrição', () => {
    expect(personaAllowsCategory(livre, 9)).toBe(true)
    expect(personaAllowsCategory(livre, null)).toBe(true)
    expect(personaAllowsCategory(vendas, 1)).toBe(true)
    expect(personaAllowsCategory(vendas, 2)).toBe(false)
    expect(personaAllowsCategory(vendas, null)).toBe(false)
  })

  it('opções do artigo/fluxo fixo: ativas e compatíveis', () => {
    expect(compatiblePersonas(all, 1).map((p) => p.name)).toEqual(['Livre', 'Vendas'])
    expect(compatiblePersonas(all, 2).map((p) => p.name)).toEqual(['Livre'])
    expect(compatiblePersonas(all, null).map((p) => p.name)).toEqual(['Livre'])
  })

  it('sorteio só inclui ativas ligadas explicitamente à categoria', () => {
    expect(randomPoolPersonas(all, 1).map((p) => p.name)).toEqual(['Vendas'])
    expect(randomPoolPersonas(all, 2)).toEqual([])
    expect(randomPoolPersonas(all, null)).toEqual([])
  })

  it('categoria efetiva do sorteio: o campo, senão a do fluxo', () => {
    expect(effectivePersonaCategory(3, 1)).toBe(3)
    expect(effectivePersonaCategory(null, 1)).toBe(1)
    expect(effectivePersonaCategory(null, null)).toBeNull()
  })
})

describe('formulário da persona', () => {
  it('valida nome, limites e LinkedIn', () => {
    const f = { ...emptyPersonaForm(), bio: 'x'.repeat(801), role: 'y'.repeat(101), linkedin_url: 'linkedin.com/in/x' }
    expect(validatePersona(f)).toEqual({
      name: 'Informe o nome.',
      role: 'Máximo de 100 caracteres.',
      bio: 'Máximo de 800 caracteres.',
      linkedin_url: 'Informe um endereço começando com https://.',
    })
    expect(validatePersona({ ...emptyPersonaForm(), name: 'Ana', linkedin_url: 'https://linkedin.com/in/ana' })).toEqual({})
  })

  it('POST envia tudo, com URLs vazias como null e slug vazio omitido', () => {
    expect(buildPersonaPayload({ ...emptyPersonaForm(), name: ' Ana ', category_ids: [1] })).toEqual({
      name: 'Ana', role: '', bio: '', avatar_url: null, avatar_focus: { x: 50, y: 50, zoom: 1 }, linkedin_url: null, category_ids: [1], is_active: true,
    })
  })

  it('PATCH envia só o que mudou', () => {
    const base = personaToForm(personaFx({ name: 'Ana', slug: 'ana', avatar_url: 'https://x/a.png', categories: [vendasRef] }))
    expect(buildPersonaPayload({ ...base }, base)).toEqual({})
    expect(buildPersonaPayload({ ...base, avatar_url: '', category_ids: [], is_active: false }, base)).toEqual({
      avatar_url: null, category_ids: [], is_active: false,
    })
  })

  it('textos de contagem e exclusão', () => {
    expect([0, 1, 4].map(articleCountLabel)).toEqual(['Nenhum artigo', '1 artigo', '4 artigos'])
    expect(deletePersonaWarning(0)).toContain('Nenhum artigo')
    expect(deletePersonaWarning(1)).toBe('1 artigo ficará sem persona e voltará a mostrar o usuário como autor.')
    expect(deletePersonaWarning(3)).toBe('3 artigos ficarão sem persona e voltarão a mostrar o usuário como autor.')
  })
})

describe('assinatura do fluxo (formulário)', () => {
  it('payload só leva o campo do modo escolhido', () => {
    const f = { ...emptyWorkflowForm(), name: 'F', persona_mode: 'fixed' as const, persona_id: 4, persona_category_id: 2 }
    expect(buildWorkflowPayload(f)).toMatchObject({ persona_mode: 'fixed', persona_id: 4, persona_category_id: null })
    expect(buildWorkflowPayload({ ...f, persona_mode: 'random' })).toMatchObject({ persona_mode: 'random', persona_id: null, persona_category_id: 2 })
    expect(buildWorkflowPayload({ ...f, persona_mode: 'none' })).toMatchObject({ persona_mode: 'none', persona_id: null, persona_category_id: null })
  })

  it('lê o fluxo do backend; ausente = sem persona', () => {
    expect(workflowToForm(workflowFx()).persona_mode).toBe('none')
    const f = workflowToForm(workflowFx({ persona_mode: 'random', persona_category_id: 2 }))
    expect([f.persona_mode, f.persona_category_id]).toEqual(['random', 2])
  })

  it('valida persona fixa (obrigatória e compatível) e categoria do sorteio', () => {
    const base = { ...emptyWorkflowForm(), name: 'F', category_id: 2, steps: [] }
    const vendas = personaFx({ name: 'Vendas', categories: [vendasRef] })
    expect(validateWorkflowForm({ ...base, persona_mode: 'fixed' }, [], [vendas]).form.persona_id).toBe('Escolha a persona.')
    expect(validateWorkflowForm({ ...base, persona_mode: 'fixed', persona_id: vendas.id }, [], [vendas]).form.persona_id).toContain('não assina a categoria do fluxo')
    expect(validateWorkflowForm({ ...base, persona_mode: 'fixed', persona_id: vendas.id, category_id: 1 }, [], [vendas]).form.persona_id).toBeUndefined()
    expect(validateWorkflowForm({ ...base, category_id: null, persona_mode: 'random' }).form.persona_category_id).toBeDefined()
    expect(validateWorkflowForm({ ...base, persona_mode: 'random' }).form.persona_category_id).toBeUndefined()
  })
})

describe('artigo: persona_id no payload', () => {
  it('criação sem persona omite o campo; com persona envia', () => {
    expect(buildArticlePayload({ ...emptyArticleForm(), title: 'T', content: 'c' })).not.toHaveProperty('persona_id')
    expect(buildArticlePayload({ ...emptyArticleForm(), persona_id: 3 })).toHaveProperty('persona_id', 3)
  })
  it('edição envia null ao voltar para "Usuário"', () => {
    const base = { ...emptyArticleForm(), persona_id: 3 }
    expect(buildArticlePayload({ ...base, persona_id: null }, base)).toEqual({ persona_id: null })
  })
})

describe('autor público', () => {
  it('só persona com slug tem link', () => {
    expect(authorLink({ kind: 'persona', slug: 'ana' })).toBe('/autores/ana')
    expect(authorLink({ kind: 'user', slug: null })).toBeNull()
    expect(authorLink({})).toBeNull()
    expect(authorLink(undefined)).toBeNull()
    expect(authorPath('a b')).toBe('/autores/a%20b')
  })

  it('JSON-LD do artigo: Person com url e image da persona; usuário sem eles', () => {
    expect(authorPersonLd({ id: 1, name: 'Ana', slug: 'ana', kind: 'persona', avatar_url: 'https://x/a.png', role: 'CEO' }, abs)).toEqual({
      '@type': 'Person', name: 'Ana', url: 'https://blog.test/autores/ana', image: 'https://x/a.png', jobTitle: 'CEO',
    })
    expect(authorPersonLd({ id: 1, name: 'Equipe' }, abs)).toEqual({ '@type': 'Person', name: 'Equipe' })
    expect(authorPersonLd({ id: 1, name: 'Grupo Enriquecedor', kind: 'user' }, abs)['@type']).toBe('Organization')
  })

  it('JSON-LD ProfilePage com mainEntity Person', () => {
    const ld = profilePageLd({ id: 1, name: 'Ana', slug: 'ana', role: 'CEO', bio: 'Bio', avatar_url: null, linkedin_url: 'https://linkedin.com/in/ana' }, abs)
    expect(ld).toMatchObject({
      '@type': 'ProfilePage',
      url: 'https://blog.test/autores/ana',
      mainEntity: { '@type': 'Person', name: 'Ana', jobTitle: 'CEO', description: 'Bio', sameAs: ['https://linkedin.com/in/ana'] },
    })
    expect((ld.mainEntity as Record<string, unknown>).image).toBeUndefined()
  })

  it('sitemap lista /autores/{slug} com lastmod', () => {
    const xml = buildSitemap('https://blog.test', [{ path: authorPath('ana'), lastmod: '2026-12-10T12:00:00Z' }])
    expect(xml).toContain('<loc>https://blog.test/autores/ana</loc>')
    expect(xml).toContain('<lastmod>2026-12-10T12:00:00.000Z</lastmod>')
  })
})

describe('enquadramento da foto', () => {
  it('normaliza ausente/inválido e limita faixas', () => {
    expect(normalizeFocus()).toEqual({ x: 50, y: 50, zoom: 1 })
    expect(normalizeFocus({ x: -5, y: 140, zoom: 9 })).toEqual({ x: 0, y: 100, zoom: 3 })
    expect(normalizeFocus({ x: Number.NaN, zoom: 0.2 })).toEqual({ x: 50, y: 50, zoom: 1 })
  })
  it('estilo da imagem', () => {
    expect(avatarImageStyle({ x: 20, y: 80, zoom: 2 })).toEqual({ objectPosition: '20% 80%', transform: 'scale(2)', transformOrigin: '20% 80%' })
  })
  it('arrastar para a direita/baixo diminui x/y; clamp 0–100', () => {
    const start = { x: 50, y: 50, zoom: 1 }
    expect(dragFocus(start, 10, 0, 100)).toEqual({ x: 40, y: 50, zoom: 1 })
    expect(dragFocus(start, 0, 20, 100, 200)).toEqual({ x: 50, y: 40, zoom: 1 })
    expect(dragFocus(start, -1000, 1000, 100)).toEqual({ x: 100, y: 0, zoom: 1 })
  })
  it('personaToForm usa o padrão sem focus e o PATCH só leva o foco se mudou', () => {
    const base = personaToForm({ ...personaFx(), avatar_focus: undefined } as never)
    expect(base.avatar_focus).toEqual({ x: 50, y: 50, zoom: 1 })
    expect(buildPersonaPayload({ ...base, avatar_focus: { x: 10, y: 50, zoom: 2 } }, base)).toEqual({ avatar_focus: { x: 10, y: 50, zoom: 2 } })
  })
})
