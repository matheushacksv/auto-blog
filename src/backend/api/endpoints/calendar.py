from ninja import Query, Router

from apps.dashboard.calendar import calendar_service
from apps.dashboard.schemas import CalendarFilters, CalendarOut

router = Router(tags=["Calendar"])


@router.get("/calendar", response=CalendarOut)
def calendar_endpoint(request, filters: Query[CalendarFilters]):
    """Eventos editoriais do período (até 62 dias) em ordem cronológica (apenas staff)."""
    return calendar_service(request.auth, filters.start, filters.end)
