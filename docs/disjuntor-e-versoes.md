# Disjuntor, avisos na plataforma e histórico de versões

Itens da rodada:

- (10) disjuntor: depois de N falhas seguidas, pausa o fluxo ou o agente e avisa o admin;
- (12) histórico de versões do artigo: comparar e restaurar.

Os avisos ficam **dentro da plataforma** por enquanto, sem e-mail nem WhatsApp.

## Backend (`src/backend`)

### 1. Avisos na plataforma — nova app `apps/notifications`

- Modelo `Notification` com os campos:
  - `kind`: `breaker_tripped`, `approval_waiting`, `refresh_pending` ou `run_failed`;
  - `level`: `info`, `warning` ou `error`;
  - `title` e `body`, em pt-BR;
  - `link`: caminho do admin;
  - `dedupe_key`: opcional e único entre os avisos não resolvidos;
  - `created_at`;
  - `resolved_at`: nulo enquanto o aviso estiver ativo.
- Os avisos são compartilhados entre todos os admins (staff). A leitura é individual:
  `NotificationRead(user, notification, read_at)`, único por par.
- Helper `notify(kind, title, body, link, level="warning", dedupe_key=None)`:
  - quando já existe aviso não resolvido com o mesmo `dedupe_key`, atualiza o texto e a
    data em vez de duplicar;
  - nunca derruba o chamador: erros vão para o log.
- Helper `resolve(dedupe_key)`.
- Sem crédito na API (saldo esgotado ou limite de gastos): avisa já na **primeira** falha, com
  `run_failed`, nível `error` e `dedupe_key` `credit:<provedor>`. O erro é definitivo (`no_credit`),
  sem retry. O aviso é resolvido na próxima chamada bem-sucedida ao mesmo provedor.
- Gatilhos:
  - Disjuntor armado: `breaker_tripped`, nível `error`, com `dedupe_key`
    `breaker:workflow:<id>` ou `breaker:agent:<id>`.
  - Run entrou em `waiting`: `approval_waiting`, nível `info`, com `dedupe_key`
    `approval:<run_id>`. É resolvido quando houver decisão.
  - Atualização ficou pendente: `refresh_pending`, nível `info`, com `dedupe_key`
    `refresh:<run_id>`. É resolvido no apply ou no discard.
  - Falha definitiva de run ou job, quando o disjuntor ainda não armou: **não** gera aviso,
    para não fazer barulho. O disjuntor cobre esse caso.
- Endpoints (staff):
  - `GET /api/notifications?unread=bool&limit=30` devolve
    `{items:[{id, kind, level, title, body, link, created_at, resolved_at, read}], unread_count}`.
    Ordem: os não resolvidos primeiro, depois os mais recentes.
  - `GET /api/notifications/unread-count` devolve `{unread_count}`. É barato, porque é
    usado pelo sino.
  - `POST /api/notifications/{id}/read` e `POST /api/notifications/read-all`.
- Limpeza diária, via `MaintenanceRun`: apaga os avisos resolvidos há mais de 30 dias.

### 2. Disjuntor (item 10)

- Campos novos em `Workflow` e `WritingAgent`:
  - `consecutive_failures` (int, padrão 0);
  - `paused_at` (nullable);
  - `paused_reason` (texto curto).
- Limite: a setting `BREAKER_THRESHOLD`, padrão 3, configurável por env.
- O que conta:
  - **falha definitiva** (status `failed`, depois de esgotar os retries) de um
    `WorkflowRun`, para o fluxo, ou de um `GenerationJob`, para o agente;
  - sucesso (`succeeded`) zera o contador;
  - `cancelled` não conta.
  - Etapas de fluxo que falham por agente **não** contam para o disjuntor daquele agente.
    Só jobs individuais contam para ele.
- Ao atingir o limite:
  - grava `paused_at = now` e `paused_reason`, por exemplo "3 falhas seguidas; última:
    credential_missing";
  - para o fluxo, faz `next_run_at = None` e mantém `is_active`; o agendamento fica
    congelado;
  - para o agente, para o agendamento individual da mesma forma;
  - emite o aviso `breaker_tripped`, com link para o fluxo ou o agente e o `error_code` da
    última falha em pt-BR.
- Enquanto estiver pausado:
  - `enqueue_recurring_runs` e o agendamento de jobs ignoram o item;
  - execução manual ("Executar agora" ou "Gerar agora") continua permitida, para testar;
  - um sucesso manual **não** despausa sozinho.
- `POST /api/workflows/{id}/resume` e `POST /api/agents/{id}/resume` (staff):
  - zeram o contador e limpam `paused_*`;
  - recalculam `next_run_at` pela cron;
  - resolvem o aviso.
- Expor `consecutive_failures`, `paused_at` e `paused_reason` nos schemas de saída de
  workflow e de agente.
- `paused_link` (texto curto): link para a execução cuja falha armou o disjuntor
  (`/admin/fluxos/execucoes/<run>` ou `/admin/execucoes?job=<job>`). Sem link, cai na página
  do fluxo ou do agente. O aviso `breaker_tripped`, o banner e o card do painel usam o mesmo
  link; `resume` o limpa. Exposto nos schemas de saída junto com `paused_reason`.
- Painel (`/api/dashboard`, se existir um resumo): incluir `paused_workflows` e
  `paused_agents`.

### 3. Histórico de versões (item 12)

- Modelo `ArticleVersion` com os campos:
  - `article` (FK com cascade) e `number` (int sequencial por artigo, único com o artigo);
  - `title`, `excerpt`, `meta_description`, `content`, `tags` (JSON, lista de nomes),
    `cover_url` (se o artigo tiver capa);
  - `status`, que é o status do artigo no momento;
  - `source`: `human`, `ai_job`, `workflow`, `refresh`, `approval` ou `restore`;
  - `created_by` (nullable), `created_at`;
  - `note`: curta, por exemplo "Restaurada da versão 3" ou "Atualização: cliques caíram 42%".
- Criação, num ponto único `record_version(article, source, user=None, note="")`:
  - só grava quando algum campo versionado mudou em relação à última versão, comparando
    um hash;
  - é chamado em todos os caminhos que escrevem o artigo:
    - criação e atualização pela API (`human`);
    - job individual (`ai_job`);
    - publicação de fluxo (`workflow`);
    - publicação de refresh e `apply-refresh` (`refresh`);
    - edição na aprovação (`approval`);
    - restauração (`restore`).
  - Se algum caminho não passar por um service comum, centralize a chamada.
- Retenção: as últimas 50 versões por artigo. As mais antigas são apagadas ao criar uma
  nova.
- Migração de dados: cria a versão 1 (`source = origin` do artigo, nota "Versão inicial")
  para todos os artigos existentes.
- Endpoints (staff), usando o slug ou o id do artigo, como os endpoints atuais de artigo:
  - `GET /api/articles/{slug}/versions` devolve
    `[{number, created_at, created_by:{name}|null, source, note, title, word_count, status}]`,
    da mais nova para a mais antiga, sem o conteúdo.
  - `GET /api/articles/{slug}/versions/{number}` devolve a versão completa.
  - `GET /api/articles/{slug}/versions/{number}/diff?against=<n|current>` usa `difflib` por
    linha no `content` e compara também título, resumo, meta e tags. Saída:

    ```json
    { "from": n, "to": m|"current",
      "fields": [{field, before, after}],
      "lines": [{op: "equal"|"insert"|"delete", text}],
      "stats": {added, removed} }
    ```

    Blocos `equal` com mais de 6 linhas viram `{op:"skip", count}`, com 3 linhas de contexto
    em cada lado.
  - `POST /api/articles/{slug}/versions/{number}/restore`:
    - aplica os campos da versão ao artigo, mantendo o slug, o status e o `published_at`;
    - cria uma nova versão com `source=restore`;
    - devolve o artigo.
    - 409 `version_is_current` se for igual ao atual.

### Testes do backend (pytest)

- **Avisos:** dedupe, resolve, leitura por usuário e contagem, e a limpeza.
- **Disjuntor:**
  - arma no terceiro fracasso definitivo, para fluxo e para agente;
  - sucesso zera o contador; `cancelled` e retry não contam;
  - item pausado é ignorado pelo agendador; manual continua permitido;
  - `resume` zera e reagenda.
- **Versões:**
  - criada em cada caminho de escrita, sem duplicar quando nada mudou;
  - retenção de 50;
  - backfill;
  - diff com skip e stats;
  - restore e o 409.
- **Gatilhos de aviso de aprovação e refresh:** criam e resolvem.
- Nenhuma chamada real a LLM ou ao Google.

## Frontend (`src/frontend`)

1. **Sino de avisos no topo do admin**, em `layouts/admin.vue`:
   - mostra o contador de não lidos, que atualiza ao navegar e a cada 60 s com a aba
     visível;
   - ao clicar, abre um dropdown (ou drawer no mobile) com os avisos: ícone por `level`,
     título, corpo, "há X min" e link;
   - os resolvidos aparecem esmaecidos;
   - "Marcar todos como lidos"; clicar num aviso marca como lido e navega.
2. **Disjuntor na interface:**
   - Na lista e na página do fluxo e do agente, quando `paused_at` estiver preenchido:
     - selo vermelho "Pausado: 3 falhas seguidas";
     - banner com o motivo e o botão **Reativar** (com confirmação), que chama `resume`.
   - Quando `consecutive_failures > 0` e o item ainda não está pausado, mostrar um aviso
     discreto "1 falha recente".
   - Painel: se houver itens pausados, um card de alerta com os links.
3. **Histórico de versões no editor de artigo** (`/admin/artigos/<slug>`):
   - botão "Histórico (N)" na barra do editor, que abre um painel ou drawer;
   - lista as versões com número, data, quem, um selo de origem em pt-BR (Humano, Agente,
     Fluxo, Atualização, Aprovação, Restauração), a nota e a contagem de palavras;
   - selecionar uma versão mostra o diff dela contra a atual (padrão) ou contra outra:
     - campos alterados em cima;
     - conteúdo com linhas inseridas em verde e removidas em vermelho;
     - `skip` aparece como "… N linhas iguais";
     - estatísticas no topo (+X / −Y);
   - botão **Restaurar esta versão**, com confirmação. Depois de restaurar, recarrega o
     artigo e o histórico. Se houver edição não salva, avisa antes.
   - No mobile, a lista de versões e o diff ficam empilhados, sem rolagem lateral. Linhas
     longas quebram.
4. Tipos em `shared/types`. Erros novos em `admin-errors.ts`: `version_is_current`.

### Testes do frontend (vitest)

- Sino: contagem, lista, marcar como lido e navegação.
- Selo, banner e reativar do disjuntor, no fluxo e no agente.
- Card no painel.
- Histórico: lista, diff (insert, delete e skip), restaurar (com confirmação e aviso de
  edição suja) e o erro 409.
- `bun run test` e `bun run typecheck` limpos.

## Restrições

- Nenhuma chamada real a LLM ou ao Google.
- Não ler `.env`.
- Não fazer push.
