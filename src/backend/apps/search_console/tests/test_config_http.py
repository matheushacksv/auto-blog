import json
import logging

import pytest

from apps.search_console.models import PagePerformance, SearchConsoleConfig
from apps.search_console.tests.conftest import SECRET, add_page, service_account
from core.crypto import decrypt

pytestmark = pytest.mark.django_db
URL = "/search-console/config"


def body(**extra):
    return {"property": "sc-domain:blog.test", "service_account_json": json.dumps(service_account()), **extra}


def test_get_unconfigured(staff_api):
    response = staff_api.get(URL)
    assert response.status_code == 200
    assert response.json() == {
        "configured": False, "property": "", "client_email": "", "last_sync_at": None,
        "last_error": "", "last_error_code": "",
    }


def test_endpoints_require_staff(api, reader_api):
    for client, status in ((api, 401), (reader_api, 403)):
        assert client.get(URL).status_code == status
        assert client.put(URL, body()).status_code == status
        assert client.post("/search-console/sync").status_code == status
        assert client.get("/search-console/overview").status_code == status
        assert client.delete(URL).status_code == status


def test_save_config_never_returns_or_stores_plain_json(staff_api, caplog):
    caplog.set_level(logging.DEBUG)
    response = staff_api.put(URL, body())
    assert response.status_code == 200, response.content
    assert response.json()["configured"] is True
    assert response.json()["client_email"] == "leitor@projeto.iam.gserviceaccount.com"
    assert SECRET not in response.content.decode()
    assert SECRET not in staff_api.get(URL).content.decode()
    stored = SearchConsoleConfig.objects.get()
    assert SECRET not in stored.encrypted_service_account
    assert json.loads(decrypt(stored.encrypted_service_account))["private_key"].count(SECRET) == 1
    assert SECRET not in caplog.text


def test_accepts_json_object_and_keeps_saved_key_when_omitted(staff_api):
    assert staff_api.put(URL, {"property": "sc-domain:blog.test", "service_account_json": service_account()}).status_code == 200
    before = SearchConsoleConfig.objects.get().encrypted_service_account
    response = staff_api.put(URL, {"property": "https://blog.test/"})
    assert response.status_code == 200
    stored = SearchConsoleConfig.objects.get()
    assert stored.property == "https://blog.test/" and stored.encrypted_service_account == before


@pytest.mark.parametrize("payload", [
    "isto não é json",
    json.dumps({"type": "authorized_user", "client_email": "a@b.c", "private_key": "x"}),
    json.dumps({"type": "service_account", "private_key": "x"}),
    json.dumps({"type": "service_account", "client_email": "a@b.c"}),
    json.dumps([1, 2]),
])
def test_invalid_service_account(staff_api, payload):
    response = staff_api.put(URL, {"property": "sc-domain:blog.test", "service_account_json": payload})
    assert response.status_code == 422
    assert response.json()["code"] == "invalid_service_account"
    assert not SearchConsoleConfig.objects.filter(pk=1, encrypted_service_account__gt="").exists()


def test_service_account_is_required_the_first_time(staff_api):
    response = staff_api.put(URL, {"property": "sc-domain:blog.test"})
    assert response.status_code == 422 and response.json()["code"] == "invalid_service_account"


@pytest.mark.parametrize("value", ["", "blog.test", "sc-domain:", "sc-domain:blog", "ftp://blog.test/", "https://blog.test", "sc-domain:a b.com"])
def test_invalid_property(staff_api, value):
    response = staff_api.put(URL, body(property=value))
    assert response.status_code == 422 and response.json()["code"] == "invalid_property"


@pytest.mark.parametrize("value", ["sc-domain:grupoenriquecedor.com.br", "https://www.blog.test/", "http://blog.test/blog/"])
def test_valid_properties(staff_api, value):
    assert staff_api.put(URL, body(property=value)).status_code == 200


def test_delete_removes_config_and_data(staff_api, configured):
    add_page("/artigos/a", days_ago=3, clicks=1, impressions=10)
    assert staff_api.delete(URL).status_code == 204
    assert staff_api.get(URL).json()["configured"] is False
    assert not PagePerformance.objects.exists()
    assert not SearchConsoleConfig.objects.exists()


def test_sync_endpoint(staff_api, gsc):
    assert staff_api.post("/search-console/sync").json()["code"] == "search_console_not_configured"
    staff_api.put(URL, body())
    response = staff_api.post("/search-console/sync")
    assert response.status_code == 200, response.content
    data = response.json()
    assert data["configured"] is True and data["last_sync_at"] and data["last_error"] == ""
    assert len(gsc.calls) == 180  # 90 dias x (páginas + consultas)


def test_sync_forbidden_is_422_with_the_email_to_add(staff_api, gsc, caplog):
    caplog.set_level(logging.DEBUG)
    staff_api.put(URL, body())
    gsc.forbid()
    response = staff_api.post("/search-console/sync")
    assert response.status_code == 422
    assert response.json()["code"] == "search_console_forbidden"
    assert "leitor@projeto.iam.gserviceaccount.com" in response.json()["detail"]
    saved = staff_api.get(URL).json()
    assert saved["last_error_code"] == "search_console_forbidden" and saved["last_sync_at"] is None
    assert SECRET not in caplog.text and SECRET not in response.content.decode()
