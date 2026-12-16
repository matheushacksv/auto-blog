import pytest

from apps.agents.sources import source_policy

pytestmark = pytest.mark.django_db

DATA = {"name": "Empresa", "domains": ["https://WWW.Empresa.com.br/pagina", "empresa.com.br"]}


def test_source_crud(staff_api):
    response = staff_api.post("/sources", DATA)
    assert response.status_code == 201, response.content
    source = response.json()
    assert source["domains"] == ["empresa.com.br"]
    assert source["aliases"] == [] and source["is_active"]
    assert source in staff_api.get("/sources").json()
    path = f"/sources/{source['id']}"
    changes = {"aliases": ["Marca"], "is_active": False}
    updated = staff_api.patch(path, changes).json()
    assert updated == {**source, **changes, "updated_at": updated["updated_at"]}
    assert source["id"] not in [rule.pk for rule in source_policy()]
    assert staff_api.delete(path).status_code == 204
    assert staff_api.patch(path, DATA).status_code == 404
    assert staff_api.delete(path).status_code == 404


def test_source_permissions(api, reader_api):
    for client, status in [(api, 401), (reader_api, 403)]:
        assert client.get("/sources").status_code == status
        assert client.post("/sources", DATA).status_code == status
        assert client.patch("/sources/1", DATA).status_code == status
        assert client.delete("/sources/1").status_code == status


def test_source_validation(staff_api):
    source = staff_api.post("/sources", DATA).json()
    path = f"/sources/{source['id']}"
    other = staff_api.post("/sources", {**DATA, "name": "Outra"}).json()
    for payload, code in [
        ({"name": "ouTRA"}, "name_conflict"),
        ({"domains": []}, "invalid_domain"),
        ({"domains": ["bad host"]}, "invalid_domain"),
    ]:
        for response in (staff_api.post("/sources", {**DATA, **payload}), staff_api.patch(path, payload)):
            assert response.status_code == 400, response.content
            assert response.json()["code"] == code
    assert other["name"] == "Outra"
