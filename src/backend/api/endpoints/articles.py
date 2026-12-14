from ninja import Query, Router, Status
from ninja.pagination import paginate

from api.auth import optional_auth
from api.pagination import StaffPageSizePagination
from apps.articles import services
from apps.articles.schemas import (
    AnalyzeIn,
    ArticleAnalysisOut,
    ArticleFilters,
    ArticleIn,
    ArticleListOut,
    ArticleOut,
    ArticlePatch,
)

router = Router(tags=["Articles"])


@router.get("", response=list[ArticleListOut], auth=optional_auth)
@paginate(StaffPageSizePagination, page_size=12)
def list_articles_endpoint(request, filters: Query[ArticleFilters]):
    return services.list_articles_service(request.user, **filters.model_dump())


@router.post("", response={201: ArticleOut})
def create_article_endpoint(request, data: ArticleIn):
    return Status(201, services.create_article_service(request.auth, **data.model_dump()))


@router.post("/analyze", response=ArticleAnalysisOut)
def analyze_article_endpoint(request, data: AnalyzeIn):
    """Análise de SEO, estrutura e clichês do texto do editor. Não grava nada (apenas staff)."""
    return services.analyze_article_service(request.auth, **data.model_dump())


@router.get("/{slug}", response=ArticleOut, auth=optional_auth)
def get_article_endpoint(request, slug: str):
    return services.get_article_service(request.user, slug)


@router.get("/{slug}/related", response=list[ArticleListOut], auth=optional_auth)
def related_articles_endpoint(request, slug: str):
    return services.related_articles_service(request.user, slug)


@router.patch("/{slug}", response=ArticleOut)
def update_article_endpoint(request, slug: str, data: ArticlePatch):
    return services.update_article_service(request.auth, slug, **data.model_dump(exclude_unset=True))


@router.delete("/{slug}", response={204: None})
def delete_article_endpoint(request, slug: str):
    services.delete_article_service(request.auth, slug)
    return Status(204, None)
