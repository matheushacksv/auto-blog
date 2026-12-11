from ninja import File, Router, Status, UploadedFile
from ninja.pagination import PageNumberPagination, paginate

from apps.media import services
from apps.media.schemas import MediaOut

router = Router(tags=["Media"])


@router.post("", response={201: MediaOut})
def upload_media_endpoint(request, file: UploadedFile = File(...)):
    """Envia uma imagem (JPEG/PNG/WEBP/GIF); devolve a URL pública da versão WebP."""
    return Status(201, services.upload_media_service(request.auth, file))


@router.get("", response=list[MediaOut])
@paginate(PageNumberPagination, page_size=24)
def list_media_endpoint(request):
    return services.list_media_service(request.auth)


@router.delete("/{media_id}", response={204: None})
def delete_media_endpoint(request, media_id: int):
    services.delete_media_service(request.auth, media_id)
    return Status(204, None)
