from ninja import File, Query, Router, Status, UploadedFile
from ninja.pagination import PageNumberPagination, paginate

from apps.agents import services
from apps.agents.schemas import AgentWithDocuments
from apps.agents.schemas import SourceIn, SourceOut, SourcePatch
from apps.agents.schemas import AgentIn, AgentOut, AgentPatch, JobFilters, JobIn, JobOut, ProviderCatalogOut

router = Router(tags=["Agents"])


@router.get("/agents/providers", response=list[ProviderCatalogOut])
def list_providers_endpoint(request):
    """Provedores/modelos disponíveis e se o blog já tem a API key de cada um."""
    return services.list_providers_service(request.auth)


@router.get("/agents", response=list[AgentOut])
def list_agents_endpoint(request):
    return services.list_agents_service(request.auth)


@router.post("/agents", response={201: AgentOut})
def create_agent_endpoint(request, data: AgentIn):
    return Status(201, services.create_agent_service(request.auth, **data.model_dump()))


@router.post("/agents/with-documents", response={201: AgentOut})
def create_with_documents(request, data: AgentIn, files: list[UploadedFile] = File(...)):
    agent = services.save_with_documents(request.auth, data.model_dump(), files)
    return Status(201, agent)


@router.post("/agents/{agent_id}/with-documents", response=AgentOut)
def update_with_documents(request, agent_id: int, data: AgentWithDocuments, files: list[UploadedFile] = File([])):
    return services.save_with_documents(
        request.auth, data.model_dump(exclude={"remove_ids"}), files, agent_id, data.remove_ids,
    )


@router.get("/agents/{agent_id}", response=AgentOut)
def get_agent_endpoint(request, agent_id: int):
    return services.get_agent_service(request.auth, agent_id)


@router.patch("/agents/{agent_id}", response=AgentOut)
def update_agent_endpoint(request, agent_id: int, data: AgentPatch):
    return services.update_agent_service(request.auth, agent_id, **data.model_dump(exclude_unset=True))


@router.delete("/agents/{agent_id}", response={204: None})
def delete_agent_endpoint(request, agent_id: int):
    services.delete_agent_service(request.auth, agent_id)
    return Status(204, None)


@router.post("/agents/{agent_id}/jobs", response={201: JobOut})
def create_job_endpoint(request, agent_id: int, data: JobIn):
    """Executa o agente agora (sem `scheduled_for`) ou agenda uma execução."""
    return Status(201, services.create_job_service(request.auth, agent_id, **data.model_dump()))


@router.get("/jobs", response=list[JobOut])
@paginate(PageNumberPagination, page_size=20)
def list_jobs_endpoint(request, filters: Query[JobFilters]):
    return services.list_jobs_service(request.auth, **filters.model_dump())


@router.get("/jobs/{job_id}", response=JobOut)
def get_job_endpoint(request, job_id: int):
    return services.get_job_service(request.auth, job_id)


@router.post("/jobs/{job_id}/cancel", response=JobOut)
def cancel_job_endpoint(request, job_id: int):
    return services.cancel_job_service(request.auth, job_id)


@router.post("/jobs/{job_id}/retry", response=JobOut)
def retry_job_endpoint(request, job_id: int):
    return services.retry_job_service(request.auth, job_id)


@router.post("/agents/{agent_id}/resume", response=AgentOut)
def resume_agent(request, agent_id: int):
    return services.resume_agent_service(request.auth, agent_id)


@router.get("/sources", response=list[SourceOut])
def list_sources(request):
    return services.list_sources_service(request.auth)


@router.post("/sources", response={201: SourceOut})
def create_source(request, data: SourceIn):
    return Status(201, services.save_source_service(request.auth, **data.model_dump()))


@router.patch("/sources/{id}", response=SourceOut)
def update_source(request, id: int, data: SourcePatch):
    return services.save_source_service(request.auth, id, **data.model_dump(exclude_unset=True))


@router.delete("/sources/{id}", response={204: None})
def delete_source(request, id: int):
    services.delete_source_service(request.auth, id)
    return Status(204, None)
