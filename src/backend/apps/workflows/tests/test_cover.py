import base64
from datetime import timedelta
from types import SimpleNamespace
from unittest.mock import MagicMock

import httpx
import pytest
from django.utils import timezone
from openai import BadRequestError, RateLimitError

from apps.media.models import MediaFile
from apps.notifications.models import Notification
from apps.workflows import runner
from apps.workflows.services import create_run_service, decide_approval_service, regenerate_cover_service
from apps.workflows.worker import claim_cover_job, recover_stale_runs, run_workflow_tick
from core.exceptions import Conflict, ServiceError

pytestmark = pytest.mark.django_db


@pytest.fixture
def waiting(staff, workflow_factory):
    run = create_run_service(staff, workflow_factory(("draft", "approval", "publish")).pk)
    run_workflow_tick()
    run_workflow_tick()
    run.refresh_from_db()
    return run


@pytest.fixture
def generate(monkeypatch, image_factory):
    client = MagicMock()
    monkeypatch.setattr(runner, "OpenAI", client)
    generate = client.return_value.__enter__.return_value.images.generate
    generate.return_value = SimpleNamespace(
        data=[SimpleNamespace(b64_json=base64.b64encode(image_factory().read()))],
        usage=SimpleNamespace(input_tokens=7, output_tokens=13),
    )
    return generate


def test_cover_lifecycle(staff, credential_factory, workflow_factory, generate):
    credential_factory(staff, "openai")
    run = create_run_service(staff, workflow_factory(("draft", "image", "approval")).pk)
    for _ in range(3):
        run_workflow_tick()
    run.refresh_from_db()
    run.workflow_steps[1]["config"] = {"model": "custom", "size": "1024x1024", "style": "Aquarela", "quality": "high"}
    run.save(update_fields=["workflow_steps"])
    initial = run.input_tokens, run.output_tokens
    previous = run.context["cover_image_url"]
    article = run.context["article"]
    queued = regenerate_cover_service(staff, run.pk, "  Mais azul  ")
    assert queued.context["cover_job"]["status"] == "pending"
    generate.assert_not_called()

    def during_generation(**kwargs):
        run.refresh_from_db()
        assert run.context["cover_job"]["status"] == "running"
        assert claim_cover_job(timezone.now()) is None
        run.context["article"] = {**article, "title": "Edição manual"}
        run.save(update_fields=["context"])
        return generate.return_value

    generate.side_effect = during_generation
    assert run_workflow_tick() == 1
    args = generate.call_args.kwargs
    assert (args["model"], args["size"]) == ("custom", "1024x1024")
    assert args["quality"] == "high"
    assert article["title"] in args["prompt"] and article["excerpt"] in args["prompt"]
    assert args["prompt"].endswith("Estilo: Aquarela\nInstruções do revisor: Mais azul")
    run.refresh_from_db()
    assert (run.status, run.current_step, run.outcome) == ("waiting", "approval", None)
    assert run.context["article"]["title"] == "Edição manual"
    job = run.context["cover_job"]
    assert job["status"] == "done" and job["finished_at"] and job["error"] == ""
    original, regenerated = run.steps.filter(kind="image")
    assert original.output["cover_image_url"] == previous
    assert (regenerated.model_used, regenerated.input_tokens, regenerated.output_tokens) == ("custom", 7, 13)
    output = regenerated.output
    assert previous != run.context["cover_image_url"] == output["cover_image_url"]
    assert MediaFile.objects.get(pk=output["media_id"]).url == output["cover_image_url"]
    assert (run.input_tokens, run.output_tokens) == (initial[0] + 7, initial[1] + 13)


def test_cover_error_and_retry_without_image_step(staff, waiting, credential_factory, generate):
    credential_factory(staff, "openai")
    regenerate_cover_service(staff, waiting.pk)
    response = httpx.Response(401, request=httpx.Request("POST", "https://example.org"))
    generate.side_effect = BadRequestError("bad", response=response, body={"message": "secret"})
    run_workflow_tick()
    waiting.refresh_from_db()
    job = waiting.context["cover_job"]
    assert job["status"] == "failed" and job["finished_at"]
    assert job["error"] == "a API de imagens retornou HTTP 401"
    assert waiting.status == "waiting" and waiting.workflow.consecutive_failures == 0
    generate.side_effect = None
    regenerate_cover_service(staff, waiting.pk)
    run_workflow_tick()
    waiting.refresh_from_db()
    assert waiting.context["cover_image_url"] == MediaFile.objects.get().url
    args = generate.call_args.kwargs
    assert (args["model"], args["size"]) == ("gpt-image-2.5-flare", "1536x1024")
    assert args["quality"] == "medium"
    assert waiting.steps.get(kind="image").model_used == "gpt-image-2.5-flare"
    assert "Instruções do revisor" not in args["prompt"]


def test_approval_during_generation(staff, waiting, credential_factory, generate):
    credential_factory(staff, "openai")
    waiting.context["cover_image_url"] = "/old.webp"
    waiting.save(update_fields=["context"])
    regenerate_cover_service(staff, waiting.pk)

    def approve(**kwargs):
        decide_approval_service(staff, waiting.pk, "approve")
        return generate.return_value

    generate.side_effect = approve
    run_workflow_tick()
    waiting.refresh_from_db()
    assert MediaFile.objects.count() == 1
    assert waiting.status == "running" and waiting.current_step == "publish"
    assert waiting.context["cover_image_url"] == "/old.webp"
    assert waiting.context["cover_job"]["status"] == "failed"
    assert waiting.context["cover_job"]["error"] == "A execução não está mais aguardando revisão"


def test_cover_conflicts_and_recovery(staff, waiting, credential_factory):
    with pytest.raises(ServiceError) as exc:
        regenerate_cover_service(staff, waiting.pk)
    assert exc.value.status_code == 400
    credential_factory(staff, "openai")
    regenerate_cover_service(staff, waiting.pk)
    with pytest.raises(Conflict):
        regenerate_cover_service(staff, waiting.pk)
    now = timezone.now()
    claim_cover_job(now)
    with pytest.raises(Conflict):
        regenerate_cover_service(staff, waiting.pk)
    assert recover_stale_runs(now + timedelta(minutes=10)) == 0
    assert recover_stale_runs(now + timedelta(minutes=11)) == 1
    waiting.refresh_from_db()
    job = waiting.context["cover_job"]
    assert job["status"] == "failed" and job["error"] and job["finished_at"]
    regenerate_cover_service(staff, waiting.pk)
    decided = decide_approval_service(staff, waiting.pk, "approve")
    assert decided.context["cover_job"]["status"] == "failed"
    with pytest.raises(Conflict):
        regenerate_cover_service(staff, waiting.pk)


def test_expired_result_cannot_replace_new_request(staff, waiting, credential_factory, generate):
    credential_factory(staff, "openai")
    regenerate_cover_service(staff, waiting.pk)

    def replace_request(**kwargs):
        assert recover_stale_runs(timezone.now() + timedelta(minutes=11)) == 1
        regenerate_cover_service(staff, waiting.pk, "Outro pedido")
        return generate.return_value

    generate.side_effect = replace_request
    run_workflow_tick()
    waiting.refresh_from_db()
    assert waiting.context["cover_job"]["status"] == "pending"
    assert waiting.context["cover_job"]["prompt"] == "Outro pedido"
    assert "cover_image_url" not in waiting.context


def test_cover_without_credit_notifies(staff, waiting, credential_factory, generate):
    credential_factory(staff, "openai")
    regenerate_cover_service(staff, waiting.pk)
    response = httpx.Response(429, request=httpx.Request("POST", "https://example.org"))
    generate.side_effect = RateLimitError("quota", response=response, body={"code": "insufficient_quota"})
    run_workflow_tick()
    waiting.refresh_from_db()
    assert waiting.context["cover_job"]["error"] == "Sem crédito na API da OpenAI"
    assert Notification.objects.get(dedupe_key="credit:openai").resolved_at is None
    generate.side_effect = None
    regenerate_cover_service(staff, waiting.pk)
    run_workflow_tick()
    assert Notification.objects.get(dedupe_key="credit:openai").resolved_at
