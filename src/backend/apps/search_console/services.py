import json
import logging
import re
from collections import defaultdict
from datetime import date, datetime, timedelta
from urllib.parse import urlparse

from django.conf import settings
from django.db import transaction
from django.db.models import Max
from django.utils import timezone

from apps.agents.models import MaintenanceRun
from apps.search_console.client import SearchConsoleError, SearchConsoleForbidden, get_search_console_client
from apps.search_console.models import PagePerformance, QueryPerformance, SearchConsoleConfig
from core.crypto import DecryptionError, decrypt, encrypt
from core.exceptions import InvalidData
from core.permissions import ensure_staff

logger = logging.getLogger(__name__)

BACKFILL_DAYS = 90
RESYNC_DAYS = 3  # o Search Console revisa os últimos dias
RETENTION_DAYS = 488  # ~16 meses
ROWS_PER_DAY = 5000
MAINTENANCE_NAME = "search_console_sync"
SYNC_INTERVAL = timedelta(days=1)
ERROR_RETRY = timedelta(hours=1)

SC_DOMAIN = re.compile(r"sc-domain:[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+", re.IGNORECASE)
FORBIDDEN_HELP = (
    "O Google recusou o acesso. No Search Console, abra Configurações → Usuários e permissões e adicione "
    "o e-mail {email} como usuário da propriedade."
)


# ---------- Configuração ----------


def get_config() -> SearchConsoleConfig:
    config, _ = SearchConsoleConfig.objects.get_or_create(pk=1)
    return config


def config_payload(config: SearchConsoleConfig) -> dict:
    """Formato público. Nunca inclui o JSON da service account."""
    return {
        "configured": config.is_configured(),
        "property": config.property,
        "client_email": config.client_email,
        "last_sync_at": config.last_sync_at,
        "last_error": config.last_error,
        "last_error_code": config.last_error_code,
    }


def get_config_service(user) -> dict:
    ensure_staff(user)
    return config_payload(SearchConsoleConfig.objects.filter(pk=1).first() or SearchConsoleConfig())


def _parse_service_account(raw) -> dict:
    invalid = InvalidData(
        "the service account must be a Google service account JSON key",
        code="invalid_service_account", field="service_account_json",
    )
    if isinstance(raw, str):
        try:
            raw = json.loads(raw)
        except ValueError:
            raise invalid from None
    if (
        not isinstance(raw, dict) or raw.get("type") != "service_account"
        or not isinstance(raw.get("client_email"), str) or not raw["client_email"].strip()
        or not isinstance(raw.get("private_key"), str) or not raw["private_key"].strip()
    ):
        raise invalid
    return raw


def _clean_property(value) -> str:
    value = (value or "").strip()
    if not (SC_DOMAIN.fullmatch(value) or _is_url_prefix(value)):
        raise InvalidData(
            "property must be sc-domain:example.com or a URL ending in /", code="invalid_property", field="property"
        )
    return value


def _is_url_prefix(value: str) -> bool:
    parsed = urlparse(value)
    return parsed.scheme in {"http", "https"} and bool(parsed.netloc) and value.endswith("/") and " " not in value


@transaction.atomic
def save_config_service(user, property: str, service_account_json=None) -> dict:
    ensure_staff(user)
    config = SearchConsoleConfig.objects.select_for_update().get_or_create(pk=1)[0]
    clean_property = _clean_property(property)
    if service_account_json is not None:
        info = _parse_service_account(service_account_json)
        config.encrypted_service_account = encrypt(json.dumps(info))
        config.client_email = info["client_email"].strip()[:300]
    elif not config.encrypted_service_account:
        raise InvalidData(
            "the service account JSON is required", code="invalid_service_account", field="service_account_json"
        )
    config.property = clean_property
    config.last_error = config.last_error_code = ""
    config.updated_by = user
    config.save()
    return config_payload(config)


@transaction.atomic
def delete_config_service(user) -> None:
    ensure_staff(user)
    SearchConsoleConfig.objects.filter(pk=1).delete()
    PagePerformance.objects.all().delete()
    QueryPerformance.objects.all().delete()
    MaintenanceRun.objects.filter(name=MAINTENANCE_NAME).delete()


def is_configured() -> bool:
    return SearchConsoleConfig.objects.filter(pk=1).exclude(property="").exclude(encrypted_service_account="").exists()


# ---------- Sincronização ----------


def _site_host(url: str) -> str:
    return urlparse(url).netloc.lower().removeprefix("www.")


def page_path(url: str) -> str | None:
    """`/artigos/slug` a partir da URL da página, ou None se ela não é do domínio do blog."""
    parsed = urlparse(url)
    if parsed.netloc.lower().removeprefix("www.") != _site_host(settings.BLOG_URL):
        return None
    path = parsed.path or "/"
    if len(path) > 1:
        path = path.rstrip("/") or "/"
    return path if len(path) <= 300 else None


def _merge(rows, key_of):
    """Soma linhas que caem na mesma chave (ex.: URLs com query string na mesma página)."""
    merged = {}
    for row in rows:
        key = key_of(row["keys"])
        if key is None:
            continue
        clicks, impressions = int(row.get("clicks", 0)), int(row.get("impressions", 0))
        position = float(row.get("position", 0))
        item = merged.setdefault(key, [0, 0, 0.0])
        item[0] += clicks
        item[1] += impressions
        item[2] += position * max(impressions, 1)
    return {
        key: (clicks, impressions, weighted / max(impressions, 1)) for key, (clicks, impressions, weighted) in merged.items()
    }


def _sync_day(client, info, site, day: date) -> None:
    pages = _merge(
        client.query(info, site, start=day, end=day, dimensions=["date", "page"], row_limit=ROWS_PER_DAY),
        lambda keys: (path,) if (path := page_path(keys[1])) else None,
    )
    queries = _merge(
        client.query(info, site, start=day, end=day, dimensions=["date", "query", "page"], row_limit=ROWS_PER_DAY),
        lambda keys: (keys[1][:300], path) if (path := page_path(keys[2])) else None,
    )
    with transaction.atomic():
        PagePerformance.objects.bulk_create(
            [
                PagePerformance(
                    date=day, path=path, clicks=clicks, impressions=impressions,
                    ctr=clicks / impressions if impressions else 0, position=position,
                )
                for (path,), (clicks, impressions, position) in pages.items()
            ],
            update_conflicts=True, unique_fields=["date", "path"],
            update_fields=["clicks", "impressions", "ctr", "position"],
        )
        QueryPerformance.objects.bulk_create(
            [
                QueryPerformance(
                    date=day, query=query, path=path, clicks=clicks, impressions=impressions, position=position
                )
                for (query, path), (clicks, impressions, position) in queries.items()
            ],
            update_conflicts=True, unique_fields=["date", "query", "path"],
            update_fields=["clicks", "impressions", "position"],
        )


def _sync_window(today: date) -> tuple[date, date]:
    end = today - timedelta(days=1)
    last = PagePerformance.objects.aggregate(last=Max("date"))["last"]
    start = last - timedelta(days=RESYNC_DAYS) if last else end - timedelta(days=BACKFILL_DAYS - 1)
    return min(start, end), end


def sync_search_console(now: datetime | None = None) -> SearchConsoleConfig:
    """Busca os dados no Search Console. Erros ficam em `last_error`; nunca propaga falha do Google."""
    now = now or timezone.now()
    config = get_config()
    if not config.is_configured():
        raise InvalidData("Search Console is not configured", code="search_console_not_configured")
    today = timezone.localdate(now)
    try:
        info = json.loads(decrypt(config.encrypted_service_account))
        client = get_search_console_client()
        start, end = _sync_window(today)
        day = start
        while day <= end:
            _sync_day(client, info, config.property, day)
            day += timedelta(days=1)
        cutoff = today - timedelta(days=RETENTION_DAYS)
        PagePerformance.objects.filter(date__lt=cutoff).delete()
        QueryPerformance.objects.filter(date__lt=cutoff).delete()
        config.last_sync_at, config.last_error, config.last_error_code = now, "", ""
    except SearchConsoleForbidden as exc:
        config.last_error_code = exc.code
        config.last_error = FORBIDDEN_HELP.format(email=config.client_email)
    except SearchConsoleError as exc:
        config.last_error_code, config.last_error = exc.code, str(exc)[:1000]
    except (DecryptionError, ValueError):
        config.last_error_code = "credential_unreadable"
        config.last_error = "Não foi possível ler a service account salva. Envie o JSON de novo."
    except Exception:
        logger.exception("search console sync failed")
        config.last_error_code, config.last_error = "sync_failed", "Falha inesperada na sincronização."
    config.save(update_fields=["last_sync_at", "last_error", "last_error_code", "updated_at"])
    return config


def sync_service(user) -> dict:
    ensure_staff(user)
    config = sync_search_console()
    if config.last_error_code == "search_console_forbidden":
        raise InvalidData(config.last_error, code="search_console_forbidden")
    return config_payload(config)


def run_scheduled_sync(now: datetime | None = None) -> bool:
    """Sincroniza no máximo uma vez por dia (MaintenanceRun). Com erro, tenta de novo em 1 hora."""
    now = now or timezone.now()
    if not is_configured():
        return False
    state = MaintenanceRun.objects.filter(name=MAINTENANCE_NAME).first()
    if state is not None and now - state.last_run_at < SYNC_INTERVAL:
        return False
    config = sync_search_console(now)
    last_run_at = now - (SYNC_INTERVAL - ERROR_RETRY) if config.last_error_code else now
    MaintenanceRun.objects.update_or_create(name=MAINTENANCE_NAME, defaults={"last_run_at": last_run_at})
    return True
