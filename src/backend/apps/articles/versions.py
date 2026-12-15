import hashlib
import json
from difflib import SequenceMatcher

from django.db import transaction

from apps.articles.models import Article, ArticleVersion
from apps.personas.models import Persona
from core.exceptions import Conflict, NotFound
from core.permissions import ensure_staff

RETENTION = 50
FIELDS = ("title", "excerpt", "meta_description", "tags", "cover_url", "persona_id")


def snapshot(article):
    return {
        "persona_id": article.persona_id,
        "title": article.title, "excerpt": article.excerpt, "meta_description": article.meta_description,
        "content": article.content, "tags": sorted(tag.name for tag in article.tags.all()),
        "cover_url": article.cover_image_url, "status": article.status,
    }


@transaction.atomic
def record_version(article, source, user=None, note=""):
    article = Article.objects.select_for_update().get(pk=article.pk)
    data = snapshot(article)
    # Preserva os hashes das versões anteriores à criação das personas.
    if data["persona_id"] is None:
        del data["persona_id"]
    digest = hashlib.sha256(json.dumps(data, sort_keys=True).encode()).hexdigest()
    latest = article.versions.only("number", "content_hash").first()
    if latest and latest.content_hash == digest:
        return None
    number = latest.number + 1 if latest else 1
    version = article.versions.create(
        number=number, content_hash=digest, source=source, created_by=user, note=note, **data,
    )
    if number > RETENTION:
        article.versions.filter(number__lte=number - RETENTION).delete()
    return version


def _article(user, slug, *, lock=False):
    ensure_staff(user)
    articles = Article.objects.select_for_update() if lock else Article.objects.all()
    try:
        return articles.get(slug=slug)
    except Article.DoesNotExist:
        raise NotFound("article not found", code="article_not_found")


def _version(article, number):
    try:
        return article.versions.select_related("created_by").get(number=number)
    except ArticleVersion.DoesNotExist:
        raise NotFound("version not found", code="version_not_found")


def list_versions_service(user, slug):
    return _article(user, slug).versions.select_related("created_by")


def get_version_service(user, slug, number):
    return _version(_article(user, slug), number)


def _lines(before, after):
    left, right = before.splitlines(), after.splitlines()
    lines = []
    added = removed = 0
    for op, i, j, k, end in SequenceMatcher(None, left, right, autojunk=False).get_opcodes():
        if op == "equal":
            if j - i > 6:
                lines.extend({"op": "equal", "text": line} for line in left[i:i + 3])
                lines.append({"op": "skip", "count": j - i - 6})
                i = j - 3
            lines.extend({"op": "equal", "text": line} for line in left[i:j])
        else:
            removed += j - i
            added += end - k
            lines.extend({"op": "delete", "text": line} for line in left[i:j])
            lines.extend({"op": "insert", "text": line} for line in right[k:end])
    return lines, {"added": added, "removed": removed}


def diff_version_service(user, slug, number, against="current"):
    article = _article(user, slug)
    before = _version(article, number)
    after = snapshot(article) if against == "current" else vars(_version(article, against))
    fields = [
        {"field": key, "before": getattr(before, key), "after": after[key]}
        for key in FIELDS if getattr(before, key) != after[key]
    ]
    lines, stats = _lines(before.content, after["content"])
    return {"from": number, "to": against, "fields": fields, "lines": lines, "stats": stats}


@transaction.atomic
def restore_version_service(user, slug, number):
    from apps.articles.services import update_article_service

    article = _article(user, slug, lock=True)
    version = _version(article, number)
    data = {name: getattr(version, name) for name in (*FIELDS, "content")}
    if version.persona_id and not Persona.objects.filter(pk=version.persona_id).exists():
        data["persona_id"] = None
    current = snapshot(article)
    if all(value == current[name] for name, value in data.items()):
        raise Conflict("version is current", code="version_is_current")
    data["cover_image_url"] = data.pop("cover_url")
    return update_article_service(
        user, slug, version_source="restore", version_note=f"Restaurada da versão {number}", **data,
    )
