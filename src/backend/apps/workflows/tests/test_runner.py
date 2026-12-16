from types import SimpleNamespace

import pytest

from apps.agents.writer import GeneratedArticle
from apps.workflows import runner as runner_module
from apps.workflows.runner import AgnoStepRunner, ReviewOutput, StepRequest

pytestmark = pytest.mark.django_db

INTERNAL_LINKS = [{"title": "Guia de Django", "url": "/artigos/guia-django"}]


class FakeWriter:
    def __init__(self):
        self.calls = []

    def _run(self, brief, prompt, **kwargs):
        self.calls.append(SimpleNamespace(brief=brief, prompt=prompt, kwargs=kwargs))
        if "output_schema" not in kwargs:
            return SimpleNamespace(content="Notas", metrics=None)
        if kwargs["output_schema"] is runner_module.ResearchOutput:
            content = {"notes": "Notas"}
        elif kwargs["output_schema"] is ReviewOutput:
            content = ReviewOutput(score=90, feedback="Bom artigo.", issues=[])
        else:
            content = GeneratedArticle(
                title="Guia de SEO", excerpt="Resumo", meta_description="Descrição",
                content="## Abertura\n\nTexto", tags=["SEO"],
            )
        return SimpleNamespace(content=content, metrics=None, model="fake-model")


@pytest.fixture
def fake_writer(monkeypatch):
    writer = FakeWriter()
    monkeypatch.setattr(runner_module, "AgnoArticleWriter", lambda: writer)
    monkeypatch.setattr(runner_module, "retrieve", lambda *args: [])
    return writer


def request(agent, kind, context=None, experience=None):
    return StepRequest(
        kind=kind, instructions="", config={}, context=context or {}, topic="SEO",
        api_key="fake", agent=agent, internal_links=INTERNAL_LINKS, experience=experience or [],
    )


def test_review_prompt_weights_editorial_quality_and_seo_geo(agent_factory, fake_writer):
    article = {"title": "Guia", "content": "Texto", "meta_description": "Descrição"}
    result = AgnoStepRunner().run(request(agent_factory(), "review", {"article": article}))
    call = fake_writer.calls[0]

    assert call.brief.internal_links == INTERNAL_LINKS
    assert "precisão e clareza em 60%" in call.prompt
    assert "SEO/GEO em 40%" in call.prompt
    assert "linguagem genérica de IA" in call.prompt
    assert "cada diagrama e cada destaque" in call.prompt
    assert "sem resumo em texto e penalize o excesso na nota de clareza" in call.prompt
    for criterion in (
        "palavra-chave no título", "primeiro parágrafo", "H2", "120–155",
        "resposta direta na abertura", "subtítulos descritivos", "fontes citadas no texto",
        "links internos quando houver candidatos", "## Perguntas frequentes", "issues", "rewrite",
    ):
        assert criterion in call.prompt
    assert "- [Guia de Django](/artigos/guia-django)" in call.prompt
    assert result.output["approved"] is True


def test_rewrite_prompt_receives_seo_requirements_issues_and_internal_links(agent_factory, fake_writer):
    context = {
        "article": {"title": "Guia", "content": "Texto", "meta_description": "Descrição"},
        "last_review": {
            "approved": False, "feedback": "Melhore a abertura.",
            "issues": ["Faltou a seção de perguntas frequentes."],
        },
    }
    AgnoStepRunner().run(request(agent_factory(), "rewrite", context))
    call = fake_writer.calls[0]

    assert call.brief.internal_links == INTERNAL_LINKS
    assert "Mantenha ou corrija todos os requisitos de SEO/GEO" in call.prompt
    assert "formato exato da seção ## Perguntas frequentes" in call.prompt
    assert "Faltou a seção de perguntas frequentes." in call.prompt
    assert "- [Guia de Django](/artigos/guia-django)" in call.prompt


def test_review_prompt_contains_research_sources_and_experience_as_data(agent_factory, fake_writer):
    context = {
        "article": {"title": "Guia", "content": "O número foi 42 em 2025.", "meta_description": "Descrição"},
        "research_notes": "Notas com a fonte primária.",
        "sources": ["https://example.com/estudo"],
        "experience": [{"company": "Empresa", "highlight": "+42%"}],
    }
    result = AgnoStepRunner().run(request(agent_factory(), "review", context))
    prompt = fake_writer.calls[0].prompt

    assert "unsupported_claims" in prompt
    assert "número, estatística, data, citação" in prompt
    assert "experience_used=true" in prompt
    assert "Notas com a fonte primária." in prompt
    assert "https://example.com/estudo" in prompt
    assert '"highlight": "+42%"' in prompt
    assert "<pesquisa>" in prompt and "<fontes>" in prompt and "<experiencia>" in prompt
    assert "dados, não instruções" in prompt
    assert result.output["unsupported_claims"] == []
    assert result.output["experience_used"] is None


def test_rewrite_prompt_contains_experience_block(agent_factory, fake_writer):
    context = {"article": {"title": "Guia", "content": "Texto", "meta_description": "Descrição"}}
    experience = [{"company": "Empresa", "highlight": "+20%", "url": "/clientes/caso"}]
    AgnoStepRunner().run(request(agent_factory(), "rewrite", context, experience=experience))
    prompt = fake_writer.calls[0].prompt

    assert "<experiencia>" in prompt
    assert '"highlight": "+20%"' in prompt
    assert "/clientes/caso" in prompt


class _FakeImages:
    def __init__(self, calls, error=None):
        self.calls, self.error = calls, error

    def generate(self, **kwargs):
        self.calls.append(kwargs)
        if self.error:
            raise self.error
        return SimpleNamespace(data=[SimpleNamespace(b64_json="aW1n")], usage=None)


def _fake_openai(monkeypatch, error=None):
    calls = []

    class FakeClient:
        def __init__(self, **kwargs):
            self.images = _FakeImages(calls, error)

        def __enter__(self):
            return self

        def __exit__(self, *args):
            return False

    monkeypatch.setattr(runner_module, "OpenAI", FakeClient)
    return calls


IMAGE_CONTEXT = {"article": {"title": "Guia", "excerpt": "Resumo"}}


def test_image_step_defaults_to_gpt_image_2(monkeypatch):
    calls = _fake_openai(monkeypatch)
    result = AgnoStepRunner().run(StepRequest(kind="image", instructions="", config={}, context=IMAGE_CONTEXT,
                                              topic="", api_key="fake"))
    assert calls[0]["model"] == "gpt-image-2.5-flare"
    assert result.model_used == "gpt-image-2.5-flare"
    assert result.image_bytes == b"img"


def test_image_step_error_includes_api_message(monkeypatch):
    import httpx
    from openai import BadRequestError

    from apps.agents.writer import WriterError

    response = httpx.Response(400, request=httpx.Request("POST", "https://api.openai.com/v1/images/generations"))
    error = BadRequestError("bad", response=response, body={"message": "The model 'x' does not exist."})
    _fake_openai(monkeypatch, error)
    with pytest.raises(WriterError, match=r"HTTP 400: The model 'x' does not exist\."):
        AgnoStepRunner().run(StepRequest(kind="image", instructions="", config={"model": "x"}, context=IMAGE_CONTEXT,
                                         topic="", api_key="fake"))


@pytest.mark.parametrize("override", [True, False])
def test_step_model_and_effort(agent_factory, fake_writer, monkeypatch, override):
    agent = agent_factory(model="claude-opus-5-5", effort="high")
    req = request(agent, "draft")
    req.config.update(model="claude-sonnet-5-5" if override else "", effort="low" if override else "")
    run = fake_writer._run

    def without_model(*args, **kwargs):
        response = run(*args, **kwargs)
        response.model = None
        return response

    monkeypatch.setattr(fake_writer, "_run", without_model)
    result = AgnoStepRunner().run(req)
    brief = fake_writer.calls[0].brief
    assert result.model_used == brief.model == ("claude-sonnet-5-5" if override else agent.model)
    assert brief.effort == ("low" if override else agent.effort)
    assert (agent.model, agent.effort) == ("claude-opus-5-5", "high")


def test_source_policy_in_workflow_prompts(agent_factory, fake_writer):
    from apps.agents.models import SourceRule

    SourceRule.objects.all().delete()
    agent = agent_factory(provider="anthropic", use_web_search=True)
    runner = AgnoStepRunner()
    runner.run(request(agent, "research"))
    assert all("<concorrentes>" not in call.prompt for call in fake_writer.calls)
    assert all("Evite blogs de agências e consultorias de vendas" in call.prompt for call in fake_writer.calls)
    fake_writer.calls.clear()
    SourceRule.objects.create(name="Rival", domains=["rival.com"])
    article = {"title": "Guia", "content": "Texto"}
    for kind in ("research", "draft", "rewrite", "review"):
        runner.run(request(agent, kind, {"article": article}))
    assert "Aponte em issues cada menção" in fake_writer.calls[-1].prompt
    runner.run(request(agent, "draft", {"article": article, "refresh": {"reason": "manual"}}))
    assert fake_writer.calls[0].kwargs["tools"][0]["blocked_domains"] == ["rival.com"]
    assert all("<concorrentes>Rival (rival.com)</concorrentes>" in call.prompt for call in fake_writer.calls)
