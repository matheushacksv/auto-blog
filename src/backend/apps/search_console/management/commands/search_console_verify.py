"""Torna a service account proprietária da propriedade via Site Verification API.

Contorno para o bug do Search Console (2026) que responde "e-mail não encontrado" ao
adicionar service accounts novas em Usuários e permissões.

    python manage.py search_console_verify token    # mostra o registro TXT a criar no DNS
    python manage.py search_console_verify confirm  # verifica o domínio e adiciona a propriedade

Requer a "Site Verification API" e a "Google Search Console API" ativas no projeto do GCP.
"""

import json
from urllib.parse import quote

from django.core.management.base import BaseCommand, CommandError

from apps.search_console.models import SearchConsoleConfig
from core.crypto import decrypt

VERIFY_SCOPE = "https://www.googleapis.com/auth/siteverification"
WEBMASTERS_SCOPE = "https://www.googleapis.com/auth/webmasters"
VERIFY_API = "https://www.googleapis.com/siteVerification/v1"
SITES_API = "https://www.googleapis.com/webmasters/v3/sites/{site}"
TIMEOUT = 30


def _session(info, scope):
    from google.auth.transport.requests import AuthorizedSession
    from google.oauth2 import service_account

    return AuthorizedSession(service_account.Credentials.from_service_account_info(info, scopes=[scope]))


def _site(prop):
    if prop.startswith("sc-domain:"):
        return {"type": "INET_DOMAIN", "identifier": prop.removeprefix("sc-domain:")}, "DNS_TXT"
    return {"type": "SITE", "identifier": prop}, "META"


class Command(BaseCommand):
    help = "Verifica a propriedade do Search Console pela própria service account (token | confirm)."

    def add_arguments(self, parser):
        parser.add_argument("action", choices=["token", "confirm"])

    def handle(self, *args, action, **options):
        config = SearchConsoleConfig.objects.first()
        if not config or not config.encrypted_service_account or not config.property:
            raise CommandError("Configure o Search Console em Chaves de API antes.")
        info = json.loads(decrypt(config.encrypted_service_account))
        site, method = _site(config.property)
        session = _session(info, VERIFY_SCOPE)

        if action == "token":
            response = session.post(
                f"{VERIFY_API}/token", json={"site": site, "verificationMethod": method}, timeout=TIMEOUT
            )
            self._check(response, "gerar o token")
            token = response.json()["token"]
            if method == "DNS_TXT":
                self.stdout.write(f"Crie um registro TXT no DNS de {site['identifier']} (host @) com o valor:\n{token}")
            else:
                self.stdout.write(f"Adicione esta meta tag na página inicial:\n{token}")
            self.stdout.write(f"Service account: {config.client_email}")
            return

        response = session.post(
            f"{VERIFY_API}/webResource",
            params={"verificationMethod": method},
            json={"site": site},
            timeout=TIMEOUT,
        )
        self._check(response, "verificar o domínio (o TXT já propagou?)")
        self.stdout.write(f"Domínio verificado; {config.client_email} agora é proprietária.")

        sites = _session(info, WEBMASTERS_SCOPE)
        response = sites.put(SITES_API.format(site=quote(config.property, safe="")), timeout=TIMEOUT)
        self._check(response, "adicionar a propriedade ao Search Console da service account")
        self.stdout.write("Propriedade adicionada. Use 'Sincronizar agora' no admin.")

    def _check(self, response, what):
        if response.status_code >= 400:
            try:
                detail = response.json().get("error", {}).get("message", "")
            except ValueError:
                detail = response.text[:300]
            raise CommandError(f"Falha ao {what}: HTTP {response.status_code} {detail}")
