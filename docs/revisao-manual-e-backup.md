# Aprovação manual opcional, fila de revisão e backup

O sistema é **autônomo por padrão**. O admin só intervém onde escolher: uma etapa de
aprovação no fluxo, ou a fila de artigos que a automação não conseguiu aprovar.

## 1. Etapa "Aprovação manual" nos fluxos

### Modelo — `src/backend`

- `StepKind.APPROVAL = "approval", "Aprovação manual"` em `apps/workflows/models.py`.
  - Não usa agente: `agent` deve ser nulo, e a validação rejeita agente nessa etapa.
  - Precisa de artigo no contexto. Sem artigo, a etapa falha com `no_article_yet`, como a
    revisão.
- Novo `GenerationJob.Status.WAITING = "waiting", "Aguardando aprovação"`, usado só por
  `WorkflowRun`. Novo `WorkflowStepRun.Status.WAITING`, se o step run tiver choices
  próprios. Faça as migrações; são só de choices.
- `config` da etapa:
  - `timeout_hours`: inteiro de 1 a 720, ou `null` (padrão `null`, espera indefinidamente);
  - `on_timeout`: `"approve"` (segue como aprovado) ou `"review"` (encerra e salva o artigo
    para revisão humana). O padrão é `"review"`.
  - Valide os dois campos no mesmo padrão das outras etapas e use os códigos de validação
    existentes.
- Ao chegar na etapa, o worker:
  - cria o step run com status `waiting` e grava `waiting_until` (`now + timeout`, ou nulo);
  - coloca o run em `waiting` e `current_step = key`.
  - `claim_next_step` não pega runs `waiting`.
  - `recover_stale_runs` não toca em runs `waiting`.
- A cada tick, `expire_approvals(now)` aplica o `on_timeout` aos runs com `waiting_until`
  vencido. A decisão é gravada com `decided_by = null` e `decision = "timeout_approve"` ou
  `"timeout_review"`.

### Decisão do admin — API

`POST /api/workflows/runs/{id}/approval` (staff, mesma autenticação dos outros endpoints
de workflows):

```json
{ "action": "approve" | "changes" | "reject",
  "comment": "opcional; obrigatório quando action=changes",
  "article": { "title", "excerpt", "meta_description", "content", "tags" } }
```

- `article` é opcional. Quando vier, substitui `context.article` antes de seguir, e o admin
  pode editar o artigo na própria aprovação. Valide os limites com os mesmos do
  `ArticleIn` e aplique `normalize_generated_article`.
- **approve**: grava `context.last_review = {approved: true, score: <último score ou null>,
  feedback: comment, issues: []}` e avalia as transições da etapa. As variáveis são as
  mesmas; `approved` vale `true`. Sem transição que case, segue para a próxima etapa,
  como já acontece hoje.
- **changes**: grava `last_review = {approved: false, feedback: comment, issues: [comment]}`
  e avalia as transições com `approved = false`. O caso típico é
  `approved == false -> rewrite`, e a reescrita recebe o comentário. `max_visits` continua
  valendo.
- **reject**: encerra o run com status `succeeded` e outcome `draft`. Salva o artigo como
  rascunho para não perder o texto. `decision = "reject"`.
- Registre `decided_by`, `decided_at`, `decision` e `comment` no `output` do step run.
  Não crie nova tabela.
- Erros:
  - 409 `run_not_waiting` se o run não estiver aguardando;
  - 422 `comment_required` quando `changes` vier sem comentário.
- Use `select_for_update` para que duas decisões simultâneas não andem o fluxo duas vezes.

### Modelos de fluxo

- O template "Fluxo completo" **não** ganha a etapa, para continuar 100% autônomo.
- Novo template "Revisado por humano": pesquisa, rascunho, revisão IA (com loop de
  reescrita), aprovação manual e publicação. Os arcos são `approved -> publish` e
  `changes -> rewrite`.
- `on_timeout = "review"` e `timeout_hours = 48`.

## 2. Fila "Para revisar"

### API

`GET /api/review-queue` (staff) devolve:

```json
{ "waiting_runs": [ { "run_id", "workflow": {id,name}, "step": {key,name},
                      "article": {title, excerpt, word_count}, "last_review": {score, issues},
                      "waiting_since", "waiting_until" } ],
  "review_articles": [ { "id", "slug", "title", "excerpt", "origin", "agent": {id,name}|null,
                         "workflow_run_id"|null, "last_review": {score, issues}|null,
                         "updated_at" } ],
  "counts": { "waiting_runs", "review_articles", "total" } }
```

- `review_articles` traz os artigos com `status=review`, do mais antigo para o mais novo.
- `last_review` sai do `context` do `WorkflowRun` ligado ao artigo, se existir.
- `GET /api/review-queue/count` devolve só `counts`. Ele é usado pelo badge do menu, então
  precisa ser barato.
- As ações sobre artigos em revisão reutilizam os endpoints existentes de artigos:
  publicar (PATCH status), editar e arquivar.

### Frontend — `src/frontend`

- Novo item de menu **"Para revisar"** no admin, no topo da navegação, com o badge de
  `counts.total`. O badge só aparece quando o total for maior que 0.
  - Atualiza ao navegar e a cada 60 s enquanto a aba estiver visível.
- Página `app/pages/admin/revisao.vue` com duas seções.
  - **"Aguardando aprovação"**, um cartão por run com:
    - fluxo, etapa, há quanto tempo espera e o prazo restante;
    - nota e problemas da última revisão da IA;
    - botão **Revisar**, que abre um painel ou página com o artigo editável (título,
      resumo, meta description, conteúdo em Markdown com prévia, tags) e as ações
      **Aprovar**, **Pedir ajustes** (exige comentário) e **Rejeitar** (pede confirmação).
  - **"Artigos em revisão"**, um cartão por artigo com:
    - origem (agente, fluxo ou humano), nota e problemas, quando houver;
    - as ações **Publicar** (com confirmação), **Editar** (vai para
      `/admin/artigos/<slug>`) e **Arquivar** (com confirmação).
  - O estado vazio diz: "Nada para revisar. A automação está cuidando de tudo."
- Editor de fluxos:
  - o catálogo de etapas ganha "Aprovação manual", com o ícone de pessoa/check;
  - o card não pede agente e mostra "Espera até 48 h e depois envia para revisão"
    (conforme a configuração);
  - o editor tem os campos de prazo (com opção "sem prazo") e "Ao expirar".
- Execução do fluxo:
  - o status `waiting` aparece como "Aguardando aprovação";
  - na tela do run, a etapa em espera mostra o botão "Revisar agora", que leva para a fila
    ou abre o painel;
  - etapas já decididas mostram quem decidiu, a decisão e o comentário.
- Os tipos ficam em `shared/types`, e os erros novos são mapeados em `admin-errors.ts`.
- Cuide do layout mobile (390 px) sem rolagem horizontal.

## 3. Manutenção diária — backend

O worker (`run_agents`) roda uma vez por dia o equivalente a `flushexpiredtokens`,
guardando a última execução em cache/DB ou por horário. Ele não pode rodar a cada tick.
Isso precisa de teste.

## 4. Backup diário do banco de produção — `docker-compose.prod.yml`

- Novo serviço `db-backup`:
  - imagem `pgvector/pgvector:pg17`, que já traz `pg_dump`;
  - roda na rede `private` e usa o secret `postgres_password`;
  - volume novo `pgbackups` montado em `/backups`;
  - placement no mesmo node, limites pequenos (cpus 0.25, memory 256M).
- O script inline (`sh -c`) roda em loop:
  1. espera até 03:30 em America/Sao_Paulo;
  2. roda `pg_dump -Fc -h db -U blog blog` para `/backups/blog-YYYYmmdd-HHMM.dump.partial`;
  3. valida com `pg_restore --list` e então renomeia para `.dump`;
  4. apaga os dumps com mais de 14 dias;
  5. registra no stdout o tamanho e o resultado.
- Também faz um backup ao iniciar, se não houver nenhum das últimas 24 h.
- Em falha, registra `BACKUP FAILED` e tenta de novo em 1 h.
- No `README.md`, na seção de deploy, documente:
  - onde ficam os dumps;
  - como listar: `docker run --rm -v ge-blog_pgbackups:/b alpine ls -lh /b`;
  - como restaurar (passo a passo com `pg_restore --clean --if-exists`);
  - que o backup é local ao servidor e que uma cópia externa é a próxima melhoria.
- Valide com `docker compose -f docker-compose.prod.yml config`, usando variáveis
  fictícias.
- Teste local o script contra o db de dev (`DB_HOST_PORT=5434`): rode um ciclo forçado
  (variável `BACKUP_NOW=1`) e mostre que o `pg_restore --list` passa.

## Testes

- **pytest:**
  - pausa em `waiting`;
  - claim ignora `waiting`;
  - approve, changes e reject, com as transições;
  - edição do artigo na aprovação;
  - 409 e 422;
  - corrida entre duas decisões;
  - timeout nos dois modos;
  - a fila e a contagem;
  - a validação da etapa;
  - a manutenção diária.
- **vitest:** página da fila (vazia, com itens, as ações), badge, card e editor da etapa
  de aprovação, e o status `waiting` no run.
- Nenhuma chamada real a LLM.
