from ninja import Router, Status

from api.auth import optional_auth
from apps.articles import services
from apps.articles.schemas import CategoryIn, CategoryOut, CategoryPatch, CategoryWithCountOut, TagOut

router = Router(tags=["Taxonomy"])


@router.get("/categories", response=list[CategoryWithCountOut], auth=optional_auth)
def list_categories_endpoint(request):
    return services.list_categories_service(request.user)


@router.post("/categories", response={201: CategoryOut})
def create_category_endpoint(request, data: CategoryIn):
    return Status(201, services.create_category_service(request.auth, **data.model_dump()))


@router.patch("/categories/{slug}", response=CategoryOut)
def update_category_endpoint(request, slug: str, data: CategoryPatch):
    return services.update_category_service(request.auth, slug, **data.model_dump(exclude_unset=True))


@router.delete("/categories/{slug}", response={204: None})
def delete_category_endpoint(request, slug: str):
    services.delete_category_service(request.auth, slug)
    return Status(204, None)


@router.get("/tags", response=list[TagOut], auth=None)
def list_tags_endpoint(request):
    return services.list_tags_service()
