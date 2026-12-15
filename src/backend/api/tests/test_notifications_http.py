from apps.notifications.services import notify, resolve


def test_notifications_per_user(staff_api, user_factory, api_as):
    other = api_as(user_factory(is_staff=True))
    args = ("approval_waiting", "Aprovação", "Pendente", "/admin")
    active = notify(*args)
    resolved = notify(*args, dedupe_key="approval:1")
    resolve("approval:1")
    url = "/notifications"
    count = url + "/unread-count"
    body = staff_api.get(url, {"limit": 1}).json()
    assert body["unread_count"] == 2
    [item] = body["items"]
    assert item["id"] == active.pk and item["read"] is False
    for _ in range(2):
        assert staff_api.post(f"{url}/{active.pk}/read").status_code == 204
    assert staff_api.get(count).json() == {"unread_count": 1}
    [item] = staff_api.get(url, {"unread": "true"}).json()["items"]
    assert item["id"] == resolved.pk and item["resolved_at"]
    assert staff_api.post(url + "/read-all").status_code == 204
    assert staff_api.get(count).json() == {"unread_count": 0}
    assert other.get(count).json() == {"unread_count": 2}


def test_notifications_staff_only(api, reader_api, staff_api):
    assert api.get("/notifications").status_code == 401
    assert reader_api.get("/notifications/unread-count").status_code == 403
    assert reader_api.post("/notifications/read-all").status_code == 403
    assert staff_api.post("/notifications/99999/read").status_code == 404
