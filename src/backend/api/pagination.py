from ninja import Field, Schema
from ninja.pagination import PageNumberPagination


class StaffPageSizePagination(PageNumberPagination):
    """`page_size` (1..100) só vale para staff; os demais ficam sempre no tamanho padrão.

    Ignorar em vez de recusar (422) evita que um parâmetro de admin quebre chamadas públicas
    e impede que anônimos puxem páginas grandes.
    """

    class Input(Schema):
        page: int = Field(1, ge=1)
        page_size: int | None = Field(None, ge=1, le=100)

    def paginate_queryset(self, queryset, pagination, request, **params):
        user = getattr(request, "user", None)
        if not (user and user.is_authenticated and user.is_staff):
            pagination.page_size = None
        return super().paginate_queryset(queryset, pagination, request, **params)
