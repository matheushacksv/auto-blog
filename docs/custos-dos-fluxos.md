# Custos dos fluxos: modelo por etapa e estimativa de custo

Objetivo:
- Cada etapa do fluxo pode trocar o **modelo** e o **esforço** do agente sem mexer no agente.
- A capa tem **qualidade** configurável.
- O editor de fluxo mostra o **custo médio estimado** de cada etapa e do fluxo inteiro.
- A tela da execução mostra o **custo real** de cada etapa e o total.

## Preços (USD por 1M de tokens; fonte única no backend)

A fonte única é `apps/dashboard/usage.py`, que já tem `TEXT_RATES` para os modelos Claude e GPT. Acrescentar:

- `IMAGE_RATES` cobre `gpt-image-2.5-flare` (padrão) e `gpt-image-2` (execuções antigas), ambos `{"input": "5", "output": "30"}`. O input é texto do prompt, o output são
  os tokens de imagem. O `usage` da OpenAI vem em `input_tokens` e `output_tokens` e já é gravado no
  step run.
- `WEB_SEARCH_USD = Decimal("0.01")` por busca (US$ 10 por 1.000). O número real de buscas não é gravado,
  então a estimativa usa o teto `MAX_SEARCHES` (5) quando a etapa de pesquisa tem busca na web.
- A função `_estimate` passa a cobrir imagem também. Ela já devolvia `None` para modelo desconhecido.
- Expor `estimate_cost(model, input_tokens, output_tokens, image=False) -> Decimal | None`, para reuso.

## Modelo e esforço por etapa

Nas etapas com agente (`research`, `draft`, `rewrite` e `review`), a config da etapa aceita dois campos
opcionais:
- `model`: precisa estar em `PROVIDERS[agent.provider]["models"]`. Modelo fora da lista dá erro de
  validação ao salvar o fluxo (400 com mensagem em pt-BR).
- `effort`: um de `low`, `medium`, `high` ou `xhigh`.

Ausente ou vazio significa usar o valor do agente. O runner (`apps/workflows/runner.py`, `AgnoStepRunner`)
usa `config.get("model") or agent.model` e `config.get("effort") or agent.effort` no `WritingBrief`.
O `model_used` do step run reflete o modelo efetivo. O catálogo das etapas (`apps/workflows/catalog.py`)
ganha esses dois campos, para o editor e a simulação conhecerem.

A etapa `image` ganha a config `quality`:
- valores `low`, `medium`, `high` ou `auto`;
- padrão `medium`, aplicado também quando o campo está ausente.

Ela é repassada em `images.generate(quality=...)` (`generate_image` em runner.py) e também vale para a
regeração de capa na revisão.

## Estimativa: `POST /api/workflows/estimate` (staff)

O corpo é igual ao da simulação: `{ steps: WorkflowStepInput[], mode }`.

Resposta:

```json
{
  "steps": [
    {"key": "pesquisa", "kind": "research", "model": "claude-sonnet-5-5", "effort": "medium",
     "input_tokens": 120000, "output_tokens": 12000, "usd": "0.36", "basis": "history", "samples": 7,
     "repeats": {"min": 1, "max": 1}}
  ],
  "total_min_usd": "0.42",
  "total_max_usd": "0.71",
  "notes": ["A pesquisa inclui até 5 buscas na web (US$ 0,05)."]
}
```

### Tokens médios de cada etapa

- Média dos últimos 20 step runs com sucesso, agrupados por `kind`. A pesquisa também se separa por
  `use_web_search` do agente.
- Sem histórico, usar os padrões abaixo e marcar `basis: "default"`:

| Etapa | Entrada | Saída |
|---|---|---|
| Pesquisa com busca | 120k | 12k |
| Pesquisa sem busca | 8k | 4k |
| Rascunho (`draft`) | 16k | 9k |
| Reescrita (`rewrite`) | 18k | 7k |
| Revisão (`review`) | 16k | 5k |
| Imagem | 100 | 1.500 |

### Modelo efetivo

Override da etapa, senão o modelo do agente. Para imagem, o `model` da config.

### Custo e repetições

- O custo usa `estimate_cost` com esse modelo. Na pesquisa com busca na web, soma
  `MAX_SEARCHES × WEB_SEARCH_USD`.
- `repeats`:
  - `min` é a passagem sem reescrita. A etapa `rewrite` e a segunda `review` contam 0 no mínimo.
  - `max` considera `rewrite.max_visits` (padrão 3) e uma `review` a mais para cada reescrita.
  - O caminho e as visitas vêm do motor de simulação (`simulate`), em dois cenários: notas altas
    (mínimo) e notas sempre abaixo do limite (máximo).
- `approval` e `publish` custam 0.
- Os totais são `Σ usd × repeats`, devolvidos como string decimal com 2 casas.

### Testes (pytest)

- padrões sem histórico;
- média com histórico;
- override de modelo;
- imagem por qualidade (o padrão vale);
- busca na web;
- mínimo e máximo com reescrita;
- modelo desconhecido gera `usd: null` e uma nota.

## Custo real na execução

- `WorkflowRunOut.steps[]` ganha `cost_usd: str | null`, calculado do `model_used` e dos tokens. Para
  imagem, usa `IMAGE_RATES`.
- `WorkflowRunOut` ganha `cost_usd` (soma das etapas, ignorando nulos) e `cost_partial: bool`. O
  `cost_partial` fica true se alguma etapa com tokens teve custo nulo.
- A lista de execuções (`/api/executions`) também ganha `cost_usd` em cada item, quando há tokens.

## Frontend

- **Editor de fluxo, painel da etapa com agente:** seção "Modelo e esforço".
  - Select "Modelo":
    - primeira opção "Padrão do agente (Claude Sonnet 5.5)";
    - depois os modelos do provedor do agente, com o preço por 1M ao lado.
  - Select "Esforço": "Padrão do agente (Médio)" e Baixo, Médio, Alto e Muito alto.
  - Link "Editar agente ↗", que abre `/admin/agentes/{id}` em outra aba.
  - Ajuda curta: "Modelos menores custam menos; teste a qualidade antes de trocar o redator."
- **Etapa de imagem:** select "Qualidade" com Baixa, Média (padrão), Alta e Automática.
- **Custo estimado:**
  - Cada etapa mostra um selo "≈ US$ 0,12" no canvas e no painel.
  - O cabeçalho do editor mostra "Custo estimado por artigo: US$ 0,42 – 0,71", com tooltip ou
    explicação: "mínimo sem reescrita; máximo com todas as reescritas". As notas aparecem num `<details>`.
  - A chamada a `/workflows/estimate` é feita com debounce (~600 ms) a cada mudança das etapas.
  - Em erro, mostra "Estimativa indisponível" sem quebrar o editor.
  - Selo "estimativa padrão" quando `basis` é `default`.
- **Execução (`/admin/fluxos/execucoes/{id}`):** custo por etapa ao lado dos tokens e total no topo
  ("US$ 0,58"), com "parcial" se `cost_partial`.
- **Lista de execuções:** coluna "Custo".
- Formato em pt-BR: "US$ 0,42".
- Testes com vitest.
