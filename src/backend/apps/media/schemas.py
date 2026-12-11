from datetime import datetime

from ninja import Schema


class MediaOut(Schema):
    id: int
    url: str
    width: int
    height: int
    size: int
    content_type: str
    original_name: str
    created_at: datetime
