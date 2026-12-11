import json
from io import BytesIO
from types import SimpleNamespace
from zipfile import ZipFile

import pytest
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test.client import MULTIPART_CONTENT

from apps.agents.knowledge import _extract, retrieve
from apps.agents.models import AgentDocument, DocumentChunk, GenerationJob, WritingAgent
from apps.agents.services import build_brief
from apps.workflows.runner import AgnoStepRunner, StepRequest
from core.exceptions import InvalidData

pytestmark = pytest.mark.django_db
DATA = {"name": "Especialista", "instructions": "Responda com fatos."}


def send(client, files, agent_id=None, **extra):
    path = f"/agents/{agent_id}/with-documents" if agent_id else "/agents/with-documents"
    return client.post(path, {"data": json.dumps({**DATA, **extra}), "files": files}, content_type=MULTIPART_CONTENT)


def test_create_retrieve_update_remove(staff_api, agent_factory):
    files = [SimpleUploadedFile("vendas.md", b"Funil de vendas com 7 fases"),
             SimpleUploadedFile("outro.txt", b"Cinema e teatro")]
    response = send(staff_api, files)
    assert response.status_code == 201, response.content
    agent = response.json()
    assert len(agent["documents"]) == 2
    assert b"7 fases" not in response.content
    assert staff_api.get(f"/agents/{agent['id']}").json() == agent
    assert retrieve(agent["id"], "Como vender usando um funil?")[0]["text"].endswith("7 fases")
    assert retrieve(agent["id"], "frutas") == []
    assert retrieve(agent_factory().pk, "funil") == []
    response = send(staff_api, [], agent["id"], remove_ids=[agent["documents"][0]["id"]])
    assert response.status_code == 200, response.content
    assert len(response.json()["documents"]) == 1
    assert retrieve(agent["id"], "funil") == []
    assert staff_api.delete(f"/agents/{agent['id']}").status_code == 204
    assert not DocumentChunk.objects.exists()


def test_atomic_and_scoped(staff_api, agent_factory):
    files = [SimpleUploadedFile("a.txt", b"texto"), SimpleUploadedFile("b.md", b"texto")]
    assert send(staff_api, files).status_code == 422
    assert not WritingAgent.objects.exists()
    a = send(staff_api, [SimpleUploadedFile("a.txt", b"texto")]).json()
    b = agent_factory()
    response = send(staff_api, [], b.pk, name="Alterado", remove_ids=[a["documents"][0]["id"]])
    assert response.status_code == 422
    b.refresh_from_db()
    assert b.name != "Alterado"
    assert AgentDocument.objects.count() == 1


@pytest.mark.parametrize("name,raw", [
    ("a.txt", b"\0abc"), ("a.txt", b"  "), ("a.jpg", b"abc"), ("a.docx", b"abc"),
    ("a.pdf", b"abc"), ("a.md", b"x" * 500001),
])
def test_reject_invalid(name, raw):
    with pytest.raises(InvalidData):
        _extract(SimpleUploadedFile(name, raw))


def test_docx():
    stream = BytesIO()
    with ZipFile(stream, "w") as doc:
        doc.writestr("word/document.xml", '<doc xmlns="urn:word"><p><t>Ven</t><t>das</t></p></doc>')
    assert _extract(SimpleUploadedFile("texto.docx", stream.getvalue())) == "Vendas"


def test_retrieval_in_job_and_workflow(staff_api, agent_factory, monkeypatch):
    agent = agent_factory()
    raw = b"Outros dados. " * 500 + b"Custo por venda: 42 reais."
    assert send(staff_api, [SimpleUploadedFile("custos.txt", raw)], agent.pk).status_code == 200
    agent.refresh_from_db()
    brief = build_brief(GenerationJob(agent=agent, topic="Custo"))
    assert "42 reais" in str(brief.references)
    assert "42 reais" not in repr(brief)
    prompts = []

    def run(brief, prompt, **kwargs):
        prompts.append(prompt)
        return SimpleNamespace(content={"notes": "Notas"}, model="test", metrics=None)

    monkeypatch.setattr("apps.workflows.runner.AgnoArticleWriter", lambda: SimpleNamespace(_run=run))
    agent.use_web_search = False
    AgnoStepRunner().run(StepRequest("research", "", {}, {}, "Custo", "fake", agent))
    assert "42 reais" in prompts[0]
    assert len(prompts[0]) < 2200
