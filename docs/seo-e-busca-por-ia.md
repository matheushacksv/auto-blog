# SEO e busca por IA embutidos em todos os agentes

Objetivo: todo artigo gerado (job individual ou etapa de fluxo) segue boas práticas de
SEO e de GEO (ser encontrado, entendido e citado por ChatGPT, Claude, Perplexity, AI
Overviews), **independente das instruções que o usuário escreve no painel**. As regras
vivem no código, não no campo `instructions` do agente.

## Backend (`src/backend`)

### 1. Regras fixas no prompt de sistema — `apps/agents/writer.py`

`build_system_prompt(brief)` ganha um bloco constante `SEO_GEO_RULES` (definido como
constante do módulo), anexado **depois** do bloco `<instrucoes>` do usuário e das regras
gerais, com precedência declarada: "Estas regras de formato valem sempre; a linha
editorial acima define tom, público e assunto, mas não as remove." Conteúdo das regras
(em português, conciso):

- Escolha uma palavra-chave principal (termo que o leitor buscaria) e use-a de forma
  natural no título, no primeiro parágrafo, em ao menos um `##` e na `meta_description`.
  Sem repetição forçada.
- Título: até 60 caracteres sempre que possível, específico, com a palavra-chave no início.
- `meta_description`: 120–155 caracteres, com a palavra-chave e um benefício claro.
- Abertura: o primeiro parágrafo responde diretamente à pergunta central do tema em
  2–3 frases (resposta que uma IA possa citar sozinha).
- Estrutura: `##` e `###` descritivos (muitos em forma de pergunta), parágrafos curtos
  (até 4 frases), listas e tabelas quando comparar itens; nunca H1 no corpo.
- Frases citáveis: definições objetivas ("X é ..."), números com unidade e data, e a
  origem de cada dado mencionada no próprio parágrafo (ex.: "segundo o IBGE (2025)").
  Nunca inventar dados, fontes ou URLs.
- Links externos: quando houver notas de pesquisa com URLs, linke 2–5 fontes primárias
  em Markdown no ponto em que o dado aparece. Só URLs presentes nas notas de pesquisa ou
  nos documentos de referência.
- Links internos: ver item 2.
- Termine com a seção `## Perguntas frequentes` contendo 3 a 5 perguntas, cada uma como
  `### <pergunta?>` seguida de uma resposta de 2–4 frases, autossuficiente. Formato
  exato, porque o frontend gera o JSON-LD `FAQPage` a partir dele.
- Antes do FAQ, uma seção curta de conclusão com os pontos-chave.
- Tags: termos de busca reais, minúsculas, sem `#`.

Como `AgnoArticleWriter._run()` usa `build_system_prompt` em todas as chamadas, isso
cobre job individual e todas as etapas textuais dos fluxos (research/draft/rewrite/review).

### 2. Links internos — `WritingBrief.internal_links`

- Novo campo `internal_links: list[dict[str, str]]` (`{"title", "url"}`), default vazio,
  `repr=False`.
- Preenchido em `apps/agents/services.py` (onde hoje monta `avoid_titles`) e em
  `apps/workflows/worker.py` / `runner.py` (`StepRequest` ganha o mesmo campo e repassa
  ao brief): artigos **publicados** do blog, mais recentes primeiro, até 20, `url` =
  `/artigos/<slug>` (caminho relativo). Use um helper único (ex.:
  `apps/articles/services.py::internal_link_candidates(limit=20)`) para os dois pontos.
- Prompt de escrita (`build_writing_prompt`) e de reescrita do fluxo recebem o bloco
  "Artigos do blog para links internos (use 2–4 realmente relacionados, com o caminho
  exato; se nenhum for relacionado, não force):" listando `- [título](/artigos/slug)`.
  Delimitado como dados.
- Não confundir com `avoid_titles` (que continua existindo para evitar repetição).

### 3. Revisão do fluxo avalia SEO — `apps/workflows/runner.py`

Prompt da etapa `review`: a nota 0–100 passa a ponderar precisão e clareza (60%) e
SEO/GEO (40%), conferindo explicitamente: palavra-chave no título/1º parágrafo/H2,
tamanho de título e meta description, resposta direta na abertura, subtítulos
descritivos, fontes citadas no texto, links internos quando houver candidatos, e a seção
`## Perguntas frequentes` no formato exigido. `issues` deve listar o que faltou para que
a etapa `rewrite` corrija. Prompt de `rewrite` reforça: manter/corrigir os requisitos de
SEO e o formato do FAQ.

### 4. Pós-validação leve (sem nova chamada de LLM)

Em um helper puro (ex.: `apps/agents/seo.py`), aplicado ao `GeneratedArticle` antes de
salvar (job e fluxo):
- `meta_description` > 155 chars: corta na última palavra inteira ≤ 155 e remove
  pontuação solta no fim.
- tags: minúsculas, sem `#`, sem duplicadas, no máximo 6.
- remove um `# H1` inicial do `content` se o modelo repetir o título.
Não rejeita o artigo por SEO; só normaliza.

### Testes (pytest)
- `build_system_prompt` contém as regras mesmo com `instructions` vazio ou contraditório.
- `build_writing_prompt` inclui links internos quando há candidatos e omite o bloco
  quando não há.
- helper de candidatos: só publicados, ordem, limite, formato do `url`.
- job e fluxo repassam `internal_links` ao brief (usar o fake runner/writer existentes).
- prompt de review menciona os critérios de SEO.
- normalização do `seo.py` (casos de borda: meta exatamente 155, sem espaço, tags
  repetidas, H1 inicial).
Nenhuma chamada real a provedores.

## Frontend (`src/frontend`)

### 5. JSON-LD `FAQPage` — `app/pages/artigos/[slug].vue`
- Util puro `extractFaq(markdown)` (ex.: `app/utils/faq.ts`): encontra a seção
  `## Perguntas frequentes` (case-insensitive, aceita "Perguntas Frequentes" e "FAQ"),
  coleta cada `### pergunta` + texto até o próximo `###`/`##`, converte a resposta para
  texto puro (sem Markdown/links), ignora perguntas sem resposta. Retorna `[]` se não
  houver seção.
- Quando há ≥ 1 item, adiciona `<script type="application/ld+json" key="ld-faq">` com
  `@type: FAQPage` e `mainEntity: [{ '@type': 'Question', name, acceptedAnswer: {
  '@type': 'Answer', text } }]`, usando o helper `jsonLd` existente.

### 6. `BlogPosting` mais rico
- `author`: se o nome do autor não for o nome da marca, `@type: Person`; senão
  `Organization`. Usar o que a API já devolve (sem mudar backend).
- adicionar `citation`: lista das URLs de `article.sources` (se houver).
- `isAccessibleForFree: true`.

### 7. Versão Markdown / llms-full
- Conferir que `/artigos/<slug>.md` e `llms-full.txt` incluem as fontes do artigo ao
  final (`## Fontes` com a lista de URLs). Se já incluírem, não mudar.

### Testes (vitest)
- `extractFaq`: seção presente, ausente, variações de título, resposta com Markdown,
  pergunta vazia.
- página do artigo renderiza `ld-faq` só quando há FAQ; `author` Person/Organization;
  `citation`.
- `bun run test` e `bun run typecheck` limpos.

## Fora de escopo
Nada de mudança de modelo do banco, nada de nova chave de API, nada de chamada real de
LLM nos testes, nenhuma alteração no texto que o usuário salva em `instructions`.
