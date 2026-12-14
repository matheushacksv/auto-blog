from ninja import Query, Router, Status

from apps.dashboard import services
from apps.dashboard.schemas import AdminSummaryOut
from apps.dashboard.usage import UsageFilters, admin_usage_service
from apps.users import services as user_services
from apps.users.schemas import AdminUserOut, CreateAdministrator

router = Router(tags=["Admin"])


@router.get("/summary", response=AdminSummaryOut)
def admin_summary_endpoint(request):
    """Contagens e atividade recente para a home do painel (apenas staff)."""
    return services.admin_summary_service(request.auth)


@router.get("/ai-usage")
def admin_usage_endpoint(request, filters: Query[UsageFilters]):
    return admin_usage_service(request.auth, filters)


@router.get("/administrators", response=list[AdminUserOut])
def list_administrators_endpoint(request):
    return user_services.list_administrators_service(request.auth)


@router.post("/administrators", response={201: AdminUserOut})
def create_administrator_endpoint(request, data: CreateAdministrator):
    return Status(201, user_services.create_administrator_service(
        request.auth, email=data.email, password=data.password, name=data.name,
    ))
