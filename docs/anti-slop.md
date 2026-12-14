# Anti "AI slop" embutido em todos os agentes

Objetivo: textos sem os vícios típicos de IA, para qualquer agente e independente das
instruções escritas no painel. Isso complementa `docs/seo-e-busca-por-ia.md`.

## 1. Regras de estilo fixas — `apps/agents/writer.py`

Crie a constante `STYLE_RULES`, anexada em `build_system_prompt` logo depois de
`SEO_GEO_RULES`, com a mesma precedência: vale sempre, e a linha editorial não a remove.
Conteúdo, conciso e em português:

- Vá direto ao ponto. Nada de aberturas genéricas sobre "o mundo atual" ou "a era digital".
- Não use as expressões listadas em `SLOP_PHRASES`. Gere a lista no prompt a partir da
  constante, para manter uma única fonte.
- Prefira o concreto ao abstrato: exemplo real, número, nome, passo prático. Cada seção
  deve trazer algo que o leitor possa aplicar ou verificar.
- Não termine parágrafos com frases de efeito vazias nem com perguntas retóricas.
- A conclusão não repete o texto: traz o próximo passo prático.
- Evite tríades automáticas ("rápido, eficiente e escalável") e o excesso de travessões.
- Varie o tamanho das frases e use voz ativa.
- Não use emojis.

## 2. Detector determinístico — novo `apps/agents/slop.py`

- `SLOP_PHRASES: tuple[str, ...]` traz cerca de 40 expressões em pt-BR, em minúsculas e
  sem acento opcional. Inclua ao menos:
  - "no mundo atual", "nos dias de hoje", "na era digital", "cenário atual";
  - "é importante ressaltar", "vale ressaltar", "vale destacar", "é fundamental";
  - "em suma", "em resumo", "em conclusão", "por fim, mas não menos importante";
  - "mergulhar", "mergulho profundo", "jornada", "desbloquear", "potencializar",
    "alavancar", "revolucionar", "divisor de águas", "virada de jogo";
  - "no cenário em constante evolução", "cada vez mais", "sem sombra de dúvidas",
    "não é apenas", "mais do que nunca", "o céu é o limite";
  - "neste artigo, vamos", "neste artigo você vai", "descubra como", "prepare-se";
  - "robusto", "holístico", "sinergia", "tapeçaria", "navegar pelo".
- `detect_slop(text) -> list[dict]` devolve `{"phrase", "count"}` por expressão encontrada.
  - A busca ignora maiúsculas e acentos (normalização NFKD) e respeita limites de palavra.
  - Ignora blocos de código e o conteúdo de links (só a URL).
  - Ordena por `count` decrescente.
- `slop_penalty(hits) -> int` soma 4 pontos por ocorrência, com teto de 30.
- Também conta como um hit `"travessão excessivo"` quando há mais de 1 "—" a cada 150 palavras.

## 3. Revisão dos fluxos pune o slop — `apps/workflows/worker.py` (`_advance`, `REVIEW`)

Depois da nota do LLM:

- `hits = detect_slop(article.content + title + excerpt)`.
- `score = max(0, score - slop_penalty(hits))`.
- `approved` é recalculado com a nota já penalizada.
- Se houver hits, acrescente a `issues` a linha: "Remova clichês de IA: <frase (n×)>, ...".
- Grave `output["slop"] = {"hits": hits, "penalty": n, "llm_score": nota_original}`.
- `last_review.issues` já segue para a reescrita (feito no SEO).

O prompt da revisão (`runner.py`) passa a citar, em uma linha, "linguagem genérica de IA"
como critério de clareza.

## 4. Jobs individuais (sem etapa de revisão) — `apps/agents/services.py`

- Calcule `detect_slop` no artigo normalizado e guarde contagem e frases no resultado do
  job, se houver campo JSON de metadados.
- Se não houver esse campo, não crie migração só para isso: registre só no log.
- Não bloqueie a publicação. A autonomia é mantida.

## 5. Frontend (mínimo)

Na tela da execução do fluxo, no painel da etapa de revisão, quando `output.slop` existir:

- mostre "Nota da IA: X · Penalidade por clichês: −Y · Nota final: Z";
- mostre a lista das frases com a contagem.

Reuse os estilos existentes do painel.

## Testes

- **pytest:**
  - `detect_slop` com acentos e maiúsculas, limites de palavra ("jornadas" não conta, a
    menos que esteja na lista), blocos de código ignorados e a regra do travessão;
  - teto da penalidade;
  - a revisão do fluxo reprova o artigo quando a penalidade derruba a nota abaixo do
    `threshold`;
  - `build_system_prompt` contém `STYLE_RULES` e as frases.
- **vitest:** o painel de revisão exibe a penalidade e as frases.
- Nenhuma chamada real a LLM.
