from django.core.exceptions import ValidationError as DjangoValidationError
from ninja_extra import ControllerBase, NinjaExtraAPI, api_controller
from ninja_extra.permissions import AllowAny
from ninja_jwt.controller import (
    TokenBlackListController,
    TokenObtainPairController,
    TokenVerificationController,
)

from api.auth import SessionJWTAuth
from api.endpoints.admin import router as admin_router
from api.endpoints.agents import router as agents_router
from api.endpoints.articles import router as articles_router
from api.endpoints.calendar import router as calendar_router
from api.endpoints.credentials import router as credentials_router
from api.endpoints.embeddings import router as embeddings_router
from api.endpoints.executions import router as executions_router
from api.endpoints.media import router as media_router
from api.endpoints.notifications import router as notifications_router
from api.endpoints.personas import router as personas_router
from api.endpoints.search_console import router as search_console_router
from api.endpoints.testimonials import router as testimonials_router
from api.endpoints.taxonomy import router as taxonomy_router
from api.endpoints.user import router as user_router
from api.endpoints.workflows import router as workflows_router
from core.exceptions import InvalidData, ServiceError

api = NinjaExtraAPI(title="GE Blog API", version="0.0.1", auth=SessionJWTAuth())


@api_controller("/token", permissions=[AllowAny], tags=["token"], auth=None)
class TokenController(
    ControllerBase, TokenVerificationController, TokenObtainPairController, TokenBlackListController
):
    """pair, refresh (com rotação), verify e blacklist (usado no logout)."""

    auto_import = False


api.register_controllers(TokenController)

api.add_router("/", user_router)
api.add_router("/admin", admin_router)
api.add_router("/articles", articles_router)
api.add_router("/testimonials", testimonials_router)
api.add_router("/media", media_router)
api.add_router("/notifications", notifications_router)
api.add_router("/", personas_router)
api.add_router("/", taxonomy_router)
api.add_router("/", agents_router)
api.add_router("/", credentials_router)
api.add_router("/", workflows_router)
api.add_router("/", calendar_router)
api.add_router("/", executions_router)
api.add_router("/search-console", search_console_router)
api.add_router("/embeddings", embeddings_router)


@api.exception_handler(ServiceError)
def service_error_handler(request, exc: ServiceError):
    body = {"detail": exc.detail}
    if exc.code:
        body["code"] = exc.code
    if exc.field:
        body["field"] = exc.field
    return api.create_response(request, body, status=exc.status_code)


@api.exception_handler(DjangoValidationError)
def django_validation_error_handler(request, exc: DjangoValidationError):
    # hoje só o validate_password do cadastro lança ValidationError do Django
    return service_error_handler(request, InvalidData(exc.messages, code="password_invalid", field="password"))
