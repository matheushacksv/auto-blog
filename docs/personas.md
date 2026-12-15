# Personas: autores exibidos nos artigos

Objetivo: cadastrar **personas** (nome, avatar, cargo, bio) que assinam os artigos no blog, no lugar
do usuário admin. A persona é **só assinatura**: não muda o prompt nem o texto gerado.

## Regras de negócio

- A persona pode ser restrita a categorias. Lista vazia significa que ela pode assinar qualquer categoria.
- Um artigo com persona só é válido se a persona estiver ativa ao ser escolhida e permitir a categoria
  do artigo. Artigo sem categoria aceita apenas persona sem restrição.
- Fluxos (`Workflow`) escolhem a persona de três modos:
  - `none`: sem persona. O artigo continua assinado pelo usuário, como hoje.
  - `fixed`: sempre a persona `persona_id`. Ao salvar o fluxo, ela precisa permitir a categoria dele.
  - `random`: sorteia, a cada execução, entre as personas **ativas** ligadas **explicitamente** à
    categoria `persona_category_id`. Se o campo vier vazio, usa a categoria do fluxo. Personas sem
    restrição de categoria **não** entram no sorteio.
- Momento da escolha: no início da execução (`WorkflowRun`, antes da primeira etapa). A escolha é gravada
  em `run.context["persona_id"]`, para a revisão e a prévia mostrarem quem vai assinar.
  - No modo `random` sem nenhuma persona elegível, a execução segue sem persona e registra um aviso no log.
  - No modo `fixed`, se a persona tiver sido desativada ou apagada, segue sem persona da mesma forma.
  - A publicação aplica `article.persona = persona_id`, se o id ainda existir; se não, `null`.
- Na revisão manual, o revisor pode trocar a assinatura (campo "Assinado por"). `POST /workflows/runs/{id}/approval`
  aceita `persona_id` opcional: ausente mantém a escolha da execução, `null` tira a persona (assina o usuário) e um id
  usa aquela persona. A persona precisa existir, estar ativa e permitir a categoria da execução, senão 400. Vale para
  aprovar e pedir ajustes (grava em `run.context["persona_id"]`); em rejeitar é ignorado. O painel só envia o campo
  se o revisor mudou o valor, e bloqueia "Aprovar" enquanto a persona selecionada for inativa ou incompatível.
- Fluxos de atualização (`refresh`) **não** trocam a persona do artigo existente.
- Jobs avulsos de agente (`GenerationJob`) não usam persona nesta rodada.
- Apagar uma persona faz `article.persona = NULL` (`SET_NULL`). O artigo volta a mostrar o usuário.
  O painel avisa quantos artigos ela assina antes de apagar.

## Backend

### Modelo

Novo app `apps/personas`, com o modelo `Persona`:

| Campo | Tipo e regra |
|---|---|
| `name` | Obrigatório, até 80 caracteres. |
| `slug` | Único, gerado do nome e editável. |
| `role` | Cargo ou título. Opcional, até 100 caracteres. |
| `bio` | Opcional, até 800 caracteres. |
| `avatar_url` | URL, como `cover_image_url`. Upload pelo fluxo de mídia existente. |
| `avatar_x`, `avatar_y` | Float 0–100, padrão 50. Posição da foto no círculo (`object-position` em %). |
| `avatar_zoom` | Float 1–3, padrão 1. Zoom da foto no círculo. |
| `linkedin_url` | URL opcional. |
| `categories` | Many-to-many com `articles.Category`, opcional. |
| `is_active` | Padrão `True`. |
| `created_at`, `updated_at` | Datas automáticas. |

Outros modelos:
- `Article.persona`: FK nullable para `Persona`, com `on_delete=SET_NULL`.
- `Workflow`:
  - `persona_mode`: `none`, `fixed` ou `random`. Padrão `none`.
  - `persona`: FK nullable, `SET_NULL`.
  - `persona_category`: FK nullable para `Category`, `SET_NULL`.

### API admin (staff)

- `GET /api/personas` lista as personas, com `article_count` e as categorias `{id, name, slug}`.
- O admin lê e grava `avatar_focus: {x, y, zoom}` (fora das faixas devolve 422, como os demais campos). O mesmo objeto sai em `PersonaOut`, no `author` público (`null` para usuário), em `/api/authors/{slug}` e em `WorkflowRunOut.persona`.
- `POST /api/personas`, `GET /api/personas/{id}`, `PATCH /api/personas/{id}` e `DELETE /api/personas/{id}`.
  - O corpo aceita `category_ids: int[]`.
  - Slug duplicado devolve 409.
- Artigos admin (create e update) aceitam `persona_id: int | null`.
  - A persona é validada contra a categoria final do artigo. Persona incompatível devolve 400.
  - A saída admin inclui `persona: {id, name, slug, avatar_url} | null`.
- Fluxos (create, update e out) aceitam e devolvem `persona_mode`, `persona_id` e `persona_category_id`.
  - O out também traz `persona` e `persona_category` resumidos.
  - Validação ao salvar:
    - `fixed` exige `persona_id` compatível com a categoria do fluxo.
    - `random` exige uma categoria efetiva, a do campo ou a do fluxo.
- `WorkflowRunOut` ganha `persona: {id, name, slug, role, avatar_url} | null`, lido de
  `context["persona_id"]`.

### API pública

- `author` de artigo, tanto na lista quanto no detalhe, passa a ter o formato
  `{ id, name, slug: str|null, role: str, avatar_url: str|null, bio: str, kind: "persona"|"user" }`.
  - Com persona, os dados vêm dela e `kind` é `"persona"`.
  - Sem persona, os dados vêm do usuário: `slug` null, `role`, `bio` e `avatar` vazios, `kind` `"user"`.
  - Todos os campos novos são aditivos, então o frontend atual não quebra.
- `GET /api/authors/{slug}` devolve `{ id, name, slug, role, bio, avatar_url, linkedin_url }` de persona
  ativa.
  - Persona inativa devolve 404.
  - Os artigos vêm de `GET /api/articles?author=<slug>` (novo filtro, paginado, só publicados).
- `GET /api/authors` lista as personas ativas com pelo menos um artigo publicado
  (`slug`, `name`, `updated_at`), para o sitemap.
- Versões de artigo (`apps/articles/versions.py`) incluem `persona_id` no snapshot e no restore.

### Testes

Backend com pytest, unit e http:
- CRUD e validação de categoria;
- compatibilidade artigo/persona;
- fluxo `fixed`, `random` (mockar `random.choice`) e `random` sem elegível;
- publicação aplica a persona, e `refresh` não troca;
- `author` público com e sem persona;
- endpoints de autor;
- 404 de persona inativa;
- `SET_NULL` ao apagar.

## Frontend

- **Admin, nova seção "Personas"** no menu lateral, entre "Agentes de IA" e "Fluxos".
  - Lista em cards: avatar, nome, cargo, categorias, nº de artigos, ativa.
  - Formulário com:
    - avatar (upload pela mídia, prévia circular);
    - "Ajustar enquadramento" (com foto): círculo de 180px onde se arrasta a foto (mouse/toque), slider
      "Zoom" 1×–3×, setas (1%) e +/− no teclado e "Centralizar". Não recorta o arquivo: grava
      `avatar_focus` e o `AuthorAvatar` aplica por CSS (`object-position`, `scale`) em todo lugar
      (byline, página do autor, listas, prévia). Trocar a foto zera o enquadramento;
    - nome, slug, cargo e bio (contador de 800);
    - LinkedIn;
    - categorias (multi-seleção; vazio = "Todas as categorias");
    - ativa.
  - Excluir pede confirmação e mostra quantos artigos ficarão sem persona.
- **Fluxo:** seção "Assinatura" no editor de fluxo, com três opções:
  - Sem persona;
  - Persona fixa, com um select filtrado pelas compatíveis com a categoria do fluxo;
  - Sortear entre personas da categoria:
    - um select de categoria, que por padrão é a do fluxo;
    - abaixo, a lista das personas elegíveis, ou o aviso "Nenhuma persona ligada a esta categoria".
- **Artigo (formulário admin):** select "Assinado por" no painel lateral.
  - As opções são "Usuário (padrão)" e as personas compatíveis com a categoria escolhida.
  - Se a categoria mudar e a persona ficar incompatível, aparece um aviso inline e não salva.
- **Revisão:** mostrar "Assinado por: {persona}" com o avatar na linha da categoria. A prévia "Ver no
  blog" usa nome, avatar e cargo da persona.
- **Blog público:**
  - Byline: avatar da persona (imagem circular) no lugar das iniciais, e o nome com link para
    `/autores/{slug}` quando `kind === "persona"`.
  - Nova página `/autores/[slug]`:
    - avatar grande, nome, cargo, bio e LinkedIn;
    - lista paginada de artigos, reutilizando `ArticleCard`;
    - SEO: title, description, canonical e JSON-LD `ProfilePage` com `mainEntity` `Person`.
  - JSON-LD do artigo: `author` como `Person`, com `name`, `url` da página do autor e `image`.
  - Sitemap com `/autores/{slug}` (`server/utils/sitemap.ts`), e a versão `.md` não é necessária.
- Testes com vitest e nuxt: formulário da persona, seção de assinatura do fluxo, select do artigo, byline
  com e sem persona, página do autor e sitemap.

## Dados

Depois do deploy, o admin cadastra as personas e define a persona do artigo existente pelo painel.
