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
        if kwargs["output_schema"] is ReviewOutput:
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
