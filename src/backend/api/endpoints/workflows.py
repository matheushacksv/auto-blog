from ninja import Query, Router, Status
from ninja.pagination import PageNumberPagination, paginate

from apps.workflows import services
from apps.workflows.schemas import (
    ApprovalIn,
    CoverIn,
    EstimateIn,
    EstimateOut,
    ReviewCountsOut,
    ReviewQueueOut,
    SimulateIn,
    SimulateSavedIn,
    SimulationOut,
    StepKindOut,
    WorkflowIn,
    WorkflowListOut,
    WorkflowOut,
    WorkflowPatch,
    WorkflowRunFilters,
    WorkflowRunIn,
    WorkflowRunListOut,
    WorkflowRunOut,
    WorkflowTemplateOut,
)

router = Router(tags=["Workflows"])


@router.get("/workflows", response=list[WorkflowListOut])
def list_workflows(request):
    return services.list_workflows_service(request.auth)


@router.post("/workflows", response={201: WorkflowOut})
def create_workflow(request, data: WorkflowIn):
    return Status(201, services.create_workflow_service(request.auth, **data.model_dump()))


@router.get("/workflows/step-kinds", response=list[StepKindOut], exclude_unset=True)
def list_step_kinds(request):
    return services.list_step_kinds_service(request.auth)


@router.get("/workflows/templates", response=list[WorkflowTemplateOut])
def list_templates(request):
    return services.list_templates_service(request.auth)


@router.post("/workflows/estimate", response=EstimateOut)
def estimate_workflow(request, data: EstimateIn):
    return services.estimate_workflow_service(request.auth, [step.model_dump() for step in data.steps], data.mode)


@router.post("/workflows/simulate", response=SimulationOut)
def simulate_workflow(request, data: SimulateIn):
    """Simula um fluxo (inclusive não salvo) com um cenário. Sem LLM e sem gravar nada."""
    return services.simulate_workflow_service(
        request.auth, [step.model_dump() for step in data.steps], data.mode, data.scenario,
    )


@router.post("/workflows/{workflow_id}/simulate", response=SimulationOut)
def simulate_saved_workflow(request, workflow_id: int, data: SimulateSavedIn):
    return services.simulate_saved_workflow_service(request.auth, workflow_id, data.scenario)


@router.get("/workflows/{workflow_id}", response=WorkflowOut)
def get_workflow(request, workflow_id: int):
    return services.get_workflow_service(request.auth, workflow_id)


@router.patch("/workflows/{workflow_id}", response=WorkflowOut)
def update_workflow(request, workflow_id: int, data: WorkflowPatch):
    changes = data.model_dump(exclude_unset=True)
    if data.steps is not None:
        changes["steps"] = [step.model_dump() for step in data.steps]
    return services.update_workflow_service(request.auth, workflow_id, **changes)


@router.delete("/workflows/{workflow_id}", response={204: None})
def delete_workflow(request, workflow_id: int):
    services.delete_workflow_service(request.auth, workflow_id)
    return Status(204, None)


@router.post("/workflows/{workflow_id}/runs", response={201: WorkflowRunOut})
def create_run(request, workflow_id: int, data: WorkflowRunIn):
    return Status(201, services.create_run_service(request.auth, workflow_id, **data.model_dump()))


@router.get("/workflow-runs", response=list[WorkflowRunListOut])
@paginate(PageNumberPagination, page_size=20)
def list_runs(request, filters: Query[WorkflowRunFilters]):
    return services.list_runs_service(request.auth, **filters.model_dump())


@router.get("/workflow-runs/{run_id}", response=WorkflowRunOut)
def get_run(request, run_id: int):
    return services.get_run_service(request.auth, run_id)


@router.post("/workflow-runs/{run_id}/cover", response={202: WorkflowRunOut})
def regenerate_cover(request, run_id: int, data: CoverIn):
    """Enfileira a geração de uma nova capa para revisão."""
    return Status(202, services.regenerate_cover_service(request.auth, run_id, data.prompt))


@router.post("/workflow-runs/{run_id}/cancel", response=WorkflowRunOut)
def cancel_run(request, run_id: int):
    return services.cancel_run_service(request.auth, run_id)


@router.post("/workflow-runs/{run_id}/retry", response=WorkflowRunOut)
def retry_run(request, run_id: int):
    return services.retry_run_service(request.auth, run_id)


@router.post("/workflow-runs/{run_id}/apply-refresh", response=WorkflowRunOut)
def apply_refresh(request, run_id: int):
    """Aplica ao artigo publicado o texto novo de uma atualização que terminou sem publicar."""
    return services.apply_refresh_service(request.auth, run_id)


@router.post("/workflow-runs/{run_id}/discard-refresh", response=WorkflowRunOut)
def discard_refresh(request, run_id: int):
    return services.discard_refresh_service(request.auth, run_id)


@router.post("/workflows/runs/{run_id}/approval", response=WorkflowRunOut)
def decide_approval(request, run_id: int, data: ApprovalIn):
    return services.decide_approval_service(
        request.auth, run_id, data.action, comment=data.comment, article=data.article,
        **({"persona_id": data.persona_id} if "persona_id" in data.model_fields_set else {}),
    )


@router.get("/review-queue/count", response=ReviewCountsOut)
def review_queue_count(request):
    return services.review_queue_counts_service(request.auth)


@router.get("/review-queue", response=ReviewQueueOut)
def review_queue(request):
    return services.review_queue_service(request.auth)


@router.post("/workflows/{workflow_id}/resume", response=WorkflowOut)
def resume_workflow(request, workflow_id: int):
    return services.resume_workflow_service(request.auth, workflow_id)
