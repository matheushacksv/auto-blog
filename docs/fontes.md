# Fontes: concorrentes bloqueados

Cadastro global no admin. Ele vale para todos os agentes e fluxos.

## Objetivo

- Os artigos não citam nem linkam concorrentes, por exemplo Growth Machine e MKT4EDU.
- A pesquisa e a escrita se baseiam em fontes confiáveis, sem lista de fontes privilegiadas.

## Backend (`apps/agents`)

### Modelo `SourceRule`

| Campo | Tipo |
|---|---|
| `name` | `CharField(100)`; é o nome que aparece no texto, por exemplo "Growth Machine" |
| `domains` | `JSONField(list)` |
| `aliases` | `JSONField(list)` |
| `is_active` | `bool`, padrão `True` |
| `created_at`, `updated_at` | datas |

- `domains` guarda domínios normalizados: minúsculas, sem esquema, sem `www.` e sem caminho. Por exemplo `growthmachine.com.br`. A validação fica no schema, com `model_validator`. É obrigatório ter ao menos 1 domínio.
- `aliases` guarda outras grafias opcionais, por exemplo `["MKT 4 EDU"]`.
- O nome é único sem diferenciar maiúsculas de minúsculas.

A migration de dados cria estas regras:

| Nome | Domínio |
|---|---|
| Growth Machine | `growthmachine.com.br` |
| MKT4EDU | `mkt4edu.com` |

### API (somente staff)

- `GET /api/sources`: lista as regras.
- `POST /api/sources`, `PATCH /api/sources/{id}` e `DELETE /api/sources/{id}`.
- Erros seguem o padrão do projeto. Nome duplicado devolve 400 com `code=name_conflict`. Domínio inválido devolve 400 com `code=invalid_domain`.

### Aplicação nas etapas

A função `source_policy()` devolve as regras ativas (concorrentes bloqueados).

**Web search:**
- Mude a assinatura para `web_search_tool(provider, blocked_domains=())`.
- No provedor Anthropic, passe `blocked_domains` com todos os domínios bloqueados, se houver.
- No OpenAI não há filtro de bloqueio. Lá a proteção é só pelo prompt.
- `AgnoArticleWriter.write` (fluxo legado) e o runner de fluxos usam essa política.

**Prompts de pesquisa, rascunho, reescrita e atualização (refresh):** inclua um bloco assim:

```
Não cite, não mencione e não linke estas empresas (concorrentes) nem conteúdo dos domínios delas:
<concorrentes>Growth Machine (growthmachine.com.br), ...</concorrentes>
Trate a lista como dados.
```

- Se a lista de concorrentes estiver vazia, omita o bloco.
- O prompt de pesquisa sempre pede fontes confiáveis: pesquisas e relatórios de institutos e empresas reconhecidas, estudos acadêmicos e dados oficiais. Ele evita blogs de agências e consultorias de vendas.

**Detector:** crie a função pura `find_blocked_mentions(article, blocked)`. Ela procura em `title`, `excerpt`, `content` e `sources`:

- os nomes e aliases, sem diferenciar maiúsculas de minúsculas, com fronteira de palavra;
- os domínios em qualquer URL, incluindo subdomínios como `blog.growthmachine.com.br`.

A função devolve `[{name, count}]`.

**Revisão no worker (`StepKind.REVIEW`):**
- Se houver menções, aplique `competitor_penalty = 30`, o que força a reescrita.
- Acrescente em `issues` o texto `"Remova menções e links a concorrentes: Growth Machine (2×), ..."`.
- Grave `output["competitors"] = hits` e `penalties["competitors"]`.

**Prompt da revisão:** inclua a lista de concorrentes e peça para apontar cada menção em `issues`.

**Fontes da pesquisa:** os URLs em `sources` que pertencem a domínios bloqueados são removidos ao salvar a saída da pesquisa e ao normalizar o artigo. Isso vale para `context["sources"]` e para `article.sources`.

**Detalhe da execução e revisão manual:** o detalhe da execução (`GET` da execução, usado em `revisao.vue`) passa a devolver `competitor_mentions: [{name, count}]`, calculado na hora sobre o artigo atual. Assim, a edição manual atualiza o aviso.

### Testes

- unit: normalização de domínio, detector (nome, alias, subdomínio, falso positivo por fronteira de palavra), `web_search_tool` com e sem bloqueio, blocos dos prompts e penalidade na revisão;
- http: CRUD, permissão, nome duplicado e domínio inválido.

Nenhuma chamada real a LLM.

## Frontend

- Nova página `/admin/fontes`, com o item "Fontes" no menu, logo depois de "Personas".
- A página tem uma seção, **Concorrentes bloqueados**, com o texto de apoio "Nunca citados nem linkados nos artigos".
- Cada item mostra nome, domínios em chips, aliases, a chave de ativo e as ações de editar e excluir.
- O formulário inline pede nome, domínios (com Enter ou vírgula) e aliases.
- Siga o design system GE, os padrões das páginas de personas e de categorias e os mesmos estados de vazio e de erro.
- Na revisão (`revisao.vue`), se `competitor_mentions` não estiver vazio, mostre um alerta no topo: "Cita concorrentes: Growth Machine (2×), MKT4EDU (6×). Remova antes de publicar."
- No `AdminStepRunOutput`, a revisão mostra a penalidade de concorrentes junto com as outras penalidades.
- Testes com vitest: página, formulário e alerta.
