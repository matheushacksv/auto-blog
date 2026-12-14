# Editor com análise ao vivo, calendário editorial e simulação de fluxo

Itens da rodada: (13) editor com prévia e painel de SEO e clichês ao vivo, (14) calendário
editorial e (15) simulação do fluxo sem custo.

## Backend (`src/backend`)

### B1. Análise de artigo — `POST /api/articles/analyze` (staff)

Entrada: `{title, excerpt, meta_description, content, tags: [], slug?: str|null}`.
Não grava nada.

Saída:

```json
{ "score": 0-100,
  "word_count": int, "reading_minutes": int,
  "checks": [ { "key": str, "label": str (pt-BR), "status": "ok"|"warn"|"fail",
                "detail": str (pt-BR, curto), "weight": int } ],
  "slop": { "hits": [{phrase, count}], "penalty": int },
  "focus_keyword": str|null,
  "faq": [{question}],
  "links": { "internal": int, "external": int, "broken_internal": [path] } }
```

Os checks são determinísticos e sem LLM. Reaproveite `apps/agents/seo.py` e
`apps/agents/slop.py`. Lista de checks:

- `title_length`: título de 30–60 caracteres.
- `meta_length`: meta description de 120–155 caracteres.
- `focus_keyword`: palavra-chave principal.
  - Heurística: o n-grama (1–3 palavras, sem stopwords pt-BR) mais frequente no título que
    também aparece no conteúdo.
  - O check confere se ela aparece no título, no primeiro parágrafo, em ao menos um `##` e
    na meta.
- `direct_answer`: o primeiro parágrafo tem 25–80 palavras.
- `headings`: há ≥ 2 `##`, sem H1 no corpo, sem pulo de nível (`###` sem um `##` antes).
- `paragraphs`: nenhum parágrafo passa de 120 palavras. O detalhe diz quantos passam.
- `faq`: há a seção `## Perguntas frequentes` com 3–5 `###`.
- `internal_links`: há ≥ 2 links `/artigos/...`.
  - `broken_internal` lista os slugs que não existem ou não estão publicados.
- `external_sources`: há ≥ 1 link http(s) externo.
- `slop`: há 0 clichês. Até 2 rende `warn`; mais que isso, `fail`.
- `length`: o conteúdo tem 600 palavras ou mais. Abaixo disso, `warn`.
- `tags`: há de 3 a 6 tags.

`score` é a média ponderada, em que `ok` vale 1, `warn` vale 0,5 e `fail` vale 0.
Responda em menos de 100 ms para textos de 5000 palavras. Valide o tamanho com o mesmo
limite do `ArticleIn`.

### B2. Calendário — `GET /api/calendar?start=YYYY-MM-DD&end=YYYY-MM-DD` (staff)

O intervalo vai até 62 dias. Fora disso, responda 422 `invalid_range`. A saída é
`{"events": [...]}` em ordem cronológica. Cada evento tem esta forma:

```json
{ "id": "kind:pk[:iso]", "kind": "published"|"scheduled"|"agent_run"|"workflow_run"|"waiting_approval",
  "at": iso datetime, "title": str, "subtitle": str|null,
  "status": str|null, "link": "/admin/...", "projected": bool }
```

Fontes de cada tipo:

- `published`: artigos publicados no período (`published_at`), com link para
  `/admin/artigos/<slug>`.
- `scheduled`: artigos com `published_at` no futuro, dentro do período.
- `agent_run` (projected): ocorrências da cron dos agentes ativos, que não sejam "só em
  fluxos", dentro do período e só a partir de agora. Use o mesmo helper de cron do
  `apps/agents/scheduling.py`. Limite: 31 ocorrências por agente.
  - Os jobs já criados (pending, running, succeeded, failed) do período também entram, com
    `projected=false` e o status.
- `workflow_run`: o mesmo, para fluxos ativos com cron e para os `WorkflowRun` do período.
  O subtítulo é o nome do fluxo e o modo ("Atualização" quando for refresh).
- `waiting_approval`: runs aguardando aprovação, posicionados em `waiting_until` ou, sem
  prazo, em "agora".

Horários em America/Sao_Paulo. Garanta que não haja N+1: no máximo cerca de 10 queries.

### B3. Simulação — `POST /api/workflows/simulate` (staff)

Entrada: `{steps: [...mesmo formato do editor/WorkflowIn.steps], mode: "new"|"refresh",
scenario: {...}}`. Ela permite simular um fluxo **não salvo**. Também existe
`POST /api/workflows/{id}/simulate`, que recebe `{scenario}` e usa os passos salvos.

`scenario`:

- `review_scores: [int]`: notas por visita à revisão, em ordem. Quando acabam, repete a
  última. Padrão: `[85]`.
- `approvals: ["approve"|"changes"|"reject"|"timeout"]`: uma decisão por visita à aprovação.
  Padrão: `["approve"]`.
- `has_cover: bool`: padrão `true`.
- `penalties: int`: pontos descontados de cada nota, simulando clichês e falta de fontes.
  Padrão: `0`.

A simulação **não toca o banco**, a não ser na leitura de agentes e credenciais. **Não chama
LLM.** Ela usa o mesmo avaliador de transições e as mesmas regras de `max_visits` do worker.
Extraia uma função pura compartilhada para não duplicar a lógica. Se hoje ela estiver
acoplada ao worker, refatore de forma que o worker use a mesma função, e cubra com os
testes existentes.

Saída:

```json
{ "valid": bool, "problems": [...mesmo formato de workflow_problems],
  "path": [ { "index": int, "step_key", "step_name", "kind", "visit": int,
              "vars": {score?, approved?, word_count?, has_cover?, iteration},
              "decision": str|null, "next": step_key|"end",
              "reason": str (pt-BR: "nota 62 < 80 → Reescrever") } ],
  "outcome": "published"|"scheduled"|"review"|"draft"|"nothing_to_refresh"|"loop_limit",
  "summary": str (pt-BR),
  "warnings": [str] }
```

`warnings` é em pt-BR e cobre:

- etapas inalcançáveis;
- uma etapa sem agente onde ele é exigido;
- um provedor sem chave cadastrada, apontando qual;
- uma etapa de capa sem chave da OpenAI;
- loop que só termina pelo `max_visits`;
- fluxo sem etapa de publicação.

Limite de segurança: 100 passos. Ao atingir, `outcome` vale `loop_limit`.

### Testes do backend (pytest)

- **Analyze:** cada check (ok, warn e fail), palavra-chave, link quebrado, desempenho
  (5000 palavras) e o 403 para quem não é staff.
- **Calendário:** cada tipo de evento, projeção de cron, exclusão de "só em fluxos", o
  intervalo inválido e a contagem de queries (`django_assert_max_num_queries`).
- **Simulação:**
  - caminho feliz e loop de revisão com as notas;
  - aprovação changes, reject e timeout;
  - `max_visits` e `loop_limit`;
  - um fluxo não salvo com problemas;
  - os avisos de chave e de agente;
  - garantir que nada é gravado e nenhum runner é chamado;
  - o worker continua passando nos testes atuais depois da extração da função pura.

## Frontend (`src/frontend`)

### F1. Editor de artigo (`/admin/artigos/novo` e `/admin/artigos/<slug>`)

- **Layout em 2 colunas a partir de 1200 px:**
  - à esquerda, o formulário atual (título, resumo, meta, conteúdo em Markdown com toolbar
    e tags), com a área de texto maior;
  - à direita, um painel fixo (sticky) com abas **Prévia** e **Análise**.
- **Abaixo de 1200 px:** as abas ficam acima do editor, com Escrever, Prévia e Análise.
- **Prévia:** renderiza com o **mesmo** renderer e estilos da página pública
  (`renderArticle` e as classes do artigo), com título e resumo. Atualiza enquanto digita,
  com debounce de 300 ms.
- **Análise:** chama `POST /admin-api/articles/analyze` com debounce de 800 ms e cancela a
  requisição anterior. Mostra:
  - a nota circular de 0 a 100, com cor;
  - a palavra-chave detectada;
  - a lista de checks com ícone ok/warn/fail e detalhe;
  - os clichês encontrados, cada um com um botão que destaca e seleciona a primeira
    ocorrência no textarea;
  - as perguntas do FAQ;
  - os links internos quebrados.
- **Contadores ao vivo nos campos:** título "47/60" e meta "132/155", com cor por faixa.
- **Estado sujo:** mantenha o aviso de saída sem salvar, se já existir, e o comportamento
  atual de salvar.
- **Painel de revisão em `/admin/revisao`:** use a mesma análise ao lado do artigo
  editável.

### F2. Calendário (`/admin/calendario`)

- **Item no menu:** "Calendário", logo depois de "Para revisar".
- **Visão de mês:** grade de 7 colunas (dom–sáb, pt-BR), navegação ‹ mês › e "Hoje".
- **Chips por evento,** com ícone e cor por `kind`:
  - publicado em verde;
  - agendado em azul;
  - execução de agente em roxo;
  - execução de fluxo em laranja;
  - aguardando aprovação em vermelho.
  - Os chips projetados ficam com borda tracejada e texto "previsto".
  - No máximo 3 por dia, com "+N" que abre a lista do dia num popover ou drawer.
- **Clique no chip** leva ao `link`.
- **Filtros** por tipo, com toggles.
- **Legenda.**
- **Mobile (< 768 px):** visão em lista agrupada por dia, sem grade e sem rolagem lateral.
- **Dados:** `GET /admin-api/calendar` com o intervalo visível, incluindo os dias de
  borda.

### F3. Simulação de fluxo (editor de fluxo e página do fluxo)

- **Botão "Simular"** na barra do editor. Ele funciona com o fluxo **não salvo**, usando
  `/workflows/simulate` com os passos atuais.
- **Painel lateral** (ou drawer no mobile) "Simulação":
  - **Cenário:**
    - notas da revisão por visita, como chips editáveis (ex.: 62, 86, com "+");
    - decisões da aprovação por visita, como selects (Aprovar, Pedir ajustes, Rejeitar,
      Expirar);
    - "Desconto por clichês/fontes", um slider de 0 a 40;
    - "Gerar capa ok".
  - **Atalhos de cenário:** "Tudo aprovado" ([90]), "Reprovado e corrigido" ([62, 86]) e
    "Sempre reprovado" ([50]).
  - **Botão "Rodar simulação".**
- **Resultado:**
  - a linha do tempo numerada do `path`, com `reason`;
  - o outcome em destaque;
  - o resumo;
  - os avisos.
- **No canvas do fluxo:**
  - destaque as etapas visitadas, com um badge do número da visita (ex.: "1", "3,5");
  - destaque as setas percorridas;
  - esmaeça o que não foi visitado.
  - "Limpar simulação" volta ao normal.
  - Reuse o `AdminWorkflowDiagram`, adicionando uma prop opcional `highlight`.
- **Sem custo:** deixe claro no painel: "Simulação sem custo: nenhuma IA é chamada".

### Testes do frontend (vitest)

- **Editor:**
  - prévia atualiza;
  - análise com debounce e cancelamento;
  - renderiza os checks;
  - o botão de clichê seleciona o texto;
  - contadores;
  - layout de abas no mobile.
- **Calendário:**
  - grade do mês, chips, "+N", filtros e navegação;
  - lista no mobile;
  - estilo de evento projetado.
- **Simulação:**
  - envia os passos não salvos;
  - renderiza o caminho e o outcome;
  - destaque no diagrama;
  - limpar;
  - atalhos.
- `bun run test` e `bun run typecheck` limpos.

## Restrições

- Nenhuma chamada real a LLM ou ao Google.
- Não ler `.env`.
- Não fazer push.
- Tipos em `shared/types`. Erros novos (`invalid_range`) em `admin-errors.ts`.
