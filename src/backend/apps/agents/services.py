import logging
from datetime import datetime, timedelta

from django.conf import settings
from django.contrib.auth import get_user_model
from django.db import IntegrityError, transaction
from django.db.models import Q, QuerySet
from django.utils import timezone
from pydantic import ValidationError

from apps.agents import breaker
from apps.agents.catalog import catalog, default_model, is_valid_model
from apps.agents.experience import experience_material
from apps.agents.knowledge import apply_documents, prepare_documents, retrieve
from apps.agents.models import GenerationJob, MaintenanceRun, SourceRule, WritingAgent
from apps.agents.scheduling import next_run, scheduled_next_run
from apps.agents.seo import normalize_generated_article
from apps.agents.slop import detect_slop
from apps.agents.sources import filter_sources, source_policy
from apps.agents.writer import ArticleWriter, NoCreditError, WriterError, WriterResult, WritingBrief, get_writer
from apps.articles.embeddings import enabled as embeddings_enabled, index_embeddings
from apps.articles.models import Article, Category
from apps.articles.schemas import ArticleIn
from apps.articles.services import create_article_service, internal_link_candidates
from apps.credentials.services import get_api_key, has_credential
from apps.notifications.services import clean_notifications
from apps.search_console.analytics import topic_opportunities
from core.exceptions import Conflict, InvalidData, NotFound, ServiceError
from core.permissions import ensure_staff
from core.text import make_excerpt

logger = logging.getLogger(__name__)

AVOID_TITLES_LIMIT = 30


# ---------- Agentes (API) ----------


def _agents_for(user) -> QuerySet[WritingAgent]:
    ensure_staff(user)
    return WritingAgent.objects.select_related("category", "created_by")


def list_agents_service(user) -> QuerySet[WritingAgent]:
    return _agents_for(user).prefetch_related("documents")


def get_agent_service(user, agent_id: int, *, lock=False) -> WritingAgent:
    agents = _agents_for(user)
    if lock:
        agents = agents.select_for_update(of=("self",))
    agent = agents.filter(pk=agent_id).first()
    if agent is None:
        raise NotFound("agent not found", code="agent_not_found")
    return agent


def _resolve_category(category_id: int | None) -> Category | None:
    if category_id is None:
        return None
    category = Category.objects.filter(pk=category_id).first()
    if category is None:
        raise InvalidData("category does not exist", code="category_not_found", field="category_id")
    return category


def _save_agent(agent: WritingAgent) -> None:
    try:
        with transaction.atomic():
            agent.save()
    except IntegrityError as exc:
        if getattr(getattr(exc.__cause__, "diag", None), "constraint_name", None) == "unique_agent_name_ci":
            raise Conflict("agent with this name already exists", code="name_conflict", field="name") from exc
        raise


def create_agent_service(user, **data) -> WritingAgent:
    ensure_staff(user)
    agent = WritingAgent(created_by=user, category=_resolve_category(data.pop("category_id", None)), **data)
    agent.next_run_at = scheduled_next_run(agent)
    _save_agent(agent)
    return agent


@transaction.atomic
def resume_agent_service(user, agent_id):
    return breaker.resume(get_agent_service(user, agent_id, lock=True))


@transaction.atomic
def update_agent_service(user, agent_id: int, /, **data) -> WritingAgent:
    agent = get_agent_service(user, agent_id, lock=True)
    if "category_id" in data:
        agent.category = _resolve_category(data.pop("category_id"))
    for field, value in data.items():
        setattr(agent, field, value)
    if agent.cron_expression and not agent.topics and not agent.flow_only:
        raise InvalidData(
            "recurring agents (cron_expression) need at least one topic",
            code="recurring_needs_topics",
            field="cron_expression",
        )
    if "provider" in data and "model" not in data and not is_valid_model(agent.provider, agent.model):
        agent.model = default_model(agent.provider)  # trocou de provedor sem dizer o modelo
    if not is_valid_model(agent.provider, agent.model):
        raise InvalidData(
            f"model '{agent.model}' is not a valid {agent.provider} model id", code="invalid_model", field="model"
        )
    if {"cron_expression", "is_active", "flow_only"} & data.keys():
        agent.next_run_at = scheduled_next_run(agent)
    _save_agent(agent)
    return agent


def save_with_documents(user, data, files, agent_id=None, remove_ids=()):
    ensure_staff(user)
    additions = prepare_documents(files)
    with transaction.atomic():
        if agent_id is None:
            agent = create_agent_service(user, **data)
        else:
            WritingAgent.objects.select_for_update().filter(pk=agent_id).first()
            agent = update_agent_service(user, agent_id, **data)
        apply_documents(agent, additions, remove_ids)
    return agent


def list_providers_service(user) -> list[dict]:
    ensure_staff(user)
    return [{**item, "has_credential": has_credential(item["provider"])} for item in catalog()]


def delete_agent_service(user, agent_id: int) -> None:
    get_agent_service(user, agent_id).delete()


# ---------- Jobs (API) ----------


def _jobs_for(user) -> QuerySet[GenerationJob]:
    ensure_staff(user)
    return GenerationJob.objects.select_related("agent", "article", "created_by")


def list_jobs_service(user, status: str | None = None, agent_id: int | None = None) -> QuerySet[GenerationJob]:
    qs = _jobs_for(user)
    if status:
        qs = qs.filter(status=status)
    if agent_id:
        qs = qs.filter(agent_id=agent_id)
    return qs


def get_job_service(user, job_id: int) -> GenerationJob:
    job = _jobs_for(user).filter(pk=job_id).first()
    if job is None:
        raise NotFound("job not found", code="job_not_found")
    return job


def create_job_service(
    user, agent_id: int, topic: str = "", scheduled_for: datetime | None = None, publish_at: datetime | None = None
) -> GenerationJob:
    agent = get_agent_service(user, agent_id)
    if not agent.is_active:
        raise InvalidData("agent is inactive", code="agent_inactive")
    if agent.flow_only:
        raise InvalidData("agent is restricted to workflows", code="agent_flow_only")
    if publish_at and agent.publish_mode != WritingAgent.PublishMode.PUBLISH:
        raise InvalidData(
            "publish_at requires an agent with publish_mode 'publish'",
            code="publish_at_requires_publish_mode",
            field="publish_at",
        )
    if not topic and not agent.topics:
        raise InvalidData("topic is required when the agent has no topics", code="topic_required", field="topic")
    if not has_credential(agent.provider):
        raise InvalidData(
            f"no API key configured for provider '{agent.provider}'", code="credential_missing", field="provider"
        )
    return GenerationJob.objects.create(
        agent=agent,
        created_by=user,
        topic=topic,
        trigger=GenerationJob.Trigger.SCHEDULED if scheduled_for else GenerationJob.Trigger.MANUAL,
        scheduled_for=scheduled_for or timezone.now(),
        publish_at=publish_at,
    )


@transaction.atomic
def cancel_job_service(user, job_id: int) -> GenerationJob:
    job = get_job_service(user, job_id)
    job = GenerationJob.objects.select_for_update().get(pk=job.pk)
    if job.status != GenerationJob.Status.PENDING:
        raise Conflict(f"only pending jobs can be cancelled (job is {job.status})", code="job_not_cancellable")
    job.status = GenerationJob.Status.CANCELLED
    job.finished_at = timezone.now()
    job.save(update_fields=["status", "finished_at"])
    return get_job_service(user, job.pk)


@transaction.atomic
def retry_job_service(user, job_id: int) -> GenerationJob:
    job = get_job_service(user, job_id)
    job = GenerationJob.objects.select_for_update().get(pk=job.pk)
    if job.status not in {GenerationJob.Status.FAILED, GenerationJob.Status.CANCELLED}:
        raise Conflict(f"only failed or cancelled jobs can be retried (job is {job.status})", code="job_not_retryable")
    if job.agent.flow_only:
        raise InvalidData("agent is restricted to workflows", code="agent_flow_only")
    now = timezone.now()
    if job.publish_at and job.publish_at < now:
        job.publish_at = None
    job.status = GenerationJob.Status.PENDING
    # um job futuro cancelado continua agendado; os demais rodam já
    job.scheduled_for = max(job.scheduled_for, now)
    job.attempts = 0
    job.error = ""
    job.started_at = job.finished_at = None
    job.save()
    return get_job_service(user, job.pk)


# ---------- Worker ----------


def enqueue_recurring_jobs(now: datetime | None = None) -> int:
    """Cria um job para cada agente recorrente vencido e avança o próximo horário.

    Execuções perdidas (worker parado) viram um único job: não há "rajada" de recuperação.
    """
    now = now or timezone.now()
    created = 0
    with transaction.atomic():
        due = (
            WritingAgent.objects.select_for_update(skip_locked=True)
            .filter(is_active=True, flow_only=False, paused_at__isnull=True, next_run_at__lte=now)
            .exclude(cron_expression="")
        )
        for agent in due:
            GenerationJob.objects.create(
                agent=agent, trigger=GenerationJob.Trigger.RECURRING, scheduled_for=agent.next_run_at
            )
            agent.next_run_at = next_run(agent.cron_expression, after=now)
            agent.save(update_fields=["next_run_at"])
            created += 1
    return created


def recover_stale_jobs(now: datetime | None = None) -> int:
    """Jobs presos em 'running' (worker morreu) voltam para a fila ou falham."""
    now = now or timezone.now()
    limit = now - timedelta(minutes=settings.AGENTS_JOB_STALE_MINUTES)
    recovered = 0
    with transaction.atomic():
        stale = GenerationJob.objects.select_for_update(skip_locked=True).filter(
            status=GenerationJob.Status.RUNNING, started_at__lt=limit
        )
        for job in stale:
            if job.attempts >= settings.AGENTS_JOB_MAX_ATTEMPTS:
                job.status, job.finished_at = GenerationJob.Status.FAILED, now
                breaker.record_failure(
                    WritingAgent, job.agent_id, "worker_stopped", link=f"/admin/execucoes?job={job.pk}"
                )
            else:
                job.status, job.scheduled_for = GenerationJob.Status.PENDING, now
            job.error = "worker stopped while the job was running"
            job.save()
            recovered += 1
    return recovered


def claim_next_job(now: datetime | None = None) -> GenerationJob | None:
    now = now or timezone.now()
    with transaction.atomic():
        job = (
            GenerationJob.objects.select_for_update(skip_locked=True, of=("self",))
            .filter(status=GenerationJob.Status.PENDING, scheduled_for__lte=now, agent__is_active=True, agent__flow_only=False)
            .order_by("scheduled_for", "pk")
            .first()
        )
        if job is None:
            return None
        job.status = GenerationJob.Status.RUNNING
        job.started_at = now
        job.attempts += 1
        job.save(update_fields=["status", "started_at", "attempts"])
    return job


def build_brief(job: GenerationJob) -> WritingBrief:
    agent = job.agent
    same_line = Q(agent=agent) | Q(category_id=agent.category_id) if agent.category_id else Q(agent=agent)
    avoid = list(
        Article.objects.filter(same_line).order_by("-created_at").values_list("title", flat=True)[:AVOID_TITLES_LIMIT]
    )
    topic = job.topic or " ".join(agent.topics)
    return WritingBrief(
        agent_name=agent.name,
        instructions=agent.instructions,
        language=agent.language,
        provider=agent.provider,
        model=agent.model,
        api_key=get_api_key(agent.provider),
        effort=agent.effort,
        target_words=agent.target_words,
        use_web_search=agent.use_web_search,
        topic=job.topic or None,
        references=retrieve(agent.pk, topic),
        topics=list(agent.topics),
        category=agent.category.name if agent.category else None,
        avoid_titles=avoid,
        internal_links=internal_link_candidates(topic=topic),
        topic_opportunities=[] if job.topic else topic_opportunities(),
        experience=experience_material(topic, agent.pk),
    )


def generated_article_author(*candidates):
    for user in candidates:
        if user and user.is_active and user.is_staff:
            return user
    staff = get_user_model().objects.filter(is_active=True, is_staff=True).order_by("pk").first()
    if staff is None:
        raise InvalidData("no active staff author available", code="staff_required")
    return staff


def _save_generated_article(job: GenerationJob, result: WriterResult) -> Article:
    agent = job.agent
    generated = normalize_generated_article(result.article)
    hits = detect_slop(f"{generated.content}\n{generated.title}\n{generated.excerpt}")
    if hits:
        # GenerationJob não tem campo JSON de metadados; não criar migração só para isso.
        logger.info(
            "job %s slop: %s ocorrências (%s)",
            job.pk,
            sum(hit["count"] for hit in hits),
            ", ".join(f"{hit['phrase']} ({hit['count']}×)" for hit in hits),
        )
    publish = agent.publish_mode == WritingAgent.PublishMode.PUBLISH
    # Reaproveita o schema da API: mesmas normalizações/limites de um artigo escrito por humano.
    data = ArticleIn(
        title=generated.title[:200],
        content=generated.content,
        excerpt=make_excerpt(generated.excerpt, 300),
        meta_description=make_excerpt(generated.meta_description, 160),
        category_id=agent.category_id,
        tags=(list(agent.default_tags) + list(generated.tags))[:10],
        status="published" if publish else "review",
        origin="ai",
        published_at=job.publish_at if publish else None,
    )
    author = generated_article_author(job.created_by, agent.created_by)
    article = create_article_service(author, version_source="ai_job", **data.model_dump())
    article.agent = agent
    article.sources = filter_sources(result.sources, source_policy())
    article.save(update_fields=["agent", "sources"])
    return article


@transaction.atomic
def _fail(job: GenerationJob, message: str, code="job_failed") -> None:
    job.status = GenerationJob.Status.FAILED
    job.error = message[:5000]
    job.finished_at = timezone.now()
    job.save()
    breaker.record_failure(WritingAgent, job.agent_id, code, link=f"/admin/execucoes?job={job.pk}")


def execute_job(job: GenerationJob, writer: ArticleWriter | None = None) -> GenerationJob:
    """Executa um job já reivindicado (status running). Nunca propaga exceção ao worker."""
    try:
        brief = build_brief(job)
    except ServiceError as exc:  # ex.: removeram a API key depois de agendar
        _fail(job, str(exc.detail), exc.code or "job_failed")
        return job
    try:
        writer = writer or get_writer()
        result = writer.write(brief)
        with transaction.atomic():
            article = _save_generated_article(job, result)
            job.status = GenerationJob.Status.SUCCEEDED
            job.article = article
            job.input_tokens, job.output_tokens = result.input_tokens, result.output_tokens
            job.model_used = result.model
            job.error = ""
            job.finished_at = timezone.now()
            job.save()
            breaker.record_success(WritingAgent, job.agent_id)
            breaker.resolve_no_credit(brief.provider)
    except NoCreditError as exc:
        _fail(job, str(exc), "no_credit")
        breaker.notify_no_credit(exc.provider, f"/admin/execucoes?job={job.pk}")
    except WriterError as exc:
        if exc.retryable and job.attempts < settings.AGENTS_JOB_MAX_ATTEMPTS:
            job.status = GenerationJob.Status.PENDING
            job.scheduled_for = timezone.now() + timedelta(minutes=2**job.attempts)
            job.error = str(exc)[:5000]
            job.save()
        else:
            _fail(job, str(exc))
    except (ServiceError, ValidationError) as exc:
        code = getattr(exc, "code", None) or "job_failed"
        _fail(job, f"could not save generated article: {exc}", code)
    except Exception as exc:  # noqa: BLE001 - o worker precisa sobreviver a qualquer erro
        logger.exception("job %s crashed", job.pk)
        _fail(job, f"unexpected error: {exc!r}")
    return job


MAINTENANCE_NAME = "flushexpiredtokens"
MAINTENANCE_INTERVAL = timedelta(days=1)


@transaction.atomic
def run_daily_maintenance(now: datetime | None = None) -> int:
    """Equivalente ao flushexpiredtokens, executado no máximo uma vez por dia."""
    from ninja_jwt.token_blacklist.models import OutstandingToken

    now = now or timezone.now()
    state = MaintenanceRun.objects.select_for_update().filter(name=MAINTENANCE_NAME).first()
    if state is not None and now - state.last_run_at < MAINTENANCE_INTERVAL:
        return 0
    clean_notifications(now)
    deleted, _ = OutstandingToken.objects.filter(expires_at__lte=now).delete()
    if state is None:
        MaintenanceRun.objects.create(name=MAINTENANCE_NAME, last_run_at=now)
    else:
        state.last_run_at = now
        state.save(update_fields=["last_run_at"])
    return deleted


EMBEDDING_MAINTENANCE_NAME = "indexembeddings"
EMBEDDING_MAINTENANCE_INTERVAL = timedelta(minutes=1)


@transaction.atomic
def run_embedding_maintenance(now: datetime | None = None) -> int:
    """Indexação opcional em lote, limitada a uma execução por minuto."""
    now = now or timezone.now()
    if not embeddings_enabled():
        return 0
    state = MaintenanceRun.objects.select_for_update().filter(name=EMBEDDING_MAINTENANCE_NAME).first()
    if state is not None and now - state.last_run_at < EMBEDDING_MAINTENANCE_INTERVAL:
        return 0
    try:
        indexed = index_embeddings(batch=20)
    except Exception:  # uma falha externa não pode interromper jobs e fluxos
        logger.exception("embedding maintenance failed")
        indexed = 0
    if state is None:
        MaintenanceRun.objects.create(name=EMBEDDING_MAINTENANCE_NAME, last_run_at=now)
    else:
        state.last_run_at = now
        state.save(update_fields=["last_run_at"])
    return indexed


def run_worker_tick(writer: ArticleWriter | None = None, now: datetime | None = None) -> int:
    """Uma passada do worker: manutenção, embeddings, recupera presos e executa vencidos."""
    now = now or timezone.now()
    run_daily_maintenance(now)
    run_embedding_maintenance(now)
    recover_stale_jobs(now)
    enqueue_recurring_jobs(now)
    processed = 0
    while (job := claim_next_job(now)) is not None:
        execute_job(job, writer)
        processed += 1
    return processed


def list_sources_service(user):
    ensure_staff(user)
    return SourceRule.objects.all()


def _locked_source(source_id):
    try:
        return SourceRule.objects.select_for_update().get(pk=source_id)
    except SourceRule.DoesNotExist as exc:
        raise NotFound("source not found", code="source_not_found") from exc


@transaction.atomic
def save_source_service(user, source_id=None, **data):
    ensure_staff(user)
    source = _locked_source(source_id) if source_id is not None else SourceRule()
    for key, value in data.items():
        setattr(source, key, value)
    try:
        source.save()
    except IntegrityError as exc:
        if exc.__cause__.diag.constraint_name != "unique_source_name":
            raise
        raise ServiceError("source name already exists", code="name_conflict", field="name") from exc
    return source


@transaction.atomic
def delete_source_service(user, source_id):
    ensure_staff(user)
    _locked_source(source_id).delete()
