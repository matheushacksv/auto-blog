from apps.workflows.models import StepKind


def field(name, type_, label, default, **constraints):
    return {"name": name, "type": type_, "label": label, "default": default, **constraints}


MAX_VISITS = field("max_visits", "int", "Máximo de visitas", 3, min=1, max=10)

KINDS = {
    StepKind.RESEARCH: ("Pesquisa o tema e reúne notas.", True, False, [], []),
    StepKind.DRAFT: (
        "Escreve o artigo a partir das notas.", True, False,
        [field("target_words", "int", "Número de palavras", None, min=300, max=5000)],
        ["word_count"],
    ),
    StepKind.REWRITE: ("Reescreve o artigo atual.", True, True, [], ["word_count"]),
    StepKind.IMAGE: (
        "Gera a capa do artigo.", False, True,
        [
            field("model", "str", "Modelo", "gpt-image-1"),
            field("style", "str", "Estilo", ""),
            field("size", "enum", "Tamanho", "1536x1024", options=["1536x1024", "1024x1024", "1024x1536"]),
        ],
        ["has_cover"],
    ),
    StepKind.REVIEW: (
        "Avalia o artigo e dá feedback.", True, True,
        [field("threshold", "int", "Nota mínima", 80, min=0, max=100)],
        ["score", "approved"],
    ),
    StepKind.PUBLISH: (
        "Salva o artigo com o status escolhido.", False, True,
        [field("status", "enum", "Status", "published", options=["published", "review", "draft"])],
        [],
    ),
}


def step_kinds():
    return [
        {
            "kind": kind, "label": kind.label, "description": description,
            "needs_agent": agent, "needs_article": article, "terminal": kind == StepKind.PUBLISH,
            "config_fields": [*fields, MAX_VISITS], "vars": ["iteration", *variables],
        }
        for kind, (description, agent, article, fields, variables) in KINDS.items()
    ]


def templates():
    def step(key, kind, name, *, instructions="", config=None, transitions=None):
        return {
            "key": key, "kind": kind, "name": name, "agent_id": None,
            "instructions": instructions, "config": config or {}, "transitions": transitions or [],
        }

    def template(key, name, description, steps):
        return {"key": key, "name": name, "description": description, "workflow": {
            "name": name, "description": description, "steps": steps,
        }}

    research = step("pesquisa", "research", "Pesquisar")
    draft = step("rascunho", "draft", "Escrever rascunho")
    publish = step("publicar", "publish", "Publicar", config={"status": "published"})

    def review(fallback):
        return step("revisao", "review", "Revisar", config={"threshold": 80}, transitions=[
            {"when": {"var": "score", "op": ">=", "value": 80}, "goto": "publicar"},
            {"when": None, "goto": fallback},
        ])

    return [
        template("fluxo-completo", "Fluxo completo", "Pesquisa, escrita, capa e revisão com reescrita.", [
            research, draft,
            step("apelativo", "rewrite", "Deixar mais apelativo", instructions="deixe mais apelativo",
                 config={"max_visits": 2}),
            step("capa", "image", "Gerar capa"), review("apelativo"), publish,
        ]),
        template("rascunho-revisado", "Rascunho revisado", "Pesquisa, escrita e revisão.", [
            research, draft, review("end"), publish,
        ]),
    ]
