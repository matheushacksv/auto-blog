# Blog Grupo Enriquecedor

Backend em Django 6.1 + Django Ninja Extra (JWT) + Postgres/pgvector (`src/backend`). Frontend em Nuxt 4 (`src/frontend`).

## Estrutura (`src/backend`)

- `api/endpoints/` – routers Ninja (camada fina, sem regra de negócio)
- `apps/<app>/services.py` – regra de negócio; erros via `core.exceptions` (`InvalidData` 422, `Conflict` 409, `NotAllowed` 403, `NotFound` 404)
- `apps/<app>/schemas.py` – entrada e saída (`Schema`/`ModelSchema`) com `@model_validator`
- `core/` – settings, urls, exceções, permissões, helpers de texto

## Rodando

```sh
cp src/backend/.env.example src/backend/.env

# tudo no docker (migrations rodam no entrypoint)
docker compose up -d --build            # DB_HOST_PORT / API_HOST_PORT / WEB_HOST_PORT mudam as portas do host

# ou só o banco no docker e a API local
docker compose up -d db
cd src/backend && uv run python manage.py migrate && uv run python manage.py runserver
```

Docs: http://localhost:8000/api/docs · Blog: http://localhost:3000

> `ALLOWED_HOSTS` precisa incluir `api`: o Nuxt chama o Django pela rede do compose (`http://api:8000`).

## Produção no OHenriquecedor

Use `docker-compose.prod.yml` como arquivo independente no Docker Swarm. A stack `ge-blog` usa PostgreSQL 17 com pgvector e volume local no nó `OHenriquecedor`. Django, worker e banco ficam na rede privada. Somente o Nuxt entra na rede `OHenriquecedorNet` do Traefik.

O GitHub Actions compila as imagens com o SHA do commit, envia o pacote por SSH e atualiza a stack a cada push na `main`. Os serviços ficam no nó `OHenriquecedor`, onde o Docker carrega as imagens. O workflow também pode ser executado manualmente na `main`. Após o deploy, ele verifica `https://blog.grupoenriquecedor.com.br/api/categories`. As tags antigas ficam no servidor para rollback. Revise o espaço em disco e remova versões antigas que já não serão usadas.

O manager usa `/opt/ge-blog/deploy.env` para o domínio e o bucket. A chave `BLOG_DEPLOY_SSH_KEY` fica nos secrets do repositório, e `BLOG_DEPLOY_KNOWN_HOSTS` fixa a chave pública do servidor. No servidor, a chave de CI executa somente `/opt/ge-blog/deploy`, instalado a partir de `docker/deploy-ohenriquecedor.sh`.

### Preparação e deploy manual

1. Crie o DNS do blog. Copie o bloco de produção de `src/backend/.env.example` para `src/backend/.env` no servidor. Descomente as variáveis e defina `BLOG_DOMAIN` com o hostname, sem `https://`.
2. Crie o bucket ge-blog-media no MinIO existente. Permita leitura pública dos objetos do bucket. Use uma credencial exclusiva para listar o bucket e ler, gravar e excluir seus objetos. Os documentos do RAG ficam no PostgreSQL.
3. Na raiz do projeto, autentique-se no registry e publique as duas imagens Linux amd64. Substitua TAG por uma versão nova e preencha `BLOG_API_IMAGE` e `BLOG_WEB_IMAGE` em `src/backend/.env`.

```bash
docker buildx build --platform linux/amd64 --target runtime --tag ghcr.io/matheushacksv/auto-blog-api:TAG --push .
docker buildx build --platform linux/amd64 --target runtime --tag ghcr.io/matheushacksv/auto-blog-web:TAG --push src/frontend
```

### Secrets no manager

Execute uma vez no OHenriquecedor. Guarde uma cópia segura dos valores para restaurar o banco e acessar as chaves de IA após uma recuperação.

```bash
openssl rand -hex 48 | docker secret create ge_blog_django_secret_key -
openssl rand -base64 32 | tr '+/' '-_' | docker secret create ge_blog_credentials_encryption_key -
openssl rand -hex 32 | docker secret create ge_blog_postgres_password -

read -rs -p 'Chave de acesso do bucket: ' blog_access_key
printf '\n'
printf '%s' "$blog_access_key" | docker secret create ge_blog_s3_access_key -
unset blog_access_key

read -rs -p 'Chave secreta do bucket: ' blog_secret_key
printf '\n'
printf '%s' "$blog_secret_key" | docker secret create ge_blog_s3_secret_key -
unset blog_secret_key
```

### Subir e verificar

No manager, na raiz da cópia do projeto, carregue as variáveis de produção. Para imagens privadas, autentique-se no registry antes de fazer o deploy.

```bash
set -a
. ./src/backend/.env
set +a
docker stack config -c docker-compose.prod.yml
docker stack deploy --with-registry-auth -c docker-compose.prod.yml ge-blog
docker stack services ge-blog
docker service logs --tail 50 ge-blog_api
docker service logs --tail 50 ge-blog_worker
curl --fail --show-error "https://$BLOG_DOMAIN/api/categories"
```

A API aplica as migrações antes de iniciar. O worker aguarda as migrações da própria versão. Para criar o primeiro administrador após a API subir, execute:

```bash
blog_api_container=$(docker ps -q --filter label=com.docker.swarm.service.name=ge-blog_api)
docker exec -it -e RUN_MIGRATIONS=0 "$blog_api_container" /swarm-entrypoint.sh python manage.py createsuperuser
```

Abra `/admin/login` e confirme que uma mídia de teste fica acessível por HTTPS. Configure backups do banco e do bucket antes de publicar conteúdo. Para atualizar, mantenha o nome da stack, publique novas tags e faça backup antes das migrações. Voltar à imagem anterior pode exigir restaurar o banco se o esquema tiver mudado de forma incompatível.

No menu **Administradores**, superusuários podem listar e cadastrar contas da equipe, desativar ou reativar outros administradores e promover contas ativas a superusuário. O cadastro exige um e-mail novo. A desativação e a promoção encerram as sessões anteriores da conta. Um superusuário não pode desativar a própria conta pelo painel.

### Backup do banco

O serviço `db-backup` da stack roda `pg_dump -Fc` todos os dias às 03:30 em `America/Sao_Paulo`, valida o arquivo com `pg_restore --list` e só então renomeia de `.dump.partial` para `.dump`. Ao iniciar, ele também faz um backup se não houver nenhum das últimas 24 h; em caso de falha registra `BACKUP FAILED` no log e tenta de novo em 1 h. Os dumps ficam no volume nomeado `ge-blog_pgbackups`, montado em `/backups` no nó `OHenriquecedor`, e são apagados automaticamente após 14 dias (`docker service logs --tail 50 ge-blog_db-backup` mostra o tamanho e o resultado de cada execução).

Liste os dumps já gravados:

```bash
docker run --rm -v ge-blog_pgbackups:/b alpine ls -lh /b
```

Para restaurar um dump (escolha o arquivo `blog-AAAAMMDD-HHMM.dump`):

1. Pare a API, o worker e o backup para evitar escrita durante a restauração:

```bash
docker service scale ge-blog_api=0 ge-blog_worker=0 ge-blog_db-backup=0
```

2. Copie o dump do volume para o container do banco e confira o conteúdo:

```bash
docker run --rm -v ge-blog_pgbackups:/b -v /tmp:/out alpine cp /b/blog-AAAAMMDD-HHMM.dump /out/
db_container=$(docker ps -q --filter label=com.docker.swarm.service.name=ge-blog_db)
docker cp /tmp/blog-AAAAMMDD-HHMM.dump "$db_container":/tmp/restore.dump
docker exec "$db_container" pg_restore --list /tmp/restore.dump | head
```

3. Restaure com `pg_restore --clean --if-exists` usando a senha do secret:

```bash
docker exec "$db_container" sh -c 'PGPASSWORD="$(cat /run/secrets/postgres_password)" pg_restore --clean --if-exists -h 127.0.0.1 -U blog -d blog /tmp/restore.dump'
docker exec "$db_container" rm /tmp/restore.dump
rm /tmp/blog-AAAAMMDD-HHMM.dump
```

4. Suba os serviços de volta e verifique a API:

```bash
docker service scale ge-blog_api=1 ge-blog_worker=1 ge-blog_db-backup=1
docker service logs --tail 50 ge-blog_api
```

O backup é local ao servidor `OHenriquecedor`: se o nó ou o disco falhar, os dumps se perdem junto com o banco. Enviar uma cópia para fora do servidor (outro host ou storage de objetos) é a próxima melhoria; o volume do MinIO/R2 também precisa da própria política de backup.

## Mídia (uploads)

`POST /api/media` (staff, multipart `file`) valida a imagem pelo conteúdo (JPEG/PNG/WEBP/GIF; SVG é recusado), aplica a rotação do EXIF, remove metadados, reduz para `MEDIA_MAX_WIDTH` (2400 px) e salva como WebP em `uploads/AAAA/MM/<uuid>.webp`. Devolve a URL pública para colocar em `cover_image_url`/`photo_url` (GIF animado vira WebP estático, primeiro quadro). `GET /api/media` lista e `DELETE /api/media/{id}` remove (banco + storage). No admin, `MediaFile` e os campos "Enviar capa/foto" de Artigo e Depoimento usam o mesmo service.

- **Dev**: o compose sobe `minio` (API em `MINIO_HOST_PORT`, console em `MINIO_CONSOLE_HOST_PORT`) e o `minio-init`, que cria o bucket `S3_BUCKET` com download anônimo. `S3_PUBLIC_URL` (ex.: `http://localhost:9000/media`) é o que o navegador acessa; `S3_ENDPOINT_URL` é o endereço interno (`http://minio:9000`). Imagem configurável por `MINIO_IMAGE` (`minio/minio` saiu do Docker Hub).
- **Sem `S3_BUCKET`** o storage cai para disco (`MEDIA_ROOT`), útil sem MinIO.
- **Produção**: só por variáveis de ambiente, sem mexer em código. Cloudflare R2: `S3_ENDPOINT_URL=https://<conta>.r2.cloudflarestorage.com`, `S3_REGION=auto`, chaves do token R2 e `S3_PUBLIC_URL` = domínio público do bucket. AWS S3: endpoint regional (ou vazio), `S3_REGION` real, `S3_PUBLIC_URL` = domínio do bucket/CloudFront. Nesses casos não use o `minio-init` (crie o bucket e a política pública no provedor).

## Agentes de escrita (IA)

Os agentes usam **Agno** e funcionam com **Claude (Anthropic)** ou **GPT (OpenAI)**. A equipe compartilha agentes, execuções e uma API key por provedor. Qualquer usuário staff pode administrar esses recursos pelo frontend.

Na opção **Apenas em fluxos**, o agente não aceita novas execuções individuais. Agendamentos individuais param e execuções pendentes ficam pausadas. Ao desligar a opção, os pendentes voltam a poder rodar e o agendamento é recalculado. Uma execução individual já iniciada continua até terminar. As etapas dos fluxos mantêm o próprio comportamento de publicação.

- `POST /api/credentials` com `{"provider": "anthropic" | "openai", "api_key": "..."}` cria ou substitui a chave. Ela fica criptografada (Fernet) e a API nunca a devolve, só `key_hint` (`…abcd`).
- `GET /api/credentials` e `DELETE /api/credentials/{provider}`.
- `GET /api/agents/providers` lista provedores e modelos sugeridos, e diz se o blog já tem chave para cada um.

Para criar um agente: `POST /api/agents` com persona e instruções, temas, `provider` + `model` (o id é livre, mas precisa ter o formato do provedor), esforço, pesquisa na web, modo de publicação (`review`/`publish`) e um cron opcional (no máximo uma execução por hora, no fuso `America/Sao_Paulo`).

- **Executar agora:** `POST /api/agents/{id}/jobs` com `{"topic": "..."}`, ou `{}` para o agente escolher o tema. O blog precisa ter a chave do provedor.
- **Agendar:** o mesmo endpoint com `scheduled_for`. Com `publish_at`, a publicação também fica agendada.
- **Acompanhar:** `GET /api/jobs`, `GET /api/jobs/{id}`, `POST /api/jobs/{id}/cancel` e `POST /api/jobs/{id}/retry`.

Quem executa é o worker (`python manage.py run_agents`, serviço `worker` no compose). Ele cria os jobs recorrentes, processa os que venceram (com `SKIP LOCKED`), tenta de novo com backoff em falhas temporárias (rate limit, 5xx) e falha direto com uma mensagem clara quando a chave é inválida ou foi removida.

A geração fica em `apps/agents/writer.py`: (1) pesquisa com o web search nativo do provedor e (2) escrita com structured output (`output_schema` do Agno).

### Base de conhecimento por agente

Em **Agentes de IA**, adicione ou arraste PDF com texto, DOCX, TXT ou Markdown para o formulário. Salvar aplica as mudanças no agente e nos documentos em uma única transação. Cada agente aceita 10 documentos de até 5 MB e 500 mil caracteres cada. Cada envio aceita até 20 MB. PDFs têm limite de 200 páginas. Digitalizações precisam de OCR prévio e arquivos de texto devem usar UTF-8.

O PostgreSQL indexa os trechos com busca textual em português. A geração recupera até cinco trechos pelo tema, usando apenas documentos do agente daquela etapa. Sem correspondência, segue sem esse contexto. A busca dispensa embeddings e funciona com a pesquisa na web desligada. O modelo recebe os trechos na geração de texto, inclusive nas etapas textuais dos fluxos. Use material autorizado para o provedor e para a publicação. Remover um documento exclui seus trechos da base e preserva os artigos e execuções anteriores.

- Para criar com arquivos, use `POST /api/agents/with-documents` em `multipart/form-data`. Envie o JSON de criação no campo `data` e repita `files` para cada documento.
- Para editar com anexos ou remoções, use `POST /api/agents/{id}/with-documents` com os dados completos do agente, incluindo `remove_ids` no JSON. O campo `files` é opcional nessa rota.
- A resposta do agente inclui `documents` com `id`, `name` e `size` em bytes. Os arquivos originais são descartados após a extração. O conteúdo fica no banco, fora da mídia pública.

## Fluxos de agentes

Usuários staff podem montar e compartilhar fluxos com pesquisa, rascunho, reescrita, capa, revisão e publicação. O editor consulta os tipos em `GET /api/workflows/step-kinds` e os modelos em `GET /api/workflows/templates`. O template **Fluxo completo** reescreve artigos abaixo de 80 pontos e os envia para revisão humana ao atingir o limite. **Rascunho revisado** encaminha direto para revisão humana quando a nota fica abaixo de 80.

`POST /api/workflows/{id}/runs` executa agora ou agenda com `scheduled_for`. Fluxos ativos com cron e temas também rodam de forma recorrente. O worker `run_agents` processa uma etapa por iteração e mantém o snapshot das etapas e o contexto salvo de cada execução. As capas usam a chave OpenAI compartilhada e passam pela mesma conversão para WebP dos uploads. Acompanhe em `GET /api/workflow-runs` e `GET /api/workflow-runs/{id}`. Os endpoints `cancel` e `retry` podem cancelar uma execução pendente ou em andamento e retomar execuções falhas ou canceladas da última etapa pendente. O contrato da API está em [docs/fluxos-de-agentes.md](docs/fluxos-de-agentes.md).

## Disjuntor e histórico de artigos

`BREAKER_THRESHOLD` define quantas falhas definitivas seguidas pausam o agendamento de um fluxo ou agente. O padrão é 3. Só jobs individuais contam para o agente. Tentativas intermediárias e cancelamentos não contam. O painel avisa os administradores quando o agendamento pausa. Uma execução manual bem-sucedida zera o contador e mantém a pausa. Use `POST /api/workflows/{id}/resume` ou `POST /api/agents/{id}/resume` para retomar a recorrência pela cron e resolver o aviso.

Cada artigo mantém as últimas 50 versões distintas consecutivas. A migração cria uma versão inicial para cada artigo existente. Administradores podem listar o histórico em `GET /api/articles/{slug}/versions` e consultar uma versão acrescentando `/{number}`. Acrescente `/diff?against=current` ou `/diff?against=2` à URL da versão para comparar o texto e os metadados.

`POST /api/articles/{slug}/versions/{number}/restore` restaura título, resumo, descrição SEO, texto, tags e capa. A restauração preserva o slug, o status e a data de publicação. Ela cria uma nova versão ou devolve 409 `version_is_current` se os campos já forem iguais.

## Search Console e atualização de artigos

O app `apps/search_console` lê os dados do Google Search Console com uma **service account** (escopo `webmasters.readonly`). Em `PUT /api/search-console/config` o admin envia a propriedade (`sc-domain:exemplo.com.br` ou uma URL terminada em `/`) e o JSON da service account, que fica criptografado e nunca é devolvido. A resposta traz o `client_email`, que precisa ser adicionado como usuário da propriedade no Search Console. `POST /api/search-console/sync` sincroniza na hora; `DELETE /api/search-console/config` apaga a configuração e os dados. Sem configuração, o blog segue como antes. Defina `BLOG_URL` com o domínio público: só as páginas dele entram nos dados.

- O worker (`run_agents`) sincroniza uma vez por dia (backfill de 90 dias na primeira vez; depois, do último dia salvo menos 3 até ontem; dados com mais de 16 meses são apagados). Com erro, registra `last_error`/`last_error_code` e tenta de novo em 1 hora, sem derrubar o worker.
- **Temas por demanda:** quando o tema é livre (job sem tema ou fluxo sem tema), o prompt recebe até 10 buscas reais com impressões e posição ruim para o blog (`topic_opportunities`).
- **Atualização de artigos:** `Workflow.mode = "refresh"` escolhe um artigo publicado há mais de 45 dias e não atualizado nos últimos 90 que perdeu cliques (≥ 30%) ou posição (≥ 3), ou, sem dados do Search Console, que tem mais de 12 meses. O template **Atualizar artigos em queda** roda toda segunda às 6h. Sem candidato, o run termina com `outcome = nothing_to_refresh`, sem chamar IA. `POST /api/workflows/{id}/runs` aceita `article_id` para forçar o alvo (422 `article_not_refreshable` se não estiver publicado ou se o fluxo não for `refresh`).
- A publicação atualiza o mesmo artigo (mesmo slug e `published_at`), define `refreshed_at` e guarda a versão anterior em `context.previous_article`. **Decisão de simplificação:** se a etapa de publicação não estiver em `published`, ou se o run terminar sem publicar (limite de reescritas, aprovação por prazo), o artigo publicado não muda. O run termina com `outcome = review` e `context.pending_refresh`, e aparece em `pending_refreshes` na fila de revisão. `POST /api/workflow-runs/{id}/apply-refresh` aplica o texto novo e `POST /api/workflow-runs/{id}/discard-refresh` descarta.
- `GET /api/search-console/overview?days=28` reúne totais (com o período anterior), top páginas e consultas, oportunidades e artigos em queda.

## Qualidade editorial e embeddings

A checagem de afirmações sem fonte e de uso de experiência real acontece nos **fluxos que possuem uma etapa de revisão**. Jobs individuais não passam por revisão e, portanto, não recebem essas penalidades.

Os embeddings são opcionais e usam a chave OpenAI cadastrada em Chaves de API. Sem ela, a indexação é um no-op e as buscas continuam usando recência ou busca textual em português. O worker indexa artigos e cases publicados em lotes de 20, no máximo uma vez por minuto.

O painel de consumo atual só registra jobs e etapas de fluxo. Para não criar uma fonte de uso incompatível, o consumo de tokens de embeddings é registrado no log do worker (`embedding usage`, com modelo e quantidade de tokens), em vez de ser somado ao painel.

`GET /api/embeddings/status` (staff) informa se o recurso está ativo e quantos artigos e cases publicados estão indexados.

## API do painel admin

- `GET /api/executions` (staff): lista unificada de execuções de fluxos (`WorkflowRun`) e de agentes (`GenerationJob`), da mais nova para a mais antiga, no mesmo envelope paginado de `/api/jobs` (`items`, `count`, 20 por página). Filtros: `type` (`workflow`|`agent`), `status` (`pending`, `running`, `waiting`, `succeeded`, `failed`, `cancelled`; `canceled` é aceito), `agent_id` (só agentes) e `page`. Cada item traz `type`, `id`, `source_id`/`source_name`, `current_step` e `outcome` (só fluxos), tokens, datas e `url` do painel. Alimenta a página **Execuções** (`/admin/execucoes`); o detalhe e as ações dos agentes seguem em `/api/jobs/{id}`.
- `GET /api/admin/summary` (staff): contagens de artigos/depoimentos/agentes/jobs, próximas execuções, jobs recentes e status das credenciais do blog (módulo `apps/dashboard`, só leitura).
- `PATCH`/`DELETE /api/categories/{slug}` (staff): o slug só muda se enviado; apagar categoria deixa artigos e agentes sem categoria (`SET_NULL`). `GET /api/categories` traz `article_count` (staff: todos os artigos; público: só os publicados).
- `GET /api/articles`: filtros `origin` (human|ai) e `ordering` (`-published_at`, `-updated_at`, `-created_at`, `title`); `page_size` (1..100) só vale para staff, os demais ficam em 12.
- Tokens: `POST /api/token/pair` -> `{access, refresh}`; `POST /api/token/refresh` -> `{access, refresh}` (access 5 min, refresh 7 dias **com rotação**: cada renovação devolve um refresh novo e o anterior vai para a blacklist). `POST /api/token/blacklist` `{refresh}` revoga um refresh (usado no logout do admin). A sessão do admin dura enquanto houver uso nos últimos 7 dias. Limpe a blacklist periodicamente com `python manage.py flushexpiredtokens`.

### Erros da API e códigos estáveis

Erros de regra (`ServiceError`) respondem `{"detail": "...", "code": "...", "field": "..."}`; `code` e `field` são omitidos quando não se aplicam. O frontend traduz pelo `code`. Erros de validação de schema (422 do Ninja) mantêm o formato padrão `{"detail": [{"type", "loc", "msg", ...}]}`; nos casos abaixo marcados como "schema" o `type` do erro é o código.

| code | status | field | significado |
|---|---|---|---|
| `staff_required` | 403 | - | a rota exige usuário staff |
| `slug_conflict` | 409 (artigo: 422) | `slug` | slug já usado (categoria, depoimento, artigo) |
| `name_conflict` | 409 | `name` | já existe categoria/agente com esse nome (fluxos usam 422) |
| `email_conflict` | 409 | `email` | usuário já cadastrado |
| `password_invalid` | 422 | `password` | senha reprovada pelos validadores do Django |
| `category_not_found` | 404 / 422 | `category_id` (no 422) | categoria inexistente (404 na rota da categoria; 422 ao referenciá-la) |
| `article_not_found` | 404 | - | artigo inexistente |
| `testimonial_not_found` | 404 | - | depoimento inexistente |
| `agent_not_found` | 404 | - | agente inexistente |
| `job_not_found` | 404 | - | job inexistente |
| `credential_not_found` | 404 | - | sem chave para o provedor |
| `media_not_found` | 404 | - | mídia inexistente |
| `published_at_requires_published` | 422 | `published_at` | data só vale com status `published` |
| `highlight_label_requires_highlight` | 422 | `highlight_label` | rótulo sem destaque (service no PATCH; schema na criação) |
| `credential_missing` | 422 | `provider` | o blog precisa de uma API key para o provedor |
| `credential_unreadable` | 422 | `provider` | chave salva não pôde ser decifrada; salvar de novo |
| `agent_inactive` | 422 | - | não dá para criar job de agente inativo |
| `publish_at_requires_publish_mode` | 422 | `publish_at` | `publish_at` exige agente com `publish_mode=publish` |
| `topic_required` | 422 | `topic` | agente sem temas precisa de `topic` no job |
| `recurring_needs_topics` | 422 | `cron_expression` | agente recorrente precisa de ao menos um tema (service no PATCH; schema na criação) |
| `invalid_model` | 422 | `model` | id do modelo fora do `pattern` do provedor (service no PATCH; schema na criação) |
| `invalid_cron` | 422 (schema) | - | cron inválido (5 campos) |
| `cron_interval_too_short` | 422 (schema) | - | cron roda mais de uma vez por hora |
| `workflow_needs_steps` | 422 | `steps` | o fluxo exige de 1 a 12 etapas |
| `step_key_invalid`, `step_key_duplicate` | 422 | `steps.N.key` | identificador inválido ou repetido |
| `step_agent_required`, `step_agent_not_found` | 422 | `steps.N.agent_id` | agente obrigatório ou inexistente |
| `transition_target_invalid`, `transition_condition_invalid` | 422 | `steps.N.transitions` | destino inexistente ou condição incompatível |
| `invalid_step_config` | 422 | `steps.N.config` | configuração incompatível com o tipo da etapa |
| `workflow_not_found`, `workflow_run_not_found` | 404 | - | fluxo ou execução inexistente |
| `workflow_inactive` | 422 | - | o fluxo precisa estar ativo para criar uma execução |
| `run_not_cancellable`, `run_not_retryable` | 409 | - | o estado da execução impede a operação |
| `no_article_yet` | execução falhou | - | a etapa depende de um artigo no contexto |
| `step_failed`, `worker_stopped` | execução interrompida | - | falha da etapa ou interrupção do worker durante a etapa |
| `job_not_cancellable` | 409 | - | só jobs `pending` podem ser cancelados |
| `job_not_retryable` | 409 | - | só jobs `failed`/`cancelled` podem ser reexecutados |
| `file_too_large` | 422 | `file` | upload acima do limite |
| `invalid_image` | 422 | `file` | arquivo não é JPEG/PNG/WEBP/GIF válido |
| `image_too_large` | 422 | `file` | dimensões da imagem acima do teto |

Outras regras do painel: `GET /api/agents/providers` inclui `pattern` (regex do id do modelo) além de `models` sugeridos; `POST /api/jobs/{id}/retry` mantém o `scheduled_for` se ainda estiver no futuro; `GET /api/articles?status=scheduled` (staff) lista publicados com `published_at` futuro (`published` continua sendo o status gravado, com qualquer data); `cover_image_url` de artigos é `null` quando vazio; `POST`/`PATCH /api/testimonials` devolvem o detalhe (com `content`); tags que ficam sem artigos (ao apagar ou trocar tags) são removidas.

`published_at` em artigos: só vale com `status=published` (senão 422); data futura agenda a publicação; no PATCH, `published_at: null` limpa a data (artigo publicado passa a valer "agora"; não publicado fica sem data); despublicar sem enviar `published_at` mantém a data anterior.

## Frontend (`src/frontend`)

Nuxt 4 + bun, seguindo o design system do Grupo Enriquecedor (tokens e CSS base vêm da LP principal).

- `app/pages/` – `/` (home no estilo revista: destaque, recentes, uma seção por categoria) `/artigos` (listagem com `?categoria=` e `?pagina=`) `/artigos/[slug]` (artigo: Markdown, sumário, fontes, compartilhar, "Leia também", SEO/JSON-LD) e `/clientes/[slug]` (case de cliente: destaque, citação, história em Markdown opcional com sumário, "Outros clientes", SEO/JSON-LD `Article`; não é `Review`: depoimento sobre a própria empresa é review autopromovida); `app/error.vue` cobre 404 e erros
- `app/components/` – header, footer, cards, chips, paginação, CTA e depoimentos de clientes (`TestimonialsSection`, vindo de `/api/testimonials`; cada card inteiro leva ao case; sem depoimentos publicados ou com a API falhando, a seção não aparece na home)
- `app/utils/` – formatação (fuso fixo em São Paulo), paginação, montagem da home (`home.ts`) e capas ilustradas (`cover.ts`)
- Markdown renderizado com markdown-it sem HTML cru (`app/utils/markdown.ts`): conteúdo de IA não injeta script
- Todo artigo tem imagem: `cover_image_url` quando existe; senão (ou se a URL quebrar) uma ilustração SVG nas cores da marca, escolhida pelo slug
- `server/api/[...path].ts` – proxy `/api/**` → Django (`NUXT_API_BASE`). Mesma origem, sem CORS.
- `shared/types/api.ts` – tipos espelhando os schemas do backend
- **SEO**: canonical, og:*, JSON-LD (`WebSite`/`Organization`, `BreadcrumbList`, `BlogPosting`, `Article`), sitemap e feeds usam `NUXT_PUBLIC_BLOG_URL` (URL pública, sem barra final; padrão `http://localhost:3000`), nunca o Host da requisição. Imagem social padrão em `public/og-default.jpg`. Categoria desconhecida em `/artigos?categoria=` responde 404; `?pagina=N` tem canonical próprio. HTML com `swr: 300` (`routeRules`); os endpoints abaixo têm cache de 1h.
- **Elementos visuais** são opcionais. Os agentes usam até 2 diagramas Mermaid e 3 destaques (Dica, Atenção ou Exemplo) por artigo, só quando facilitam a compreensão. Cada diagrama pede um resumo logo abaixo. A análise sinaliza excessos e preserva as edições manuais. Veja a [sintaxe e os limites](docs/visuais-nos-artigos.md).
- **Rotas do servidor** (`server/routes`, lógica pura em `server/utils` com testes): `/robots.txt` (libera tudo menos `/api/`; lista de robôs de IA em `server/utils/robots.ts`, decisão de negócio treino x busca), `/sitemap.xml`, `/feed.xml` (RSS, 20 últimos), `/llms.txt` e `/llms-full.txt`
- **Para agentes de IA**: `/artigos/{slug}.md` e `/clientes/{slug}.md` devolvem Markdown com front matter; as URLs sem `.md` também, quando o `Accept` prefere `text/markdown` (`server/middleware/markdown.ts`, com `Vary: Accept`). As páginas HTML trazem `<link rel="alternate" type="text/markdown">`.

- **Admin da equipe** (`/admin`, SPA sem SSR; só staff): `layouts/admin.vue` (menu lateral, toasts), `pages/admin/login.vue`, painel em `pages/admin/index.vue`; o chrome público fica em `layouts/default.vue`. Base para as telas de conteúdo e de agentes: `useAdminApi()` (get/post/put/patch/del/upload, erros do Django traduzidos em `AdminApiError` com `fields`), `useToast()`, `ensureAdminSession()` (middleware `admin.global.ts`) e os componentes `app/components/admin/Admin*` (DataTable, Pagination, StatusBadge, Field/Input/Textarea/Select/Toggle/TagsInput, ConfirmDialog, Card, Stat, EmptyState, PageHeader); a documentação de uso está no cabeçalho de cada arquivo.
- **Segurança do admin** (por quê: as páginas públicas são SSR com SWR de 5 min; se uma sessão de staff vazasse para um fetch público, a visão com rascunhos poderia ser cacheada e servida a todos):
  1. o proxy público `/api/**` **remove `Authorization` e `Cookie`** antes de ir ao Django (`server/utils/admin-security.ts`); nada autenticado passa por ele;
  2. o admin fala só com o BFF `/admin-api/**` (`server/routes/admin-api`): `auth/login` troca e-mail/senha por JWT no Django e guarda `ge_admin_access`/`ge_admin_refresh` em cookies `httpOnly`, `SameSite=Strict`, `Path=/admin-api` (`Secure` em https/produção; `maxAge` = `exp` do JWT). Conta sem `is_staff` recebe 403 e os cookies são limpos; `auth/logout` revoga o refresh no Django (best-effort) e limpa os cookies. O token nunca chega ao JS do navegador; as demais rotas encaminham para `/api/<path>` com `Authorization: Bearer`, renovam o access com o refresh (uma vez) e aceitam JSON e multipart (até 25 MB). `/admin-api/token/**` não é exposto;
  3. CSRF: além do `SameSite=Strict`, métodos que escrevem exigem `Origin`/`Referer` do mesmo host (403 senão); tudo sob `/admin-api` responde `cache-control: no-store`;
  4. `routeRules` de `/admin/**`: `ssr: false`, `x-robots-tag: noindex, nofollow`, `no-store` (nenhuma regra `swr` casa com ele); `robots.txt` bloqueia `/admin/` e `/admin-api/`.

```sh
cd src/frontend
bun install
bun run dev        # http://localhost:3000, com o Django em http://localhost:8000
bun run test       # vitest: unit (Node) + nuxt (componentes e página com API mockada)
bun run typecheck
```

## Testes

Todo código novo vem acompanhado de testes, em dois níveis:

- **Unitários**: ficam em `apps/<app>/tests/` e `core/tests/`. Os de schema/validators rodam sem banco; os de services/models usam o banco.
- **HTTP**: ficam em `api/tests/` e passam pela stack inteira (rota → auth JWT → schema → service → resposta).

```sh
docker compose up -d db
uv run pytest                    # rodar na raiz do repo
uv run pytest --cov              # com cobertura
uv run pytest src/backend/api    # só os testes HTTP
```

As fixtures compartilhadas (`staff`, `reader`, `api`, `staff_api`, `article_factory`...) ficam em `src/backend/conftest.py`.
