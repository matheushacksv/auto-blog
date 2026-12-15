from ninja import Router, Status

from apps.personas import services
from apps.personas.schemas import AuthorListOut, AuthorProfileOut, PersonaIn, PersonaOut, PersonaPatch

router = Router(tags=["Personas"])


@router.get("/personas", response=list[PersonaOut])
def list_personas(request):
    return services.list_personas_service(request.auth)


@router.post("/personas", response={201: PersonaOut})
def create_persona(request, data: PersonaIn):
    return Status(201, services.save_persona_service(request.auth, **data.model_dump(exclude_unset=True)))


@router.get("/personas/{id}", response=PersonaOut)
def get_persona(request, id: int):
    return services.get_persona_service(request.auth, id)


@router.patch("/personas/{id}", response=PersonaOut)
def update_persona(request, id: int, data: PersonaPatch):
    return services.save_persona_service(request.auth, id, **data.model_dump(exclude_unset=True))


@router.delete("/personas/{id}", response={204: None})
def delete_persona(request, id: int):
    services.delete_persona_service(request.auth, id)
    return Status(204, None)


@router.get("/authors", response=list[AuthorListOut], auth=None)
def list_authors(request):
    return services.list_authors_service()


@router.get("/authors/{slug}", response=AuthorProfileOut, auth=None)
def get_author(request, slug: str):
    return services.get_author_service(slug)
