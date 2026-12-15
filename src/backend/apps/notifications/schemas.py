from datetime import datetime

from ninja import Schema
from pydantic import Field


class NotificationFilters(Schema):
    unread: bool = False
    limit: int = Field(30, ge=1, le=100)


class NotificationOut(Schema):
    id: int
    kind: str
    level: str
    title: str
    body: str
    link: str
    created_at: datetime
    resolved_at: datetime | None
    read: bool


class UnreadCountOut(Schema):
    unread_count: int


class NotificationsOut(UnreadCountOut):
    items: list[NotificationOut]
