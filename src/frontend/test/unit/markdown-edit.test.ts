import { describe, expect, it } from 'vitest'
import {
  altFromFilename,
  bulletList,
  heading,
  imageMarkdown,
  insertBlock,
  link,
  orderedList,
  quote,
  table,
  diagram,
  callout,
  DIAGRAM_TEMPLATE,
  CALLOUT_TEMPLATE,
  wrapSelection,
} from '../../app/utils/markdown-edit'

describe('wrapSelection', () => {
  it('envolve a seleção e a mantém selecionada', () => {
    const r = wrapSelection('um texto aqui', 3, 8, '**')
    expect(r.value).toBe('um **texto** aqui')
    expect(r.value.slice(r.start, r.end)).toBe('texto')
  })
  it('sem seleção insere exemplo selecionado', () => {
    const r = wrapSelection('', 0, 0, '*')
    expect(r.value).toBe('*texto*')
    expect(r.value.slice(r.start, r.end)).toBe('texto')
  })
  it('alterna: seleção já envolvida é desfeita', () => {
    const r = wrapSelection('um **texto** aqui', 5, 10, '**')
    expect(r.value).toBe('um texto aqui')
    expect(r.value.slice(r.start, r.end)).toBe('texto')
  })
})

describe('linhas', () => {
  it('título: troca o nível existente e alterna', () => {
    expect(heading('Olá', 0, 0, 2).value).toBe('## Olá')
    expect(heading('### Olá', 2, 2, 2).value).toBe('## Olá')
    expect(heading('## Olá', 0, 0, 2).value).toBe('Olá')
  })
  it('lista com marcadores em várias linhas', () => {
    const v = 'a\nb\nc'
    expect(bulletList(v, 0, v.length).value).toBe('- a\n- b\n- c')
    expect(bulletList('- a\n- b', 0, 7).value).toBe('a\nb')
  })
  it('lista numerada numera por linha; só toca as linhas selecionadas', () => {
    const v = 'x\na\nb\ny'
    const r = orderedList(v, 2, 5)
    expect(r.value).toBe('x\n1. a\n2. b\ny')
  })
  it('citação', () => {
    expect(quote('frase', 0, 0).value).toBe('> frase')
    expect(quote('> frase', 0, 0).value).toBe('frase')
  })
})

describe('link, bloco e imagem', () => {
  it('link usa a seleção como texto e seleciona a URL', () => {
    const r = link('veja o site', 7, 11)
    expect(r.value).toBe('veja o [site](https://)')
    expect(r.value.slice(r.start, r.end)).toBe('https://')
  })
  it('insertBlock separa por linhas em branco', () => {
    expect(insertBlock('antes\ndepois', 5, 5, 'X').value).toBe('antes\n\nX\n\ndepois')
    expect(insertBlock('', 0, 0, 'X').value).toBe('X')
    expect(insertBlock('texto', 5, 5, 'X').value).toBe('texto\n\nX')
  })
  it('tabela', () => {
    const r = table('', 0, 0)
    expect(r.value.split('\n')).toHaveLength(4)
    expect(r.value).toContain('| --- |')
  })
  it('imagem escapa colchetes do alt; alt a partir do nome do arquivo', () => {
    expect(imageMarkdown('a [b]', 'https://x/y.webp')).toBe('![a b](https://x/y.webp)')
    expect(altFromFilename('foto-equipe_01.png')).toBe('foto equipe 01')
  })
})

describe('diagrama e destaque', () => {
  it('diagram insere template mermaid com linha de resumo', () => {
    const r = diagram('', 0, 0)
    expect(r.value).toBe(DIAGRAM_TEMPLATE)
    expect(r.value.startsWith('```mermaid\nflowchart')).toBe(true)
    expect(r.value.split('\n\n').length).toBe(2)
  })

  it('callout insere > [!DICA] em bloco próprio', () => {
    const r = callout('abc', 3, 3)
    expect(r.value).toBe(`abc\n\n${CALLOUT_TEMPLATE}`)
    expect(CALLOUT_TEMPLATE.startsWith('> [!DICA]')).toBe(true)
  })
})
