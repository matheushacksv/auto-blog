from django.db import IntegrityError, transaction
from django.db.models import Count, Q
from django.utils import timezone

from apps.articles.models import Article, Category
from apps.personas.models import Persona
from core.exceptions import Conflict, InvalidData, NotFound, ServiceError
from core.permissions import ensure_staff


def compatible_personas(category_id):
    allowed = Q(categories__isnull=True)
    if category_id is not None:
        allowed |= Q(categories=category_id)
    return Persona.objects.filter(allowed, is_active=True)


def validate_persona(persona_id, category_id):
    if persona_id is None or not compatible_personas(category_id).filter(pk=persona_id).exists():
        raise ServiceError("invalid persona for category", code="invalid_persona", field="persona_id")


def list_personas_service(user):
    ensure_staff(user)
    return Persona.objects.prefetch_related("categories").annotate(article_count=Count("articles"))


def get_persona_service(user, persona_id):
    persona = list_personas_service(user).filter(pk=persona_id).first()
    if persona is None:
        raise NotFound("persona not found", code="persona_not_found")
    return persona


@transaction.atomic
def save_persona_service(user, persona_id=None, **data):
    ensure_staff(user)
    persona = Persona()
    if persona_id is not None:
        persona = Persona.objects.select_for_update().filter(pk=persona_id).first()
        if persona is None:
            raise NotFound("persona not found", code="persona_not_found")
    category_ids = data.pop("category_ids", None)
    if category_ids is not None:
        categories = Category.objects.in_bulk(category_ids)
        if len(categories) != len(set(category_ids)):
            raise InvalidData("category does not exist", code="category_not_found", field="category_ids")
    focus = data.pop("avatar_focus", None)
    if focus is not None:
        persona.avatar_x, persona.avatar_y, persona.avatar_zoom = focus["x"], focus["y"], focus["zoom"]
    for field, value in data.items():
        if field in {"avatar_url", "linkedin_url"}:
            value = str(value) if value else ""
        setattr(persona, field, value)
    try:
        persona.save()
    except IntegrityError as exc:
        if getattr(exc.__cause__, "sqlstate", None) == "23505":
            raise Conflict("slug already in use", code="slug_conflict", field="slug") from exc
        raise
    if category_ids is not None:
        persona.categories.set(categories.values())
    return get_persona_service(user, persona.pk)


def delete_persona_service(user, persona_id):
    ensure_staff(user)
    deleted, _ = Persona.objects.filter(pk=persona_id).delete()
    if not deleted:
        raise NotFound("persona not found", code="persona_not_found")


def list_authors_service():
    return Persona.objects.filter(
        is_active=True, articles__status=Article.Status.PUBLISHED, articles__published_at__lte=timezone.now(),
    ).distinct()


def get_author_service(slug):
    author = Persona.objects.filter(slug=slug, is_active=True).first()
    if author is None:
        raise NotFound("author not found", code="author_not_found")
    return author
