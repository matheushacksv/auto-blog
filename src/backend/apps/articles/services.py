from django.db import transaction
from django.db.models import Count, F, Q, QuerySet
from django.utils import timezone
from pgvector.django import CosineDistance

from apps.articles.embeddings import embed_query
from apps.articles.models import Article, Category, Tag
from apps.articles.versions import record_version
from apps.personas.services import validate_persona
from core.exceptions import Conflict, InvalidData, NotFound
from core.permissions import ensure_staff
from core.text import reading_time, unique_slug


# ---------- Taxonomia ----------


def list_categories_service(user=None) -> QuerySet[Category]:
    """Categorias com `article_count`: staff vê todos os artigos; os demais, só os publicados e já no ar."""
    if user is not None and user.is_authenticated and user.is_staff:
        counted = Q()
    else:
        counted = Q(articles__status=Article.Status.PUBLISHED, articles__published_at__lte=timezone.now())
    return Category.objects.annotate(article_count=Count("articles", filter=counted)).order_by("name")


def create_category_service(user, name: str, description: str = "") -> Category:
    ensure_staff(user)
    if Category.objects.filter(name__iexact=name).exists():
        raise Conflict("category already exists", code="name_conflict", field="name")
    slug = unique_slug(name, Category.objects.all(), max_length=100)
    return Category.objects.create(name=name, slug=slug, description=description)


@transaction.atomic
def update_category_service(user, category_slug: str, /, **data) -> Category:
    ensure_staff(user)
    category = Category.objects.select_for_update().filter(slug=category_slug).first()
    if category is None:
        raise NotFound("category not found", code="category_not_found")
    # o slug é estável (já está em URLs e links): só muda se for enviado explicitamente
    if "name" in data and data["name"].lower() != category.name.lower():
        if Category.objects.filter(name__iexact=data["name"]).exclude(pk=category.pk).exists():
            raise Conflict("category already exists", code="name_conflict", field="name")
    if "slug" in data and data["slug"] != category.slug:
        if Category.objects.filter(slug=data["slug"]).exclude(pk=category.pk).exists():
            raise Conflict("slug already in use", code="slug_conflict", field="slug")
    for field, value in data.items():
        setattr(category, field, value)
    category.save()
    return category


def delete_category_service(user, category_slug: str) -> None:
    """Artigos e agentes usam on_delete=SET_NULL: ficam sem categoria, nada é apagado em cascata."""
    ensure_staff(user)
    deleted, _ = Category.objects.filter(slug=category_slug).delete()
    if not deleted:
        raise NotFound("category not found", code="category_not_found")


def list_tags_service() -> QuerySet[Tag]:
    return Tag.objects.all()


def _get_or_create_tags(names: list[str]) -> list[Tag]:
    tags = []
    for name in names:
        tag = Tag.objects.filter(name__iexact=name).first()
        if tag is None:
            tag = Tag.objects.create(name=name, slug=unique_slug(name, Tag.objects.all(), max_length=60))
        tags.append(tag)
    return tags


# ---------- Artigos ----------


def _base_queryset() -> QuerySet[Article]:
    return Article.objects.select_related("author", "category", "persona").prefetch_related("tags")


def scheduled_filter(now=None) -> Q:
    """Publicado com data futura (agendado). Usado na listagem staff e no resumo do painel."""
    return Q(status=Article.Status.PUBLISHED, published_at__gt=now or timezone.now())


def _visible_queryset(user) -> QuerySet[Article]:
    qs = _base_queryset()
    if user.is_authenticated and user.is_staff:
        return qs
    return qs.filter(status=Article.Status.PUBLISHED, published_at__lte=timezone.now())


# Rascunhos não têm published_at: nulls_last evita que fiquem acima dos publicados no admin.
_ORDERINGS = {
    "-published_at": (F("published_at").desc(nulls_last=True), "-created_at", "-id"),
    "-updated_at": ("-updated_at", "-id"),
    "-created_at": ("-created_at", "-id"),
    "title": ("title", "id"),
}


def internal_link_candidates(limit: int = 20, topic: str | None = None) -> list[dict[str, str]]:
    """Candidatos públicos por similaridade quando possível; caso contrário, os mais recentes."""
    articles = Article.objects.filter(status=Article.Status.PUBLISHED, published_at__lte=timezone.now())
    if topic:
        indexed = articles.filter(embedding__isnull=False)
        if indexed.exists():
            vector = embed_query(topic)
            if vector is not None:
                articles = indexed.order_by(CosineDistance("embedding", vector))[:limit]
                return [
                    {"title": article.title, "url": f"/artigos/{article.slug}"}
                    for article in articles
                ]
    recent = articles.order_by("-published_at", "-created_at", "-pk").values("title", "slug")[:limit]
    return [{"title": article["title"], "url": f"/artigos/{article['slug']}"} for article in recent]


def list_articles_service(
    user,
    search: str | None = None,
    category: str | None = None,
    tag: str | None = None,
    status: str | None = None,
    origin: str | None = None,
    ordering: str = "-published_at",
    author: str | None = None,
) -> QuerySet[Article]:
    qs = _visible_queryset(user)
    if status:
        ensure_staff(user)
        # "scheduled" não é um status gravado: é publicado com published_at no futuro
        qs = qs.filter(scheduled_filter()) if status == "scheduled" else qs.filter(status=status)
    if author:
        qs = qs.filter(persona__slug=author, status=Article.Status.PUBLISHED, published_at__lte=timezone.now())
    if category:
        qs = qs.filter(category__slug=category)
    if tag:
        qs = qs.filter(tags__slug=tag)
    if origin:
        qs = qs.filter(origin=origin)
    if search:
        qs = qs.filter(Q(title__icontains=search) | Q(excerpt__icontains=search))
    return qs.distinct().order_by(*_ORDERINGS[ordering])


def get_article_service(user, slug: str) -> Article:
    article = _visible_queryset(user).filter(slug=slug).first()
    if article is None:
        raise NotFound("article not found", code="article_not_found")
    return article


def related_articles_service(user, slug: str, limit: int = 4) -> list[Article]:
    article = get_article_service(user, slug)
    if article.embedding is None:
        return []
    return list(
        _visible_queryset(user)
        .filter(status=Article.Status.PUBLISHED, embedding__isnull=False)
        .exclude(pk=article.pk)
        .order_by(CosineDistance("embedding", article.embedding))[:limit]
    )


def _resolve_category(category_id: int | None) -> Category | None:
    if category_id is None:
        return None
    category = Category.objects.filter(pk=category_id).first()
    if category is None:
        raise InvalidData("category does not exist", code="category_not_found", field="category_id")
    return category


_UNSET = object()


def _apply_status(article: Article, status: str, published_at=_UNSET) -> None:
    """published_at explícito: valor = agenda/define a data; None = limpa (publicado volta a "agora").

    Sem published_at, mantém o atual (despublicar não apaga a data). Data só vale com status published.
    """
    article.status = status
    if published_at not in (_UNSET, None) and status != Article.Status.PUBLISHED:
        raise InvalidData(
            "published_at is only allowed when status is 'published'",
            code="published_at_requires_published",
            field="published_at",
        )
    if published_at is not _UNSET:
        article.published_at = published_at
    if status == Article.Status.PUBLISHED and article.published_at is None:
        article.published_at = timezone.now()


def _delete_orphan_tags(tag_ids) -> None:
    """Remove, entre as tags informadas, as que ficaram sem nenhum artigo."""
    if tag_ids:
        Tag.objects.filter(pk__in=tag_ids, articles__isnull=True).delete()


@transaction.atomic
def create_article_service(user, *, version_source="human", editor=None, run_persona=None, **data) -> Article:
    ensure_staff(user)
    tags = data.pop("tags", [])
    article = Article(
        author=user,
        persona=run_persona,
        category=_resolve_category(data.pop("category_id", None)),
        title=data["title"],
        content=data["content"],
        excerpt=data.get("excerpt") or "",
        meta_description=data.get("meta_description") or "",
        cover_image_url=str(data["cover_image_url"]) if data.get("cover_image_url") else "",
        origin=data.get("origin", Article.Origin.HUMAN),
        reading_time=reading_time(data["content"]),
    )
    if data.get("persona_id") is not None:
        validate_persona(data["persona_id"], article.category_id)
        article.persona_id = data["persona_id"]
    article.slug = unique_slug(data.get("slug") or data["title"], Article.objects.all())
    _apply_status(article, data.get("status", Article.Status.DRAFT), data.get("published_at") or _UNSET)
    article.save()
    article.tags.set(_get_or_create_tags(tags))
    record_version(article, version_source, user if version_source == "human" else editor)
    return _base_queryset().get(pk=article.pk)


@transaction.atomic
def update_article_service(user, article_slug: str, /, *, version_source="human", version_note="", **data) -> Article:
    ensure_staff(user)
    article = Article.objects.select_for_update().filter(slug=article_slug).first()
    if article is None:
        raise NotFound("article not found", code="article_not_found")

    tags = data.pop("tags", None)
    check_persona = "category_id" in data or "persona_id" in data
    if "category_id" in data:
        article.category = _resolve_category(data.pop("category_id"))
    article.persona_id = data.pop("persona_id", article.persona_id)
    if check_persona and article.persona_id is not None:
        validate_persona(article.persona_id, article.category_id)
    if "cover_image_url" in data:
        url = data.pop("cover_image_url")
        article.cover_image_url = str(url) if url else ""
    if "slug" in data:
        new_slug = data.pop("slug")
        if new_slug != article.slug:
            if Article.objects.filter(slug=new_slug).exclude(pk=article.pk).exists():
                raise InvalidData("slug already in use", code="slug_conflict", field="slug")
            article.slug = new_slug
    if "status" in data or "published_at" in data:
        _apply_status(article, data.pop("status", article.status), data.pop("published_at", _UNSET))
    for field in ("excerpt", "meta_description"):
        if field in data:
            setattr(article, field, data.pop(field) or "")
    for field, value in data.items():  # title, content
        setattr(article, field, value)
    if "content" in data:
        article.reading_time = reading_time(article.content)

    article.save()
    if tags is not None:
        old_tag_ids = list(article.tags.values_list("pk", flat=True))
        article.tags.set(_get_or_create_tags(tags))
        _delete_orphan_tags(old_tag_ids)
    record_version(article, version_source, user, version_note)
    return _base_queryset().get(pk=article.pk)


@transaction.atomic
def delete_article_service(user, slug: str) -> None:
    ensure_staff(user)
    article = Article.objects.filter(slug=slug).first()
    if article is None:
        raise NotFound("article not found", code="article_not_found")
    tag_ids = list(article.tags.values_list("pk", flat=True))
    article.delete()
    _delete_orphan_tags(tag_ids)


def analyze_article_service(user, **data) -> dict:
    """Análise ao vivo do editor: determinística, sem LLM e sem gravar nada."""
    from apps.articles.analysis import analyze_article

    ensure_staff(user)

    def published_slugs(slugs):
        return set(
            Article.objects.filter(slug__in=slugs, status=Article.Status.PUBLISHED, published_at__lte=timezone.now())
            .values_list("slug", flat=True)
        )

    return analyze_article(**data, published_slugs=published_slugs)
