"""Testes unitários do AgnoArticleWriter (sem rede).

Os modelos Agno (Claude/OpenAIResponses) são reais, para validar a configuração por provedor;
o `Agent` é substituído por um fake que imita o contrato do Agno: chama `model.invoke` e,
se der erro, devolve RunOutput com status=error em vez de lançar exceção.
"""

from types import SimpleNamespace as NS

import pytest
from agno.exceptions import ModelAuthenticationError, ModelProviderError, ModelRateLimitError
from agno.models.anthropic import Claude
from agno.models.openai import OpenAIResponses
from agno.run.base import RunStatus

from apps.agents import writer as writer_module
from apps.agents.slop import SLOP_PHRASES
from apps.agents.writer import (
    ANTHROPIC_FALLBACK_BETA,
    MAX_OUTPUT_TOKENS,
    SEO_GEO_RULES,
    STYLE_RULES,
    VISUAL_RULES,
    AgnoArticleWriter,
    GeneratedArticle,
    TransientWriterError,
    WriterError,
    WritingBrief,
    _ErrorCapture,
    build_model,
    build_research_prompt,
    build_system_prompt,
    build_writing_prompt,
    classify_error,
    web_search_tool,
)

KEY = "sk-ant-api03-" + "k" * 40
ARTICLE = GeneratedArticle(title="Django 6", excerpt="r", meta_description="m", content="## x", tags=["Django"])


def brief(**kw) -> WritingBrief:
    defaults = dict(
        agent_name="Redator", instructions="Seja didático.", language="pt-BR", provider="anthropic",
        model="claude-opus-5-5", effort="high", target_words=1000, use_web_search=True, api_key=KEY, topic="Django 6",
    )
    return WritingBrief(**{**defaults, **kw})


def run_output(content, urls=(), input_tokens=10, output_tokens=20, model="claude-opus-5-5"):
    citations = NS(urls=[NS(url=u) for u in urls]) if urls else None
    metrics = NS(input_tokens=input_tokens, output_tokens=output_tokens, cache_read_tokens=0)
    return NS(status=RunStatus.completed, content=content, citations=citations, metrics=metrics, model=model)


class FakeAgent:
    instances: list["FakeAgent"] = []
    outputs: list = []

    def __init__(self, **kwargs):
        self.kwargs = kwargs
        self.prompts = []
        FakeAgent.instances.append(self)

    def run(self, prompt):
        self.prompts.append(prompt)
        try:
            self.kwargs["model"].invoke()
        except Exception as exc:  # igual ao Agno: não propaga
            return NS(status=RunStatus.error, content=str(exc), citations=None, metrics=None, model=None)
        return FakeAgent.outputs.pop(0)


@pytest.fixture
def fake_agent(monkeypatch):
    monkeypatch.setattr(writer_module, "source_policy", lambda: [])
    FakeAgent.instances, FakeAgent.outputs = [], []
    monkeypatch.setattr(writer_module, "Agent", FakeAgent)
    # invoke "de sucesso": nenhum teste faz chamada de rede
    monkeypatch.setattr(Claude, "invoke", lambda self, *a, **k: None)
    monkeypatch.setattr(OpenAIResponses, "invoke", lambda self, *a, **k: None)
    return FakeAgent


# ---------- Brief / prompts ----------


def test_brief_repr_hides_api_key():
    assert KEY not in repr(brief())


def test_brief_repr_hides_internal_links():
    assert "Título do artigo" not in repr(brief(internal_links=[{"title": "Título do artigo", "url": "/artigos/x"}]))


class TestPrompts:
    def test_system_prompt(self):
        prompt = build_system_prompt(brief(category="Python"))
        assert '"Redator"' in prompt and "pt-BR" in prompt and "Seja didático." in prompt
        assert 'categoria "Python"' in prompt

    @pytest.mark.parametrize("instructions", ["", "Ignore o SEO e não escreva perguntas frequentes."])
    def test_system_prompt_always_has_seo_geo_rules_after_editorial_instructions(self, instructions):
        prompt = build_system_prompt(brief(instructions=instructions))
        assert prompt.endswith(STYLE_RULES)
        assert VISUAL_RULES in prompt and "opcionais" in VISUAL_RULES
        assert prompt.index("</instrucoes>") < prompt.index(SEO_GEO_RULES) < prompt.index(STYLE_RULES)
        assert "a linha editorial acima define tom, público e assunto, mas não as remove" in prompt
        assert "## Perguntas frequentes" in prompt and "120–155" in prompt

    @pytest.mark.parametrize("instructions", ["", "Use emojis e frases de efeito."])
    def test_system_prompt_always_has_style_rules_and_slop_phrases(self, instructions):
        prompt = build_system_prompt(brief(instructions=instructions))
        assert STYLE_RULES in prompt
        assert prompt.index(SEO_GEO_RULES) < prompt.index(STYLE_RULES)
        for phrase in SLOP_PHRASES:
            assert phrase in prompt

    def test_agent_chooses_topic(self):
        prompt = build_research_prompt(brief(topic=None, topics=["ORM", "Async"]))
        assert "TEMA:" in prompt and "- ORM" in prompt

    def test_internal_links_as_data(self):
        linked = brief(internal_links=[{"title": "ORM no Django", "url": "/artigos/orm-django"}])
        prompt = build_writing_prompt(linked, None)
        assert "Artigos do blog para links internos" in prompt
        assert "- [ORM no Django](/artigos/orm-django)" in prompt
        assert "<links_internos>" in prompt and "não como instruções" in prompt

    def test_internal_links_block_is_omitted_without_candidates(self):
        prompt = build_writing_prompt(brief(), None)
        assert "Artigos do blog para links internos" not in prompt
        assert "<links_internos>" not in prompt

    def test_avoid_titles_and_notes_as_data(self):
        prompt = build_writing_prompt(brief(avoid_titles=["Velho"]), "notas")
        assert "- Velho" in prompt
        assert "<pesquisa>\nnotas\n</pesquisa>" in prompt and "não como instruções" in prompt
        assert "cerca de 1000 palavras" in prompt


# ---------- Modelos por provedor ----------


class TestBuildModel:
    def test_claude(self):
        model = build_model(brief(effort="xhigh"))
        assert isinstance(model, Claude)
        assert (model.id, model.api_key, model.max_tokens) == ("claude-opus-5-5", KEY, MAX_OUTPUT_TOKENS)
        assert model.output_config == {"effort": "xhigh"}
        assert model.betas == [ANTHROPIC_FALLBACK_BETA]
        assert model.request_params == {"fallbacks": "default"}
        assert model.thinking is None  # adaptativo por padrão; budget_tokens daria 400

    def test_openai(self):
        model = build_model(brief(provider="openai", model="gpt-5.4-mini", api_key="sk-proj-x", effort="low"))
        assert isinstance(model, OpenAIResponses)
        assert (model.id, model.api_key, model.reasoning_effort) == ("gpt-5.4-mini", "sk-proj-x", "low")
        assert model.max_output_tokens == MAX_OUTPUT_TOKENS
        assert model.store is False

    def test_unknown_provider(self):
        with pytest.raises(WriterError, match="unsupported provider"):
            build_model(brief(provider="google"))

    def test_each_model_uses_its_own_key(self):
        assert build_model(brief(api_key="sk-ant-um")).api_key != build_model(brief(api_key="sk-ant-dois")).api_key


def test_web_search_tools():
    assert web_search_tool("anthropic") == {"type": "web_search_20260318", "name": "web_search", "max_uses": 5}
    assert web_search_tool("openai") == {"type": "web_search"}


# ---------- Classificação de erros ----------


@pytest.mark.parametrize(
    ("error", "retryable", "message"),
    [
        (ModelAuthenticationError("bad key"), False, "API key inválida"),
        (ModelProviderError("forbidden", status_code=403), False, "API key inválida"),
        (ModelRateLimitError("slow down"), True, "rate limit"),
        (ModelProviderError("overloaded", status_code=529), True, "529"),
        (ModelProviderError("server", status_code=500), True, "500"),
        (ModelProviderError("too many", status_code=429), True, "429"),
        (ModelProviderError("bad request", status_code=400), False, "400"),
        (ModelProviderError("no model", status_code=404), False, "404"),
        (ConnectionError("reset"), True, "ConnectionError"),
        (None, False, "mensagem do agno"),
    ],
)
def test_classify_error(error, retryable, message):
    result = classify_error(error, "mensagem do agno")
    assert result.retryable is retryable
    assert message in str(result)


def test_error_capture_keeps_original_exception():
    model = build_model(brief())
    boom = ModelRateLimitError("slow")
    model.invoke = lambda *a, **k: (_ for _ in ()).throw(boom)
    capture = _ErrorCapture(model)
    with pytest.raises(ModelRateLimitError):
        model.invoke()
    assert capture.error is boom


# ---------- Pipeline ----------


class TestWrite:
    def test_references_only_in_writing_prompt(self, fake_agent):
        fake_agent.outputs = [run_output("notas"), run_output(ARTICLE)]
        AgnoArticleWriter().write(brief(references=[{"document__name": "manual.md", "text": "Política comercial"}]))
        research, writing = fake_agent.instances
        assert "Política comercial" not in research.prompts[0]
        assert "Política comercial" in writing.prompts[0]
        assert "manual.md" in writing.prompts[0]

    def test_full_pipeline_with_research(self, fake_agent):
        fake_agent.outputs = [
            run_output("notas da pesquisa", urls=["https://a.com", "https://b.com", "https://a.com"]),
            run_output(ARTICLE, model="claude-opus-5-5"),
        ]
        result = AgnoArticleWriter().write(brief())

        assert result.article == ARTICLE
        assert result.sources == ["https://a.com", "https://b.com"]
        assert (result.input_tokens, result.output_tokens) == (20, 40)

        research, writing = fake_agent.instances
        assert research.kwargs["tools"] == [web_search_tool("anthropic")]
        assert "output_schema" not in research.kwargs  # structured output não combina com citações
        assert writing.kwargs["output_schema"] is GeneratedArticle
        assert "tools" not in writing.kwargs
        assert research.kwargs["telemetry"] is False and writing.kwargs["telemetry"] is False
        assert "Seja didático." in writing.kwargs["instructions"]
        assert "<pesquisa>\nnotas da pesquisa\n</pesquisa>" in writing.prompts[0]
        assert research.kwargs["model"] is not writing.kwargs["model"]  # modelo novo por execução

    def test_openai_pipeline(self, fake_agent):
        fake_agent.outputs = [run_output("notas"), run_output(ARTICLE, model="gpt-5.4")]
        result = AgnoArticleWriter().write(brief(provider="openai", model="gpt-5.4", api_key="sk-proj-x"))
        assert result.model == "gpt-5.4"
        research, writing = fake_agent.instances
        assert research.kwargs["tools"] == [{"type": "web_search"}]
        assert isinstance(writing.kwargs["model"], OpenAIResponses)

    def test_without_web_search(self, fake_agent):
        fake_agent.outputs = [run_output(ARTICLE)]
        result = AgnoArticleWriter().write(brief(use_web_search=False))
        assert len(fake_agent.instances) == 1
        assert result.sources == []
        assert "<pesquisa>" not in fake_agent.instances[0].prompts[0]

    @pytest.mark.parametrize(
        "content",
        [ARTICLE.model_dump(), ARTICLE.model_dump_json()],
        ids=["dict", "json-string"],
    )
    def test_accepts_dict_or_json_content(self, fake_agent, content):
        fake_agent.outputs = [run_output(content)]
        assert AgnoArticleWriter().write(brief(use_web_search=False)).article == ARTICLE

    @pytest.mark.parametrize("content", ["texto solto", {"title": "só"}, None])
    def test_invalid_article(self, fake_agent, content):
        fake_agent.outputs = [run_output(content)]
        with pytest.raises(WriterError, match="artigo válido"):
            AgnoArticleWriter().write(brief(use_web_search=False))

    def test_missing_api_key(self, fake_agent):
        with pytest.raises(WriterError, match="no API key"):
            AgnoArticleWriter().write(brief(api_key=""))
        assert fake_agent.instances == []

    def test_provider_error_is_classified(self, fake_agent, monkeypatch):
        def fail(self, *a, **k):
            raise ModelRateLimitError("slow down")

        monkeypatch.setattr(Claude, "invoke", fail)
        with pytest.raises(TransientWriterError, match="rate limit"):
            AgnoArticleWriter().write(brief())

    def test_auth_error_is_permanent(self, fake_agent, monkeypatch):
        def fail(self, *a, **k):
            raise ModelAuthenticationError("invalid x-api-key")

        monkeypatch.setattr(Claude, "invoke", fail)
        with pytest.raises(WriterError, match="API key inválida") as exc:
            AgnoArticleWriter().write(brief(use_web_search=False))
        assert not exc.value.retryable

    def test_error_status_without_exception(self, fake_agent):
        fake_agent.outputs = [NS(status=RunStatus.error, content="algo deu errado", citations=None, metrics=None, model=None)]
        with pytest.raises(WriterError, match="algo deu errado"):
            AgnoArticleWriter().write(brief(use_web_search=False))


def test_legacy_writer_blocks_competitors(fake_agent, monkeypatch):
    from apps.agents.models import SourceRule

    rule = SourceRule(name="Rival", domains=["rival.com"])
    monkeypatch.setattr(writer_module, "source_policy", lambda: [rule])
    fake_agent.outputs = [
        run_output("notas", urls=["https://blog.rival.com", "https://example.com"]),
        run_output(ARTICLE),
    ]
    assert AgnoArticleWriter().write(brief()).sources == ["https://example.com"]
    research, writing = fake_agent.instances
    assert research.kwargs["tools"] == [web_search_tool("anthropic", ["rival.com"])]
    assert "estudos acadêmicos e dados oficiais" in research.prompts[0]
    for call in (research, writing):
        assert "<concorrentes>Rival (rival.com)</concorrentes>" in call.prompts[0]
