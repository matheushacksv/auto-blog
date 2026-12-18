"""Disjuntor compartilhado por fluxos e jobs individuais."""

from django.conf import settings
from django.db import transaction
from django.utils import timezone

from apps.agents.models import WritingAgent
from apps.agents.scheduling import scheduled_next_run
from apps.agents.writer import PROVIDER_LABELS
from apps.notifications.services import notify, resolve
from apps.workflows.models import Workflow

TARGETS = {
    Workflow: ("workflow", "Fluxo", "fluxos"),
    WritingAgent: ("agent", "Agente", "agentes"),
}


ERROR_MESSAGES = {
    "credential_missing": "Falta a chave do provedor",
    "no_article_yet": "A etapa exige um artigo",
    "worker_stopped": "O processamento foi interrompido",
    "no_credit": "Sem crédito na API",
    "step_failed": "Falha na etapa do fluxo",
    "job_failed": "Falha na geração do artigo",
}


def notify_no_credit(provider, link):
    """Avisa já na primeira falha: sem saldo, todos os fluxos do provedor param."""
    label = PROVIDER_LABELS.get(provider, provider)
    notify(
        "run_failed", f"Sem crédito na API da {label}",
        f"A geração de conteúdo parou por falta de saldo ou limite de gastos. Recarregue no painel da {label} "
        "e tente de novo a execução que falhou.",
        link, level="error", dedupe_key=f"credit:{provider}",
    )


def resolve_no_credit(provider):
    resolve(f"credit:{provider}")


def record_success(model, pk):
    model.objects.filter(pk=pk).update(consecutive_failures=0)


@transaction.atomic
def record_failure(model, pk, code, link=""):
    item = model.objects.select_for_update().get(pk=pk)
    item.consecutive_failures += 1
    count = item.consecutive_failures
    if item.paused_at or count < settings.BREAKER_THRESHOLD:
        item.save(update_fields=["consecutive_failures"])
        return
    kind, label, path = TARGETS[model]
    item.paused_at = timezone.now()
    failures = "1 falha" if count == 1 else f"{count} falhas seguidas"
    message = ERROR_MESSAGES.get(code, "Falha na execução")
    item.paused_reason = f"{failures}; última: {message.rstrip('.').lower()}"[:200]
    item.next_run_at = None
    item.paused_link = link or f"/admin/{path}/{pk}"
    item.save(update_fields=["consecutive_failures", "paused_at", "paused_reason", "paused_link", "next_run_at"])
    notify(
        "breaker_tripped", f"{label} pausado: {item.name}", f"{failures}. {message} ({code}).",
        item.paused_link, level="error", dedupe_key=f"breaker:{kind}:{pk}",
    )


def resume(item):
    """Chamado com o fluxo ou agente bloqueado pelo serviço."""
    item.consecutive_failures = 0
    item.paused_at = None
    item.paused_reason = ""
    item.paused_link = ""
    item.next_run_at = scheduled_next_run(item)
    item.save(update_fields=["consecutive_failures", "paused_at", "paused_reason", "paused_link", "next_run_at"])
    resolve(f"breaker:{TARGETS[type(item)][0]}:{item.pk}")
    return item
