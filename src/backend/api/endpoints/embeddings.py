from ninja import Router

from apps.articles.embeddings import embedding_status_service

router = Router(tags=["Embeddings"])


@router.get("/status")
def embedding_status_endpoint(request):
    return embedding_status_service(request.auth)
