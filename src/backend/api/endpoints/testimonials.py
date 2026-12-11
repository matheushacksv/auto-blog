from ninja import Router, Status

from api.auth import optional_auth
from apps.testimonials import services
from apps.testimonials.schemas import TestimonialDetailOut, TestimonialIn, TestimonialOut, TestimonialPatch

router = Router(tags=["Testimonials"])


# Sem paginação: a home exibe todos os depoimentos publicados.
@router.get("", response=list[TestimonialOut], auth=optional_auth)
def list_testimonials_endpoint(request):
    return services.list_testimonials_service(request.user)


@router.get("/{slug}", response=TestimonialDetailOut, auth=optional_auth)
def get_testimonial_endpoint(request, slug: str):
    return services.get_testimonial_service(request.user, slug)


@router.post("", response={201: TestimonialDetailOut})
def create_testimonial_endpoint(request, data: TestimonialIn):
    return Status(201, services.create_testimonial_service(request.auth, **data.model_dump()))


@router.patch("/{slug}", response=TestimonialDetailOut)
def update_testimonial_endpoint(request, slug: str, data: TestimonialPatch):
    return services.update_testimonial_service(request.auth, slug, **data.model_dump(exclude_unset=True))


@router.delete("/{slug}", response={204: None})
def delete_testimonial_endpoint(request, slug: str):
    services.delete_testimonial_service(request.auth, slug)
    return Status(204, None)
