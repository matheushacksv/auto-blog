from ninja import Router, Status

from apps.credentials import services
from apps.credentials.schemas import CredentialIn, CredentialOut, ProviderName

router = Router(tags=["Credentials"])


@router.get("/credentials", response=list[CredentialOut])
def list_credentials_endpoint(request):
    return services.list_credentials_service(request.auth)


@router.post("/credentials", response={200: CredentialOut, 201: CredentialOut})
def save_credential_endpoint(request, data: CredentialIn):
    """Cria ou substitui a API key do provedor. A chave nunca é devolvida, só `key_hint`."""
    credential, created = services.save_credential_service(request.auth, data.provider, data.api_key)
    return Status(201 if created else 200, credential)


@router.delete("/credentials/{provider}", response={204: None})
def delete_credential_endpoint(request, provider: ProviderName):
    services.delete_credential_service(request.auth, provider)
    return Status(204, None)
