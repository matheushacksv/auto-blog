# Elementos visuais nos artigos: diagramas e blocos de destaque

Objetivo: os artigos ganham elementos visuais inerentes a **todos os agentes** (regra de sistema,
independente do prompt do painel), sem exagero. São dois tipos:

1. **Diagramas Mermaid**: fluxograma, mapa mental, linha do tempo e pizza, escritos como texto no
   markdown e desenhados no navegador.
2. **Blocos de destaque**: Dica, Atenção e Exemplo.

Ilustrações geradas por IA no meio do texto ficam **fora** desta rodada.

## Limites (valem para todos)

| Elemento | Máximo por artigo | Observações |
|---|---|---|
| Diagrama Mermaid | **2** | Zero é aceitável. Use só quando explicar melhor que o texto: processo, sequência, estrutura ou proporção. |
| Bloco de destaque | **3** | Zero é aceitável. Nunca dois seguidos. |

Regras de posição e conteúdo:

- Nenhum diagrama ou destaque antes do primeiro parágrafo, que é a resposta direta, nem dentro
  da seção `## Perguntas frequentes`.
- Cada diagrama tem **no máximo 12 nós ou itens** e rótulos curtos, de até 5 palavras.
- **Logo abaixo** de cada diagrama vem um parágrafo comum que resume em texto o que ele mostra.
  Isso serve para SEO, para busca por IA e para acessibilidade.
- Tipos de diagrama permitidos, pela primeira palavra do bloco:
  - `flowchart` (ou `graph`);
  - `mindmap`;
  - `timeline`;
  - `pie`.

  Qualquer outro tipo é descartado.

## Sintaxe no markdown

### Diagrama

````markdown
```mermaid
flowchart LR
  A[Lead] --> B[Qualificação] --> C[Proposta] --> D[Fechamento]
```

O funil tem quatro etapas, e cada passagem exige um critério claro...
````

### Blocos de destaque

Use blockquote no estilo GitHub, com o marcador na primeira linha:

```markdown
> [!DICA]
> Texto da dica.

> [!ATENCAO]
> Texto do alerta.

> [!EXEMPLO]
> Cliente: "Tá caro."
> Vendedor: "Caro comparado com o quê?"
```

- Tipos válidos: `DICA`, `ATENCAO` e `EXEMPLO`. O backend também aceita `ATENÇÃO`, com cedilha
  e til, e o normaliza para `ATENCAO`.
- Um marcador desconhecido vira um blockquote comum: o marcador é removido e o texto fica.

## Backend (`src/backend`)

### 1. Regras de sistema: `apps/agents/writer.py`

- Criar a constante `VISUAL_RULES`, em pt-BR, com:
  - os limites acima;
  - os tipos permitidos;
  - a sintaxe exata;
  - os exemplos mínimos;
  - a regra do parágrafo de resumo depois de cada diagrama.
- Acrescentar a constante em `build_system_prompt`, junto de `SEO_GEO_RULES` e `STYLE_RULES`,
  para valer em todas as etapas: rascunho, reescrita e atualização.
- Deixar claro na regra:
  - visual é **opcional** e só entra quando ajuda;
  - artigo prático normalmente tem 0 ou 1 diagrama;
  - não decore: nada de diagrama que repete uma lista simples.
- Na revisão (`apps/workflows/runner.py`, prompt de `REVIEW`), acrescentar uma frase:
  - avalie se cada diagrama e cada destaque ajudam;
  - liste em `issues` o que for excessivo, decorativo, confuso ou sem resumo em texto;
  - penalize o excesso na nota de clareza.

### 2. Normalização determinística: `apps/agents/seo.py` → `normalize_generated_article`

Aplicada a todo artigo **gerado**, ou seja, criado, reescrito ou atualizado. Edições manuais no
admin **não** passam por aqui.

- Diagramas, ou seja, blocos ` ```mermaid `. **Removido** é o bloco inteiro: as cercas e o
  conteúdo. O texto em volta fica intacto. Um bloco é removido quando:
  - o tipo não é permitido;
  - tem mais de 40 linhas;
  - contém `%%{`, que é diretiva de init, `click`, `<script`, `javascript:` ou `href`;
  - está antes do fim do primeiro parágrafo ou dentro de `## Perguntas frequentes`;
  - excede os 2 primeiros diagramas válidos.
- Blocos de destaque:
  - os 3 primeiros válidos ficam;
  - os excedentes viram blockquote comum, sem o marcador;
  - um tipo desconhecido vira blockquote comum;
  - destaques dentro de `## Perguntas frequentes` viram blockquote comum.
- Função pura `extract_visuals(markdown) -> {"diagrams": [...], "callouts": [...]}`, reutilizada
  pela análise. Cada item informa tipo, posição (índice da linha) e se é válido.

### 3. Análise ao vivo: `apps/articles/analysis.py`

- Novo check `visuals`, com rótulo «Elementos visuais» e peso 4. O status depende dos números:

  | Situação | Status |
  |---|---|
  | Até 2 diagramas e até 3 destaques, todos válidos, cada diagrama seguido de parágrafo de texto | `ok` |
  | Zero diagramas e zero destaques | `ok`, com detalhe «Sem elementos visuais (opcional).» |
  | Excesso, diagrama sem resumo, tipo inválido ou destaques seguidos | `warn` |
  | Nunca | `fail` |

- O detalhe informa as contagens, por exemplo «1 diagrama, 2 destaques.», e o primeiro problema.

### 4. Testes

Tudo sem chamar LLM:

- `VISUAL_RULES` presente no system prompt;
- a frase de visuais presente no prompt de revisão;
- normalização: limites, tipos inválidos, diretivas proibidas, FAQ, primeiro parágrafo, marcador
  desconhecido, `ATENÇÃO` com acento;
- o check `visuals` da análise.

## Frontend (`src/frontend`)

### 1. Render do markdown: `app/utils/markdown.ts`, usado pelo blog e pelos previews

- Cerca `mermaid`:
  - renderiza `<figure class="diagram" data-diagram><pre class="mermaid-src">…</pre></figure>`,
    com o texto escapado;
  - o código-fonte fica no HTML, legível para crawlers e IAs.
- Blockquote cujo primeiro parágrafo começa com `[!DICA]`, `[!ATENCAO]`, `[!ATENÇÃO]` ou
  `[!EXEMPLO]`:
  - vira `<aside class="callout callout-dica|atencao|exemplo" role="note">`;
  - o título é «Dica», «Atenção» ou «Exemplo», e o marcador é removido;
  - um marcador desconhecido vira um blockquote normal, sem o marcador;
  - a regra deve ser compatível com `html: false`.

### 2. Desenho dos diagramas: `app/components/ArticleBody.vue`

- Ao montar e quando o `html` mudar:
  - se houver `.mermaid-src`, fazer `import('mermaid')` dinâmico, que só carrega em artigos com
    diagrama;
  - `initialize({ startOnLoad: false, securityLevel: 'strict', theme: 'base', themeVariables })`,
    com as cores da marca: verde floresta, menta e tinta. Usar as variáveis CSS existentes; não
    criar uma paleta nova.
  - renderizar cada bloco para SVG dentro da `figure`.
- Se o render falhar, esconder a `figure`. O parágrafo de resumo cobre o conteúdo.
- O SVG precisa:
  - ser responsivo, com `max-width: 100%`;
  - rolar na horizontal dentro da `figure` quando for largo;
  - ter `role="img"` e `aria-label` gerado pelo tipo, por exemplo «Fluxograma».
- O mesmo componente atende ao blog público e ao preview do editor e da fila de revisão.

### 3. Estilo dos blocos de destaque

- Cada tipo tem cor e ícone do design system existente:
  - Dica: verde;
  - Atenção: âmbar, `--a-warn`;
  - Exemplo: azul ou neutro, `--a-info`.
- Aparecem no blog público e nos previews. Precisam de contraste AA e não podem estourar a
  largura no celular.

### 4. Editor: `AdminMarkdownEditor.vue`

- Botões na barra:
  - «Diagrama» insere um template `flowchart` curto, seguido de uma linha de resumo;
  - «Destaque» insere `> [!DICA]` com um texto.
- Respeitar `insertBlock`, que já existe em `markdown-edit.ts`.

### 5. Painel de análise

- O check `visuals` vem da API e entra na lista com os outros. Se o painel tiver lista fixa de
  checks, incluir a nova chave.

### 6. Testes (vitest)

- O render da cerca mermaid gera a `figure` com o texto escapado.
- Os destaques geram os três tipos, e um marcador desconhecido vira blockquote.
- `ArticleBody` chama o render com o `mermaid` mockado e esconde a `figure` quando o render falha.
- Os botões do editor inserem os templates.

## Fora do escopo

- Ilustrações por IA no meio do texto.
- Validar a sintaxe Mermaid no backend: o navegador valida e esconde a `figure` se falhar.
- Converter artigos antigos.
