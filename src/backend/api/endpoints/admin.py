from ninja import Query, Router

from apps.dashboard import services
from apps.dashboard.schemas import AdminSummaryOut
from apps.dashboard.usage import UsageFilters, admin_usage_service

router = Router(tags=["Admin"])


@router.get("/summary", response=AdminSummaryOut)
def admin_summary_endpoint(request):
    """Contagens e atividade recente para a home do painel (apenas staff)."""
    return services.admin_summary_service(request.auth)


@router.get("/ai-usage")
def admin_usage_endpoint(request, filters: Query[UsageFilters]):
    return admin_usage_service(request.auth, filters)
