from django.db import transaction
from django.db.models import QuerySet
from django.utils import timezone

from apps.testimonials.models import Testimonial
from core.exceptions import Conflict, InvalidData, NotFound
from core.permissions import ensure_staff
from core.text import reading_time, unique_slug


def list_testimonials_service(user) -> QuerySet[Testimonial]:
    qs = Testimonial.objects.all()
    if user.is_authenticated and user.is_staff:
        return qs
    return qs.filter(status=Testimonial.Status.PUBLISHED, published_at__lte=timezone.now())


def get_testimonial_service(user, slug: str) -> Testimonial:
    testimonial = list_testimonials_service(user).filter(slug=slug).first()
    if testimonial is None:
        raise NotFound("testimonial not found", code="testimonial_not_found")
    return testimonial


def _apply(testimonial: Testimonial, data: dict) -> None:
    for field in ("photo_url", "cover_image_url"):
        if field in data:
            url = data.pop(field)
            setattr(testimonial, field, str(url) if url else "")
    if data.get("slug"):
        # slug explícito nunca é alterado em silêncio: colisão vira 409
        new_slug = data["slug"]
        if Testimonial.objects.filter(slug=new_slug).exclude(pk=testimonial.pk).exists():
            raise Conflict("slug already in use", code="slug_conflict", field="slug")
    elif "slug" in data or not testimonial.slug:
        data.pop("slug", None)
        base = f"{data.get('customer_name', testimonial.customer_name)} {data.get('company', testimonial.company)}"
        testimonial.slug = unique_slug(base, Testimonial.objects.all(), exclude=testimonial if testimonial.pk else None)
    for field, value in data.items():
        setattr(testimonial, field, value)
    # regra conferida no estado final (o PATCH pode enviar só um dos dois campos)
    if testimonial.highlight_label and not testimonial.highlight:
        raise InvalidData(
            "highlight_label requires highlight", code="highlight_label_requires_highlight", field="highlight_label"
        )
    # calculado do conteúdo final; 0 quando não há história
    testimonial.reading_time = reading_time(testimonial.content) if testimonial.content else 0
    if testimonial.status == Testimonial.Status.PUBLISHED and testimonial.published_at is None:
        testimonial.published_at = timezone.now()


def create_testimonial_service(user, **data) -> Testimonial:
    ensure_staff(user)
    testimonial = Testimonial()
    _apply(testimonial, data)
    testimonial.save()
    return testimonial


@transaction.atomic
def update_testimonial_service(user, testimonial_slug: str, /, **data) -> Testimonial:
    ensure_staff(user)
    testimonial = Testimonial.objects.select_for_update().filter(slug=testimonial_slug).first()
    if testimonial is None:
        raise NotFound("testimonial not found", code="testimonial_not_found")
    _apply(testimonial, data)
    testimonial.save()
    return testimonial


def delete_testimonial_service(user, testimonial_slug: str) -> None:
    ensure_staff(user)
    deleted, _ = Testimonial.objects.filter(slug=testimonial_slug).delete()
    if not deleted:
        raise NotFound("testimonial not found", code="testimonial_not_found")
