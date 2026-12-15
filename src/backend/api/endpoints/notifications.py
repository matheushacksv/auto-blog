from ninja import Query, Router, Status

from apps.notifications import services
from apps.notifications.schemas import NotificationFilters, NotificationsOut, UnreadCountOut

router = Router(tags=["Notifications"])


@router.get("", response=NotificationsOut)
def list_notifications(request, filters: Query[NotificationFilters]):
    return services.list_notifications_service(request.auth, **filters.model_dump())


@router.get("/unread-count", response=UnreadCountOut)
def unread_count(request):
    return services.unread_count_service(request.auth)


@router.post("/{id}/read", response={204: None})
def mark_read(request, id: int):
    services.mark_read_service(request.auth, id)
    return Status(204, None)


@router.post("/read-all", response={204: None})
def mark_all_read(request):
    services.mark_all_read_service(request.auth)
    return Status(204, None)
