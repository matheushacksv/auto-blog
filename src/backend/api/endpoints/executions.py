from ninja import Query, Router

from apps.workflows.executions import ExecutionFilters, ExecutionPageOut, list_executions_service

router = Router(tags=["Executions"])


@router.get("/executions", response=ExecutionPageOut)
def list_executions(request, filters: Query[ExecutionFilters]):
    """Runs de fluxos e jobs de agentes numa lista só (staff), da mais nova para a mais antiga."""
    return list_executions_service(request.auth, **filters.model_dump())
