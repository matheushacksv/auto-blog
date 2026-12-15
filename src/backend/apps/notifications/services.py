import logging
from datetime import timedelta

from django.db import transaction
from django.db.models import Exists, F, OuterRef
from django.db.models.lookups import IsNull
from django.utils import timezone

from apps.notifications.models import Notification, NotificationRead
from core.exceptions import NotFound
from core.permissions import ensure_staff

logger = logging.getLogger(__name__)


def notify(kind, title, body, link, level="warning", dedupe_key=None):
    try:
        with transaction.atomic():
            fields = dict(kind=kind, title=title, body=body, link=link, level=level, created_at=timezone.now())
            if not dedupe_key:
                return Notification.objects.create(**fields)
            notice, _ = Notification.objects.update_or_create(
                dedupe_key=dedupe_key, resolved_at=None, defaults=fields,
            )
            return notice
    except Exception:
        logger.exception("Não foi possível registrar o aviso %s", kind)


def resolve(dedupe_key):
    if not dedupe_key:
        return
    try:
        with transaction.atomic():
            Notification.objects.filter(dedupe_key=dedupe_key, resolved_at=None).update(resolved_at=timezone.now())
    except Exception:
        logger.exception("Não foi possível resolver o aviso %s", dedupe_key)


def clean_notifications(now):
    Notification.objects.filter(resolved_at__lt=now - timedelta(days=30)).delete()


def _notifications(user):
    ensure_staff(user)
    reads = NotificationRead.objects.filter(user=user, notification_id=OuterRef("pk"))
    return Notification.objects.annotate(read=Exists(reads))


def unread_count_service(user):
    return {"unread_count": _notifications(user).filter(read=False).count()}


def list_notifications_service(user, unread=False, limit=30):
    items = _notifications(user)
    if unread:
        items = items.filter(read=False)
    items = items.order_by(IsNull(F("resolved_at"), True).desc(), "-created_at", "-pk")
    return {"items": list(items[:limit]), **unread_count_service(user)}


def mark_read_service(user, notification_id):
    ensure_staff(user)
    if not Notification.objects.filter(pk=notification_id).exists():
        raise NotFound("notification not found", code="notification_not_found")
    NotificationRead.objects.get_or_create(user=user, notification_id=notification_id)


def mark_all_read_service(user):
    ids = _notifications(user).filter(read=False).values_list("pk", flat=True)
    NotificationRead.objects.bulk_create(
        [NotificationRead(user=user, notification_id=pk) for pk in ids], ignore_conflicts=True,
    )
