import { describe, expect, it } from 'vitest'
import { renderArticle, slugify } from '../../app/utils/markdown'

describe('slugify', () => {
  it.each([
    ['Objeção de preço?', 'objecao-de-preco'],
    ['  O que medir  ', 'o-que-medir'],
    ['CRM: 5 dicas!', 'crm-5-dicas'],
    ['???', ''],
  ])('%s -> %s', (input, out) => expect(slugify(input)).toBe(out))
})

describe('renderArticle', () => {
  it('renderiza Markdown básico', () => {
    const { html } = renderArticle('Texto com **negrito** e *ênfase*.\n\n- um\n- dois')
    expect(html).toContain('<strong>negrito</strong>')
    expect(html).toContain('<em>ênfase</em>')
    expect(html).toContain('<li>um</li>')
  })

  it('escapa HTML cru: nada de <script> vindo do texto', () => {
    const { html } = renderArticle('<script>alert(1)</script>\n\n<img src=x onerror=alert(1)>')
    expect(html).not.toContain('<script>')
    expect(html).not.toContain('<img src=x')
    expect(html).toContain('&lt;script&gt;')
  })

  it.each(['javascript:alert(1)', 'JAVASCRIPT:alert(1)', 'vbscript:msgbox(1)', 'data:text/html;base64,PHNjcmlwdD4='])(
    'não gera link com %s',
    (href) => {
      const { html } = renderArticle(`[clique](${href})`)
      expect(html).not.toMatch(/<a /)
    },
  )

  it('link externo abre em nova aba sem opener; interno não', () => {
    const { html } = renderArticle('[fora](https://example.com) e [dentro](/artigos/x)')
    expect(html).toContain('<a href="https://example.com" target="_blank" rel="noopener noreferrer">fora</a>')
    expect(html).toContain('<a href="/artigos/x">dentro</a>')
  })

  it('imagem preguiçosa e com alt', () => {
    const { html } = renderArticle('![Funil de vendas](https://cdn.example.com/f.png)')
    expect(html).toContain('alt="Funil de vendas"')
    expect(html).toContain('loading="lazy"')
    expect(html).toContain('decoding="async"')
  })

  it('tabela embrulhada para rolar no celular', () => {
    const { html } = renderArticle('| a | b |\n| - | - |\n| 1 | 2 |')
    expect(html).toMatch(/^<div class="table-wrap"><table>/)
    expect(html.trim()).toMatch(/<\/table><\/div>$/)
  })

  it('h2/h3 ganham id; sumário só com os h2', () => {
    const { html, toc } = renderArticle('## Primeira parte\n\ntexto\n\n### Detalhe\n\n## Objeção de `preço`')
    expect(html).toContain('<h2 id="primeira-parte">')
    expect(html).toContain('<h3 id="detalhe">')
    expect(toc).toEqual([
      { id: 'primeira-parte', text: 'Primeira parte' },
      { id: 'objecao-de-preco', text: 'Objeção de preço' },
    ])
  })

  it('ids repetidos ganham sufixo', () => {
    const { toc } = renderArticle('## Exemplo\n\n## Exemplo\n\n## Exemplo')
    expect(toc.map((t) => t.id)).toEqual(['exemplo', 'exemplo-2', 'exemplo-3'])
  })

  it('subtítulo sem texto útil vira "secao"', () => {
    expect(renderArticle('## ???').toc[0]!.id).toBe('secao')
  })

  it('h1 no corpo vira h2: o título da página é o único h1', () => {
    const { html, toc } = renderArticle('# Título repetido\n\ntexto')
    expect(html).not.toContain('<h1')
    expect(html).toContain('<h2 id="titulo-repetido">Título repetido</h2>')
    expect(toc).toHaveLength(1)
  })

  it('aceita conteúdo vazio', () => {
    expect(renderArticle('')).toEqual({ html: '', toc: [] })
  })
})

describe('diagramas e destaques', () => {
  it('cerca mermaid vira figure com o fonte escapado', () => {
    const { html } = renderArticle('Intro.\n\n```mermaid\nflowchart LR\n  A[<b>] --> B\n```\n\nResumo.')
    expect(html).toContain('<figure class="diagram" data-diagram><pre class="mermaid-src">flowchart LR')
    expect(html).toContain('A[&lt;b&gt;] --&gt; B')
    expect(html).not.toContain('<b>')
  })

  it.each([
    ['DICA', 'dica', 'Dica'],
    ['ATENCAO', 'atencao', 'Atenção'],
    ['ATENÇÃO', 'atencao', 'Atenção'],
    ['EXEMPLO', 'exemplo', 'Exemplo'],
  ])('[!%s] vira aside callout', (marker, cls, title) => {
    const { html } = renderArticle(`> [!${marker}]\n> Texto **forte**.`)
    expect(html).toContain(`<aside class="callout callout-${cls}" role="note">`)
    expect(html).toContain(`<p class="callout-title">${title}</p>`)
    expect(html).toContain('Texto <strong>forte</strong>.')
    expect(html).not.toContain('[!')
    expect(html).toContain('</aside>')
    expect(html).not.toContain('<blockquote')
  })

  it('marcador na mesma linha do texto', () => {
    const { html } = renderArticle('> [!DICA] Use isso.')
    expect(html).toContain('callout-dica')
    expect(html).toContain('Use isso.')
  })

  it('marcador desconhecido vira blockquote comum sem o marcador', () => {
    const { html } = renderArticle('> [!NOTA]\n> Texto.')
    expect(html).toContain('<blockquote>')
    expect(html).not.toContain('aside')
    expect(html).not.toContain('[!NOTA]')
    expect(html).toContain('Texto.')
  })

  it('blockquote comum não muda', () => {
    expect(renderArticle('> citação').html).toContain('<blockquote>')
  })
})

describe('callout line breaks', () => {
  it('keeps each line of a callout on its own line', () => {
    const { html } = renderArticle('Texto.\n\n> [!EXEMPLO]\n> Cliente: "Tá caro."\n> Vendedor: "Caro comparado com o quê?"')
    expect(html).toMatch(/Tá caro\.&quot;<br>\s*Vendedor/)
  })

  it('does not add breaks to plain blockquotes', () => {
    const { html } = renderArticle('> linha um\n> linha dois')
    expect(html).not.toContain('<br>')
  })
})
