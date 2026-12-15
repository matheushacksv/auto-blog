from apps.agents.models import WritingAgent
from apps.workflows.models import StepKind


def field(name, type_, label, default, **constraints):
    return {"name": name, "type": type_, "label": label, "default": default, **constraints}


MAX_VISITS = field("max_visits", "int", "Máximo de visitas", 3, min=1, max=10)

AGENT_FIELDS = [
    field("model", "str", "Modelo", ""),
    field("effort", "enum", "Esforço", "", options=WritingAgent.Effort.values),
]

KINDS = {
    StepKind.RESEARCH: ("Pesquisa o tema e reúne notas.", True, False, AGENT_FIELDS, []),
    StepKind.DRAFT: (
        "Escreve o artigo a partir das notas.", True, False,
        [field("target_words", "int", "Número de palavras", None, min=300, max=5000), *AGENT_FIELDS],
        ["word_count"],
    ),
    StepKind.REWRITE: ("Reescreve o artigo atual.", True, True, AGENT_FIELDS, ["word_count"]),
    StepKind.IMAGE: (
        "Gera a capa do artigo.", False, True,
        [
            field("model", "str", "Modelo", "gpt-image-2.5-flare"),
            field("quality", "enum", "Qualidade", "medium", options=["low", "medium", "high", "auto"]),
            field("style", "str", "Estilo", ""),
            field("size", "enum", "Tamanho", "1536x1024", options=["1536x1024", "1024x1024", "1024x1536"]),
        ],
        ["has_cover"],
    ),
    StepKind.REVIEW: (
        "Avalia o artigo e dá feedback.", True, True,
        [field("threshold", "int", "Nota mínima", 80, min=0, max=100), *AGENT_FIELDS],
        ["score", "approved"],
    ),
    StepKind.APPROVAL: (
        "Espera aprovação humana antes de seguir.", False, True,
        [
            field("timeout_hours", "int", "Prazo de espera (horas)", None, min=1, max=720, nullable=True),
            field("on_timeout", "enum", "Ao expirar", "review", options=["approve", "review"]),
        ],
        ["score", "approved"],
    ),
    StepKind.PUBLISH: (
        "Salva o artigo com o status escolhido.", False, True,
        [field("status", "enum", "Status", "published", options=["published", "review", "draft"])],
        [],
    ),
}


def _public_field(item):
    return {key: value for key, value in item.items() if key != "nullable"}


def step_kinds():
    return [
        {
            "kind": kind, "label": kind.label, "description": description,
            "needs_agent": agent, "needs_article": article, "terminal": kind == StepKind.PUBLISH,
            "config_fields": [*(_public_field(item) for item in fields), MAX_VISITS], "vars": ["iteration", *variables],
        }
        for kind, (description, agent, article, fields, variables) in KINDS.items()
    ]


def templates():
    def step(key, kind, name, *, instructions="", config=None, transitions=None):
        return {
            "key": key, "kind": kind, "name": name, "agent_id": None,
            "instructions": instructions, "config": config or {}, "transitions": transitions or [],
        }

    def template(key, name, description, steps, **workflow):
        return {"key": key, "name": name, "description": description, "workflow": {
            "name": name, "description": description, "steps": steps, **workflow,
        }}

    research = step("pesquisa", "research", "Pesquisar")
    draft = step("rascunho", "draft", "Escrever rascunho")
    publish = step("publicar", "publish", "Publicar", config={"status": "published"})

    def review(fallback):
        return step("revisao", "review", "Revisar", config={"threshold": 80}, transitions=[
            {"when": {"var": "score", "op": ">=", "value": 80}, "goto": "publicar"},
            {"when": None, "goto": fallback},
        ])

    review_human = step(
        "revisao", "review", "Revisar IA", config={"threshold": 80},
        transitions=[
            {"when": {"var": "score", "op": ">=", "value": 80}, "goto": "aprovacao"},
            {"when": None, "goto": "reescrita"},
        ],
    )
    rewrite = step(
        "reescrita", "rewrite", "Reescrever", instructions="Corrija o artigo conforme o feedback.",
        transitions=[{"when": None, "goto": "revisao"}],
    )
    approval = step(
        "aprovacao", "approval", "Aprovação manual",
        config={"timeout_hours": 48, "on_timeout": "review"},
        transitions=[
            {"when": {"var": "approved", "op": "==", "value": True}, "goto": "publicar"},
            {"when": {"var": "approved", "op": "==", "value": False}, "goto": "reescrita"},
        ],
    )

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
        template(
            "revisado-por-humano", "Revisado por humano",
            "Pesquisa, escrita, revisão com reescrita, aprovação manual e publicação.",
            [research, draft, review_human, rewrite, approval, publish],
        ),
        template(
            "atualizar-artigos-em-queda", "Atualizar artigos em queda",
            "Toda segunda, escolhe um artigo publicado que perdeu tráfego no Google e o atualiza.",
            [
                research,
                step(
                    "atualizacao", "draft", "Atualizar artigo",
                    instructions="Atualize o artigo existente conforme o motivo e as buscas informados.",
                ),
                step("revisao", "review", "Revisar", config={"threshold": 80}, transitions=[
                    {"when": {"var": "score", "op": ">=", "value": 80}, "goto": "publicar"},
                    {"when": None, "goto": "reescrita"},
                ]),
                step(
                    "reescrita", "rewrite", "Reescrever", instructions="Corrija o artigo conforme o feedback.",
                    config={"max_visits": 2}, transitions=[{"when": None, "goto": "revisao"}],
                ),
                publish,
            ],
            mode="refresh", cron_expression="0 6 * * 1",
        ),
    ]
