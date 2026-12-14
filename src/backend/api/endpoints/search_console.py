from ninja import Query, Router, Status

from apps.search_console import analytics, services
from apps.search_console.schemas import ConfigIn, ConfigOut, OverviewOut
from core.permissions import ensure_staff

router = Router(tags=["Search Console"])


@router.get("/config", response=ConfigOut)
def get_config(request):
    return services.get_config_service(request.auth)


@router.put("/config", response=ConfigOut)
def save_config(request, data: ConfigIn):
    return services.save_config_service(request.auth, data.property, data.service_account_json)


@router.delete("/config", response={204: None})
def delete_config(request):
    services.delete_config_service(request.auth)
    return Status(204, None)


@router.post("/sync", response=ConfigOut)
def sync(request):
    return services.sync_service(request.auth)


@router.get("/overview", response=OverviewOut)
def get_overview(request, days: int = Query(28, ge=1, le=365)):
    ensure_staff(request.auth)
    return analytics.overview(days)
