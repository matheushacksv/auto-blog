def test_versions_diff_and_restore(staff_api, staff):
    content = "\n".join(map(str, range(10)))
    url = "/articles/post"
    versions = url + "/versions"
    original = {"title": "Post", "content": content, "tags": ["django"], "cover_image_url": "https://example.org/capa.png"}
    assert staff_api.post("/articles", original).status_code == 201
    changes = {
        "title": "Novo", "status": "published", "excerpt": "Resumo", "meta_description": "Meta",
        "content": content[:-1] + "A\nB", "tags": ["python"], "cover_image_url": None,
    }
    published = staff_api.patch(url, changes).json()
    staff_api.patch(url, changes)
    current, initial = staff_api.get(versions).json()
    assert current["number"] == 2 and initial["source"] == "human"
    assert "content" not in initial and initial["word_count"] == 10
    assert initial["created_by"] == {"name": staff.name}
    assert staff_api.get(versions + "/1").json()["content"] == content
    diff = staff_api.get(versions + "/1/diff").json()
    assert diff["from"] == 1 and diff["to"] == "current"
    assert {f["field"] for f in diff["fields"]} == {"title", "tags", "excerpt", "meta_description", "cover_url"}
    assert diff["stats"] == {"added": 2, "removed": 1}
    assert diff["lines"][3] == {"op": "skip", "count": 3}
    assert diff["lines"][-3:] == [
        {"op": "delete", "text": "9"}, {"op": "insert", "text": "A"}, {"op": "insert", "text": "B"},
    ]
    assert staff_api.get(versions + "/1/diff?against=2").json() == {**diff, "to": 2}
    restored = staff_api.post(versions + "/1/restore").json()
    assert restored["content"] == content and restored["cover_image_url"] == original["cover_image_url"]
    assert restored["slug"] == "post" and restored["status"] == "published"
    assert restored["published_at"] == published["published_at"]
    latest = staff_api.get(versions + "/3").json()
    assert latest["source"] == "restore" and latest["tags"] == ["django"]
    assert latest["note"] == "Restaurada da versão 1"
    conflict = staff_api.post(versions + "/1/restore")
    assert conflict.status_code == 409 and conflict.json()["code"] == "version_is_current"


def test_version_permissions_and_errors(api, staff_api, reader_api, article_factory):
    url = f"/articles/{article_factory().slug}/versions"
    assert api.get(url).status_code == 401
    assert reader_api.get(url).status_code == 403
    assert reader_api.post(url + "/1/restore").status_code == 403
    assert staff_api.get(url + "/1").status_code == 404
    assert staff_api.get(url + "/1/diff?against=invalid").status_code == 422
