"""Resumo do painel admin. Só leitura: agrega dados de outros apps, sem modelos próprios."""

from datetime import timedelta

from django.db.models import Count, Q
from django.utils import timezone

from apps.agents.catalog import PROVIDERS
from apps.agents.models import GenerationJob
from apps.agents.services import list_agents_service, list_jobs_service
from apps.articles.models import Article
from apps.articles.services import scheduled_filter
from apps.credentials.models import ProviderCredential
from apps.testimonials.models import Testimonial
from apps.workflows.models import Workflow
from core.permissions import ensure_staff

NEXT_RUNS_LIMIT = 5
RECENT_JOBS_LIMIT = 8
JOBS_WINDOW = timedelta(days=7)


def admin_summary_service(user) -> dict:
    ensure_staff(user)
    now = timezone.now()

    articles = Article.objects.aggregate(
        draft=Count("pk", filter=Q(status=Article.Status.DRAFT)),
        review=Count("pk", filter=Q(status=Article.Status.REVIEW)),
        published=Count("pk", filter=Q(status=Article.Status.PUBLISHED)),
        archived=Count("pk", filter=Q(status=Article.Status.ARCHIVED)),
        scheduled=Count("pk", filter=scheduled_filter(now)),
    )
    testimonials = Testimonial.objects.aggregate(
        draft=Count("pk", filter=Q(status=Testimonial.Status.DRAFT)),
        published=Count("pk", filter=Q(status=Testimonial.Status.PUBLISHED)),
    )

    agents_qs = list_agents_service(user)
    agents = agents_qs.aggregate(
        total=Count("pk"),
        active=Count("pk", filter=Q(is_active=True)),
        scheduled=Count("pk", filter=Q(is_active=True, paused_at__isnull=True) & ~Q(cron_expression="")),
    )
    next_runs = [
        {"agent_id": a.pk, "agent_name": a.name, "next_run_at": a.next_run_at}
        for a in agents_qs.filter(is_active=True, paused_at__isnull=True, next_run_at__isnull=False).order_by("next_run_at")[:NEXT_RUNS_LIMIT]
    ]

    jobs_qs = list_jobs_service(user)
    since = now - JOBS_WINDOW
    Status = GenerationJob.Status
    jobs = jobs_qs.aggregate(
        pending=Count("pk", filter=Q(status=Status.PENDING)),
        running=Count("pk", filter=Q(status=Status.RUNNING)),
        failed_last_7d=Count("pk", filter=Q(status=Status.FAILED, created_at__gte=since)),
        succeeded_last_7d=Count("pk", filter=Q(status=Status.SUCCEEDED, created_at__gte=since)),
    )
    recent_jobs = list(jobs_qs.order_by("-created_at", "-id")[:RECENT_JOBS_LIMIT])

    configured = set(ProviderCredential.objects.all().values_list("provider", flat=True))
    credentials = [{"provider": p, "configured": p in configured} for p in PROVIDERS]

    return {
        "articles": articles,
        "paused_agents": agents_qs.filter(paused_at__isnull=False).count(),
        "paused_workflows": Workflow.objects.filter(paused_at__isnull=False).count(),
        "testimonials": testimonials,
        "agents": agents,
        "jobs": jobs,
        "next_runs": next_runs,
        "recent_jobs": recent_jobs,
        "credentials": credentials,
    }
