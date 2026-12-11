import pytest

pytestmark = pytest.mark.django_db
KEY = "sk-ant-api03-" + "a" * 36 + "WXYZ"


def test_save_never_returns_the_key(staff_api):
    res = staff_api.post("/credentials", {"provider": "anthropic", "api_key": KEY})
    assert res.status_code == 201, res.content
    assert res.json()["key_hint"] == "…WXYZ"
    assert KEY not in res.content.decode()
    listing = staff_api.get("/credentials")
    assert KEY not in listing.content.decode()
    assert [c["provider"] for c in listing.json()] == ["anthropic"]


def test_replace_returns_200(staff_api):
    staff_api.post("/credentials", {"provider": "anthropic", "api_key": KEY})
    res = staff_api.post("/credentials", {"provider": "anthropic", "api_key": KEY.replace("WXYZ", "ABCD")})
    assert res.status_code == 200
    assert res.json()["key_hint"] == "…ABCD"


@pytest.mark.parametrize(
    "payload",
    [
        {"provider": "anthropic", "api_key": "sk-proj-" + "x" * 40},
        {"provider": "google", "api_key": KEY},
        {"provider": "anthropic", "api_key": ""},
        {"provider": "anthropic"},
    ],
    ids=["wrong-provider-key", "unknown-provider", "empty", "missing"],
)
def test_validation(staff_api, payload):
    res = staff_api.post("/credentials", payload)
    assert res.status_code == 422
    assert KEY not in res.content.decode()


def test_delete(staff_api):
    staff_api.post("/credentials", {"provider": "anthropic", "api_key": KEY})
    assert staff_api.delete("/credentials/anthropic").status_code == 204
    assert staff_api.delete("/credentials/anthropic").status_code == 404
    assert staff_api.delete("/credentials/google").status_code == 422


def test_permissions_and_shared_access(api, reader_api, staff_api, api_as, user_factory):
    staff_api.post("/credentials", {"provider": "anthropic", "api_key": KEY})
    assert api.get("/credentials").status_code == 401
    assert reader_api.get("/credentials").status_code == 403
    assert reader_api.post("/credentials", {"provider": "anthropic", "api_key": KEY}).status_code == 403
    other = api_as(user_factory(is_staff=True))
    assert other.get("/credentials").json() == staff_api.get("/credentials").json()
    assert other.delete("/credentials/anthropic").status_code == 204
