from ninja import Router, Status

from apps.users import services
from apps.users.schemas import AdminUserOut, CreateUser, PasswordInput, ResetPasswordInput, UpdateUser, UserOut

router = Router(tags=["User"])


@router.post("/user", response={201: UserOut}, auth=None)
def create_user_endpoint(request, data: CreateUser):
    user = services.create_user_service(email=data.email, password=data.password, name=data.name)
    return Status(201, user)


@router.get("/me", response=AdminUserOut)
def me_endpoint(request):
    return request.auth


@router.patch("/me", response=AdminUserOut)
def update_me_endpoint(request, data: UpdateUser):
    return services.update_user_service(user=request.auth, **data.model_dump(exclude_unset=True))


@router.post("/me/password", response={204: None})
def change_password_endpoint(request, data: PasswordInput):
    services.set_password_service(request.auth, data.password)
    return Status(204, None)


@router.post("/password-reset", auth=None, response={204: None})
def reset_password_endpoint(request, data: ResetPasswordInput):
    services.reset_password_service(data.uid, data.token, data.password)
    return Status(204, None)
