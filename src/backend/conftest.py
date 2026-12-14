"""Fixtures compartilhadas por todos os testes (unitários e HTTP)."""

from collections.abc import Callable
from datetime import timedelta
from itertools import count

import pytest
from django.test import Client
from django.utils import timezone
from ninja_jwt.tokens import RefreshToken

from apps.articles.models import Article, Category, Tag
from apps.testimonials.models import Testimonial
from apps.users.models import User
from core.text import unique_slug

STRONG_PASSWORD = "S3nh@-Forte-123"
_seq = count(1)


@pytest.fixture(autouse=True)
def _fast_password_hasher(settings):
    settings.PASSWORD_HASHERS = ["django.contrib.auth.hashers.MD5PasswordHasher"]


@pytest.fixture(autouse=True)
def _plain_static_storage(settings):
    """Nos testes não há collectstatic, então o manifest do whitenoise não existe."""
    settings.STORAGES = {
        **settings.STORAGES,
        "staticfiles": {"BACKEND": "django.contrib.staticfiles.storage.StaticFilesStorage"},
    }


@pytest.fixture(autouse=True)
def _in_memory_media_storage(settings):
    """Uploads nunca tocam disco nem MinIO nos testes, mesmo com S3_BUCKET no .env."""
    settings.STORAGES = {
        **settings.STORAGES,
        "default": {"BACKEND": "django.core.files.storage.InMemoryStorage"},
    }


@pytest.fixture
def user_factory(db) -> Callable[..., User]:
    def make(email: str | None = None, password: str = STRONG_PASSWORD, **extra) -> User:
        return User.objects.create_user(email=email or f"user{next(_seq)}@blog.com", password=password, **extra)

    return make


@pytest.fixture
def staff(user_factory) -> User:
    return user_factory(email="staff@blog.com", is_staff=True, name="Staff")


@pytest.fixture
def reader(user_factory) -> User:
    return user_factory(email="reader@blog.com", name="Reader")


@pytest.fixture
def category_factory(db) -> Callable[..., Category]:
    def make(name: str | None = None, **extra) -> Category:
        name = name or f"Categoria {next(_seq)}"
        return Category.objects.create(name=name, slug=extra.pop("slug", name.lower().replace(" ", "-")), **extra)

    return make


@pytest.fixture
def tag_factory(db) -> Callable[..., Tag]:
    def make(name: str) -> Tag:
        return Tag.objects.create(name=name, slug=name.lower().replace(" ", "-"))

    return make


@pytest.fixture
def article_factory(db, staff) -> Callable[..., Article]:
    def make(title: str | None = None, *, published: bool = True, tags: list[Tag] = (), **extra) -> Article:
        title = title or f"Artigo {next(_seq)}"
        defaults = {
            "author": staff,
            "slug": title.lower().replace(" ", "-"),
            "content": "conteúdo",
            "status": Article.Status.PUBLISHED if published else Article.Status.DRAFT,
            "published_at": timezone.now() - timedelta(minutes=1) if published else None,
        }
        article = Article.objects.create(title=title, **{**defaults, **extra})
        article.tags.set(tags)
        return article

    return make


@pytest.fixture
def testimonial_factory(db) -> Callable[..., Testimonial]:
    def make(customer_name: str | None = None, *, published: bool = True, **extra) -> Testimonial:
        defaults = {
            "quote": "Excelente trabalho.",
            "status": Testimonial.Status.PUBLISHED if published else Testimonial.Status.DRAFT,
            "published_at": timezone.now() - timedelta(minutes=1) if published else None,
        }
        name = customer_name or f"Cliente {next(_seq)}"
        slug = extra.pop("slug", None) or unique_slug(name, Testimonial.objects.all())
        return Testimonial.objects.create(customer_name=name, slug=slug, **{**defaults, **extra})

    return make


def embedding(*values: float) -> list[float]:
    from django.conf import settings

    return list(values) + [0.0] * (settings.EMBEDDING_DIMENSIONS - len(values))


# ---------- HTTP ----------


class ApiClient(Client):
    """Client Django com JSON por padrão e prefixo /api."""

    def _call(self, method: str, path: str, data=None, **kwargs):
        fn = getattr(super(), method)
        if method in {"post", "put", "patch"}:
            kwargs.setdefault("content_type", "application/json")
            return fn(f"/api{path}", data or {}, **kwargs)
        return fn(f"/api{path}", data, **kwargs)

    def get(self, path, data=None, **kw):
        return self._call("get", path, data, **kw)

    def post(self, path, data=None, **kw):
        return self._call("post", path, data, **kw)

    def patch(self, path, data=None, **kw):
        return self._call("patch", path, data, **kw)

    def put(self, path, data=None, **kw):
        return self._call("put", path, data, **kw)

    def delete(self, path, data=None, **kw):
        return self._call("delete", path, data, **kw)


def token_for(user: User) -> str:
    return str(RefreshToken.for_user(user).access_token)


@pytest.fixture
def api(db) -> ApiClient:
    return ApiClient()


@pytest.fixture
def api_as() -> Callable[[User], ApiClient]:
    def make(user: User) -> ApiClient:
        return ApiClient(headers={"Authorization": f"Bearer {token_for(user)}"})

    return make


@pytest.fixture
def staff_api(api_as, staff) -> ApiClient:
    return api_as(staff)


@pytest.fixture
def reader_api(api_as, reader) -> ApiClient:
    return api_as(reader)


# ---------- Mídia ----------


def make_image(fmt: str = "PNG", size=(40, 30), mode: str = "RGB", color="red", name: str | None = None, **save_kw):
    """Gera um upload em memória (SimpleUploadedFile) com a imagem no formato pedido."""
    import io

    from django.core.files.uploadedfile import SimpleUploadedFile
    from PIL import Image

    buf = io.BytesIO()
    Image.new(mode, size, color).save(buf, format=fmt, **save_kw)
    return SimpleUploadedFile(name or f"foto.{fmt.lower()}", buf.getvalue(), content_type=f"image/{fmt.lower()}")


@pytest.fixture
def image_factory():
    return make_image


# ---------- Agentes ----------


FAKE_KEYS = {"anthropic": "sk-ant-api03-" + "a" * 40, "openai": "sk-proj-" + "b" * 40}


@pytest.fixture
def credential_factory(db):
    from apps.credentials.services import save_credential_service

    def make(user, provider: str = "anthropic", api_key: str | None = None):
        credential, _ = save_credential_service(user, provider, api_key or FAKE_KEYS[provider])
        return credential

    return make


@pytest.fixture
def agent_factory(db, staff, credential_factory):
    from apps.agents.models import WritingAgent

    def make(name: str | None = None, *, with_credential: bool = True, **extra) -> WritingAgent:
        defaults = {
            "created_by": staff,
            "instructions": "Escreva de forma didática para desenvolvedores Python.",
            "topics": ["Django", "Python"],
            "use_web_search": False,
        }
        agent = WritingAgent.objects.create(name=name or f"Agente {next(_seq)}", **{**defaults, **extra})
        if with_credential:
            credential_factory(staff, agent.provider)
        return agent

    return make


@pytest.fixture
def job_factory(db, agent_factory):
    from apps.agents.models import GenerationJob

    def make(agent=None, **extra) -> GenerationJob:
        defaults = {"scheduled_for": timezone.now() - timedelta(seconds=1)}
        return GenerationJob.objects.create(agent=agent or agent_factory(), **{**defaults, **extra})

    return make


class FakeEmbedder:
    def __init__(self):
        self.calls = []
        self.vector_for = lambda text: embedding(1, 0)
        self.input_tokens = 12

    def embed(self, texts):
        from apps.articles.embeddings import EmbeddingResult

        self.calls.append(list(texts))
        return EmbeddingResult([self.vector_for(text) for text in texts], input_tokens=self.input_tokens)


@pytest.fixture
def fake_embedder(monkeypatch, staff, credential_factory):
    from apps.articles.embeddings import embed_query

    credential_factory(staff, "openai")
    embedder = FakeEmbedder()
    monkeypatch.setattr("apps.articles.embeddings.get_embedder", lambda: embedder)
    embed_query.cache_clear()
    yield embedder
    embed_query.cache_clear()


class FakeWriter:
    """Writer determinístico para testes: registra os briefs e devolve um artigo fixo ou um erro."""

    def __init__(self, error: Exception | None = None, **article):
        from apps.agents.writer import GeneratedArticle

        self.error = error
        self.briefs = []
        self.article = GeneratedArticle(
            **{
                "title": "Artigo gerado",
                "excerpt": "Resumo gerado.",
                "meta_description": "Descrição SEO.",
                "content": "## Introdução\n\n" + "texto " * 300,
                "tags": ["IA", "Django"],
                **article,
            }
        )

    def write(self, brief):
        from apps.agents.writer import WriterResult

        self.briefs.append(brief)
        if self.error:
            raise self.error
        return WriterResult(
            article=self.article,
            sources=["https://docs.djangoproject.com/"],
            model="claude-opus-5-5",
            input_tokens=1000,
            output_tokens=2000,
        )


@pytest.fixture(autouse=True)
def _never_call_real_claude(monkeypatch):
    """Proteção: se algum teste esquecer o fake, falha em vez de chamar a API (e gastar tokens)."""

    def forbidden():
        raise RuntimeError("tests must not use the real Claude writer; use the fake_writer fixture")

    monkeypatch.setattr("apps.agents.services.get_writer", forbidden)


@pytest.fixture
def fake_writer(monkeypatch) -> FakeWriter:
    """Substitui o writer configurado (Claude) pelo FakeWriter."""
    writer = FakeWriter()
    monkeypatch.setattr("apps.agents.services.get_writer", lambda: writer)
    return writer

class FakeStepRunner:
    def __init__(self):
        self.requests = []
        self.scores = [90]
        self.issues = []
        self.errors = {}

    def run(self, request):
        from apps.workflows.runner import StepResult

        self.requests.append(request)
        if request.kind in self.errors:
            raise self.errors[request.kind]
        metrics = {"input_tokens": 10, "output_tokens": 20, "model_used": "fake-model"}
        match request.kind:
            case "research":
                return StepResult({"notes": "Notas de pesquisa."}, "Pesquisa concluída", **metrics)
            case "draft" | "rewrite":
                return StepResult({"article": FakeWriter().article.model_dump()}, "Artigo escrito", **metrics)
            case "review":
                score = self.scores.pop(0) if len(self.scores) > 1 else self.scores[0]
                return StepResult(
                    {"score": score, "feedback": "Acrescente exemplos.", "issues": self.issues}, "Artigo revisado", **metrics,
                )
            case "image":
                return StepResult({"prompt": "Capa editorial"}, "Capa gerada", image_bytes=make_image().read())
            case _:
                raise AssertionError(f"unexpected external step: {request.kind}")


@pytest.fixture(autouse=True)
def _never_call_real_openai_embeddings(monkeypatch):
    def forbidden(*args, **kwargs):
        raise AssertionError("tests must not call the real OpenAI embedder")

    monkeypatch.setattr("apps.articles.embeddings.OpenAI", forbidden)


@pytest.fixture(autouse=True)
def fake_step_runner(monkeypatch):
    def forbidden(*args, **kwargs):
        raise AssertionError("tests must not call real workflow providers")

    runner = FakeStepRunner()
    monkeypatch.setattr("apps.workflows.worker.get_runner", lambda: runner)
    monkeypatch.setattr("apps.workflows.runner.OpenAI", forbidden)
    monkeypatch.setattr("apps.workflows.runner.AgnoArticleWriter", forbidden)
    return runner


@pytest.fixture
def workflow_factory(staff, agent_factory):
    from apps.workflows.services import create_workflow_service

    def make(kinds=("research", "draft", "review"), **extra):
        needs_agent = {"research", "draft", "rewrite", "review"}
        agent = agent_factory() if needs_agent.intersection(kinds) else None
        steps = [
            {
                "key": kind, "name": kind.capitalize(), "kind": kind,
                "agent_id": agent.pk if kind in needs_agent else None,
                "instructions": "", "config": {}, "transitions": [],
            }
            for kind in kinds
        ]
        return create_workflow_service(staff, **{"name": "Fluxo", "steps": steps, **extra})

    return make
