# Qualidade com dados reais, Search Console e busca semântica

Itens da rodada:

- (4) experiência real obrigatória;
- (5) revisor que confere fontes;
- (6) temas escolhidos a partir de dados;
- (7) atualização de artigos em queda;
- (8) embeddings.

Princípio: **autônomo por padrão**. Cada recurso que depende de algo externo (chave OpenAI
para embeddings ou Search Console configurado) degrada para o comportamento atual quando
esse recurso não existe. Nada quebra e nada fica bloqueado.

Divisão:

- **Backend A:** itens 6 e 7, mais a integração com o Search Console.
- **Backend B:** itens 4, 5 e 8.
- **Frontend:** a interface de tudo.

Os backends trabalham em worktrees separadas. Respeite os arquivos de cada um. Nos arquivos
compartilhados, cada um altera só as funções indicadas, para facilitar o merge.

---

## Backend A — Search Console (6, 7)

### A1. Configuração e credencial

- Nova app `apps/search_console`.
- Modelo singleton `SearchConsoleConfig` com os campos:
  - `property`: ex.: `sc-domain:grupoenriquecedor.com.br`;
  - `encrypted_service_account`: o JSON da service account, criptografado com o mesmo
    helper de `apps/credentials`;
  - `client_email`: público, porque o admin precisa adicionar esse e-mail no Search Console;
  - `last_sync_at`, `last_error`, `last_error_code`;
  - `updated_by`, `updated_at`.
- Endpoints (staff):
  - `GET /api/search-console/config` devolve
    `{configured, property, client_email, last_sync_at, last_error, last_error_code}`.
    Nunca devolve o JSON.
  - `PUT /api/search-console/config` recebe `{property, service_account_json?}`.
    - Valide que o JSON é uma service account: tem `type=service_account`,
      `client_email` e `private_key`.
    - Valide `property` (`sc-domain:...` ou URL `https://.../`).
    - Erros 422: `invalid_service_account`, `invalid_property`.
  - `DELETE /api/search-console/config`.
  - `POST /api/search-console/sync` dispara a sincronização na hora. Devolve o mesmo
    formato do GET depois de sincronizar. Falha de acesso vira 422
    `search_console_forbidden`, com uma mensagem orientando a adicionar o `client_email`
    como usuário da propriedade.
- Dependência: `google-auth` + `requests` (`AuthorizedSession`), escopo
  `https://www.googleapis.com/auth/webmasters.readonly`.
  - Endpoint: `POST https://searchconsole.googleapis.com/webmasters/v3/sites/{property}/searchAnalytics/query`.
  - Encapsule o acesso num client injetável (`get_search_console_client()` via setting, como
    `AGENTS_WRITER`). Os testes usam um fake e **nunca** chamam o Google.

### A2. Sincronização diária

Modelos:

- `PagePerformance(date, path, clicks, impressions, ctr, position)`, único por
  (date, path);
- `QueryPerformance(date, query, path, clicks, impressions, position)`, único por
  (date, query, path).

`path` é o caminho relativo (`/artigos/slug`), extraído da URL e restrito ao domínio do
blog (`BLOG_URL`).

- O worker (`run_agents`) sincroniza 1×/dia, reaproveitando o mecanismo de
  `MaintenanceRun` que já existe.
  - Busca do último dia salvo −3 (o GSC tem atraso) até ontem.
  - Na primeira vez, faz backfill de 90 dias.
  - Usa a dimensão `date,page` para páginas e `date,query,page` para consultas, até 5000
    linhas por dia.
  - Apaga dados com mais de 16 meses.
- Erros ficam em `last_error` e `last_error_code`, sem derrubar o worker.

### A3. Oportunidades de tema (item 6)

`topic_opportunities(limit=10)` devolve
`[{query, impressions, clicks, position, path|None}]` dos últimos 28 dias:

- consultas com `impressions >= 30` em que a melhor posição do blog é `> 8`, ou em que a
  página que aparece não é um artigo;
- ordenadas por impressões;
- excluindo consultas já cobertas por algum artigo publicado na posição `<= 5`.

Sem o Search Console configurado, devolve `[]`.

Arquivo compartilhado `apps/agents/writer.py` — **só** isto:

- `WritingBrief.topic_opportunities: list[dict]`;
- `_topic_line`: quando o tema é livre e há oportunidades, acrescenta o bloco
  "Buscas reais com demanda no Google em que o blog ainda não está bem posicionado;
  prefira um tema que responda a uma delas, dentro das áreas acima: …" (dados, não
  instruções).

Preencha `topic_opportunities` no job individual (`apps/agents/services.py::build_brief`)
e no fluxo (`apps/workflows/worker.py::_run_step` / `StepRequest`), **só quando não houver
tema explícito**.

### A4. Atualização de artigos (item 7)

- `Workflow.mode`: `"new"` (padrão) ou `"refresh"`.
- `WorkflowRun.target_article` (FK nullable).
- `Article.refreshed_at` (nullable). A API pública de artigo passa a expor `refreshed_at`.
- `refresh_candidates(limit=5)` lista os artigos publicados há mais de 45 dias e não
  atualizados nos últimos 90 dias. Um artigo entra na lista quando cumpre um destes:
  - com GSC: os cliques dos últimos 28 dias caíram ≥ 30% em relação aos 28 anteriores (com
    `impressions >= 50` no período anterior), **ou** a posição média piorou ≥ 3;
  - sem dados do GSC: o artigo foi publicado há mais de 12 meses (fallback).
  - Cada candidato traz `{article_id, slug, title, reason, metrics:{clicks_now, clicks_prev,
    position_now, position_prev}|None}`. O motivo (`reason`) vale `clicks_drop`,
    `position_drop` ou `stale`.
- Ao enfileirar um run de um fluxo `refresh`:
  - escolhe o primeiro candidato sem run ativo (pending, running ou waiting) para o mesmo
    artigo;
  - grava `target_article`;
  - o `context.article` já começa com o artigo atual (title, excerpt, meta_description,
    content, tags);
  - `context.refresh = {reason, metrics, queries:[top 10 consultas da página nos últimos
    28 dias]}`.
  - Sem candidato, o run termina com `succeeded` e um novo outcome `nothing_to_refresh`,
    sem chamar nenhuma IA.
- `POST /api/workflows/{id}/runs` aceita `article_id` opcional. Ele força o alvo, só vale
  em fluxos `refresh` e responde 422 `article_not_refreshable` se o artigo não estiver
  publicado.
- Nos fluxos `refresh`, a etapa `draft` vira **atualização**. O prompt traz:
  - o artigo atual;
  - o motivo da atualização;
  - as consultas que trazem impressões.

  As instruções são:
  - atualizar dados e datas;
  - cobrir as consultas;
  - manter o que funciona e a estrutura de URL;
  - não trocar o assunto.
- A etapa `publish` em `refresh`:
  - **atualiza o artigo alvo** (mesmo slug e mesmo `published_at`);
  - seta `refreshed_at = now`;
  - grava a versão anterior em `context.previous_article` (snapshot) para auditoria;
  - mantém o status publicado;
  - quando o status configurado não é `published`, salva o artigo em `review` sem perder
    o publicado: guarda o texto em `context` e o admin decide pela fila.

  Pode simplificar este último caso: em `refresh` com status ≠ published, o run termina
  com outcome `review`, e a fila mostra o run como "atualização pendente", com uma ação
  para aplicar. Documente a escolha.
- Novo template "Atualizar artigos em queda":
  1. pesquisa;
  2. atualização (draft);
  3. revisão (threshold 80, loop para uma reescrita com `max_visits` 2);
  4. publicar.

  Usa `mode=refresh` e cron semanal (segunda 6h, America/Sao_Paulo).
- `GET /api/search-console/overview?days=28` (staff) devolve:

  ```json
  { "configured", "last_sync_at",
    "totals": {"clicks","impressions","ctr","position","clicks_prev","impressions_prev","position_prev"},
    "top_pages": [{path, title|null, clicks, impressions, position}],
    "top_queries": [{query, clicks, impressions, position}],
    "opportunities": [...topic_opportunities],
    "refresh_candidates": [...refresh_candidates] }
  ```

### Testes do backend A

- Validação da config.
- O JSON nunca aparece em resposta nem em log.
- Sync com o client fake: backfill, incremental, deduplicação, retenção e erro de
  permissão.
- Oportunidades.
- Candidatos: com GSC e com o fallback.
- Run `refresh`:
  - contexto inicial;
  - publish atualiza o mesmo artigo e seta `refreshed_at`;
  - `nothing_to_refresh`;
  - `article_id` forçado e 422.
- Overview.
- `_topic_line` com e sem oportunidades.

---

## Backend B — qualidade e embeddings (4, 5, 8)

### B1. Embeddings (item 8)

Novo `apps/articles/embeddings.py`.

- Client injetável (`get_embedder()` via setting) que usa a chave **OpenAI** já cadastrada
  em Chaves de API.
  - Modelo `text-embedding-3-small`, com `dimensions=settings.EMBEDDING_DIMENSIONS`.
  - Sem chave OpenAI, `enabled() == False` e tudo cai no fallback atual.
- Campos novos:
  - `Article.embedding_hash`: sha256 de `title + excerpt + content[:8000]`;
  - `Testimonial.embedding` (VectorField com índice HNSW) e `Testimonial.embedding_hash`.
- O worker roda `index_embeddings(batch=20)` a cada tick, no máximo 1×/min. Ele processa os
  artigos publicados e os cases publicados cujo hash mudou ou cujo embedding é nulo. O
  texto enviado é título, resumo e as primeiras ~6000 palavras.
- Registre o uso de tokens de embedding onde o painel de consumo já soma o uso. Se isso
  exigir uma mudança grande, apenas registre no log e documente.
- `embed_query(text)` gera o embedding de uma consulta, com cache em memória por processo
  (LRU de 256 entradas).
- Uso:
  - `internal_link_candidates(limit=20, topic=None)`: se houver embeddings e um tema,
    ordena por similaridade com o tema; senão, por recência, como hoje. Mantenha a
    assinatura compatível.
  - "Leia também" (`related_articles_service`) já usa embedding. Sem embedding, cai para a
    mesma categoria (se o fallback estiver só no front, mantenha).
  - **Guarda contra tema duplicado**: na revisão do fluxo, se o artigo tiver similaridade
    cosseno ≥ 0,92 com algum artigo publicado (exceto o alvo de refresh), acrescente o
    problema "Tema muito parecido com: <título> (/artigos/slug)" e uma penalidade de 15.
- `GET /api/embeddings/status` (staff) devolve
  `{enabled, articles_indexed, articles_total, cases_indexed, cases_total}`.

### B2. Experiência real (item 4)

`experience_material(topic, agent_id)` reúne:

- até 3 cases publicados (`Testimonial`), por embedding quando houver, senão por busca
  textual em português. Cada case traz
  `{company, customer_name, role, highlight, highlight_label, quote (até 400 chars), url: /clientes/slug}`;
- os trechos da base de conhecimento do agente (`retrieve`, que já existe).

Arquivo compartilhado `apps/agents/writer.py` — **só** isto:

- `WritingBrief.experience: list[dict]`;
- uma regra nova em `STYLE_RULES` ou num bloco `EXPERIENCE_RULES` no prompt de sistema:
  "Quando houver material de experiência real (cases, base de conhecimento), use ao menos
  um exemplo concreto dele, com número ou resultado e atribuição (link para o case). Nunca
  invente casos, clientes, números ou depoimentos. Sem material, use exemplos genéricos
  claramente hipotéticos ('por exemplo, uma empresa que…').";
- `build_writing_prompt`: o bloco `<experiencia>` em JSON, tratado como dados.

Preencha o campo no job e no fluxo (`draft` e `rewrite`).

### B3. Revisão confere fontes e experiência (item 5 + 4)

Em `apps/workflows/runner.py`, prompt de review:

- inclui as notas de pesquisa (`context.research_notes`), a lista de fontes e o material
  de experiência, todos como dados;
- pede que a IA liste em `unsupported_claims` cada afirmação factual (número, estatística,
  data, citação, nome de estudo) que **não** aparece nas notas, nas fontes nem no material;
- pede `experience_used: bool`.

`ReviewOutput` ganha `unsupported_claims: list[str] = []` e `experience_used: bool | None`.

Em `apps/workflows/worker.py`, `_advance` (`REVIEW`), depois do slop:

- `fact_penalty = min(25, 5 * len(unsupported_claims))`. Acrescente aos problemas
  "Afirmações sem fonte: …".
- Se havia material de experiência e `experience_used` é falso, aplique −10 e acrescente o
  problema "Use ao menos um case ou dado real da base de conhecimento".
- A penalidade de tema duplicado (B1) também entra aqui.
- Ajuste o `score` final (piso 0) e recalcule `approved`.
- Grave `output["penalties"] = {"slop": n, "fact_check": n, "experience": n,
  "duplicate": n}`, `output["fact_check"] = {"unsupported_claims": [...]}` e
  `output["duplicate_of"] = {title, slug}|null`.
- Mantenha `output["slop"]` como está. `llm_score` continua sendo a nota antes de qualquer
  penalidade.

Jobs individuais não têm revisão. Não mude isso, e documente no README que a checagem de
fontes vale nos fluxos com etapa de revisão.

### Testes do backend B

- Embedder fake: indexação por hash, sem chave (no-op) e status.
- `internal_link_candidates` por similaridade e com fallback.
- Penalidade de duplicado.
- `experience_material`: com embedding, com busca textual e sem cases.
- Prompts contêm os blocos.
- Penalidades combinadas e piso 0.
- `approved` recalculado.
- Nenhuma chamada real à OpenAI.

---

## Frontend — interface de tudo

1. **Chaves de API** (`/admin/chaves`), nova seção "Google Search Console":
   - status: configurado ou não, última sincronização e erro em pt-BR;
   - campo da propriedade, com a dica `sc-domain:grupoenriquecedor.com.br`;
   - área para colar ou enviar o arquivo JSON da service account (nunca exibido depois);
   - o `client_email` com um botão de copiar e o passo a passo curto: "No Search Console →
     Configurações → Usuários e permissões → Adicionar usuário → cole este e-mail →
     permissão Restrita";
   - botões **Salvar**, **Sincronizar agora** e **Remover** (com confirmação);
   - um bloco "Busca semântica" com o status vindo de `/embeddings/status`: "Ativa: usa a
     chave da OpenAI · X de Y artigos indexados" ou "Inativa: cadastre a chave da OpenAI".
2. **Painel** (`/admin`), nova seção "Desempenho no Google", alimentada por
   `/search-console/overview`:
   - filtros de 7, 28 e 90 dias;
   - totais com a variação em relação ao período anterior;
   - top páginas e top consultas;
   - lista "Oportunidades de tema";
   - lista "Artigos em queda", com o motivo e o botão **Atualizar agora**. O botão escolhe
     o fluxo `refresh` ativo e chama `POST /workflows/{id}/runs` com `article_id`. Sem
     fluxo `refresh`, oferece criar um a partir do template.
   - Sem configuração, um card convida a configurar, com link para Chaves de API.
   - Cards no mobile, sem rolagem lateral.
3. **Fluxos**:
   - o formulário ganha o seletor "Tipo: Criar artigos novos / Atualizar artigos
     existentes";
   - o template novo aparece na galeria;
   - o card do fluxo mostra um selo "Atualização".
4. **Execução**:
   - mostra o artigo alvo e o motivo (ex.: "Cliques caíram 42%");
   - o outcome `nothing_to_refresh` aparece como "Nada para atualizar";
   - no painel da revisão, mostra a decomposição da nota: Nota da IA, −clichês, −sem fonte,
     −sem experiência, −tema duplicado e Nota final;
   - lista as afirmações sem fonte e o "parecido com" (com link).
5. **Página pública do artigo**: quando `refreshed_at` existe, mostra "Atualizado em
   <data>" perto da data de publicação. O JSON-LD `dateModified` usa `refreshed_at` quando
   ele existir.
6. Tipos em `shared/types`, erros novos em `admin-errors.ts`:
   `invalid_service_account`, `invalid_property`, `search_console_forbidden`,
   `article_not_refreshable`.

### Testes do frontend (vitest)

- Seção Search Console: estados, salvar, sincronizar e erros.
- Status dos embeddings.
- Overview: com dados, vazio e não configurado.
- "Atualizar agora".
- Seletor de modo no fluxo.
- Decomposição da nota.
- "Atualizado em" e `dateModified`.
- `bun run test` e `bun run typecheck` limpos.

## Fora de escopo e restrições

- Nenhuma chamada real a Google, OpenAI ou Anthropic em testes.
- Não ler `.env`.
- Não fazer push.
