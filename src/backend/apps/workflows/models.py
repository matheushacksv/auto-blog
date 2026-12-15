from django.conf import settings
from django.core.validators import RegexValidator
from django.db import models
from django.db.models.functions import Lower

from apps.agents.models import GenerationJob


class StepKind(models.TextChoices):
    RESEARCH = "research", "Pesquisa"
    DRAFT = "draft", "Rascunho"
    REWRITE = "rewrite", "Reescrita"
    IMAGE = "image", "Capa"
    REVIEW = "review", "Revisão"
    APPROVAL = "approval", "Aprovação manual"
    PUBLISH = "publish", "Publicação"


class Workflow(models.Model):
    class PersonaMode(models.TextChoices):
        NONE = "none", "Sem persona"
        FIXED = "fixed", "Fixa"
        RANDOM = "random", "Aleatória"

    class Mode(models.TextChoices):
        NEW = "new", "Criar artigos novos"
        REFRESH = "refresh", "Atualizar artigos existentes"

    name = models.CharField(max_length=100)
    description = models.CharField(max_length=300, blank=True)
    mode = models.CharField(max_length=10, choices=Mode, default=Mode.NEW)
    is_active = models.BooleanField(default=True)
    topics = models.JSONField(default=list, blank=True)
    category = models.ForeignKey("articles.Category", on_delete=models.SET_NULL, null=True, blank=True)
    persona_mode = models.CharField(max_length=10, choices=PersonaMode, default=PersonaMode.NONE)
    persona = models.ForeignKey("personas.Persona", on_delete=models.SET_NULL, null=True, blank=True)
    persona_category = models.ForeignKey(
        "articles.Category", on_delete=models.SET_NULL, null=True, blank=True, related_name="+"
    )
    default_tags = models.JSONField(default=list, blank=True)
    cron_expression = models.CharField(max_length=100, blank=True)
    next_run_at = models.DateTimeField(null=True, blank=True)
    consecutive_failures = models.PositiveIntegerField(default=0)
    paused_at = models.DateTimeField(null=True, blank=True)
    paused_reason = models.CharField(max_length=255, blank=True)
    paused_link = models.CharField(max_length=200, blank=True, default="")
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, blank=True, related_name="+"
    )
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["name", "pk"]
        constraints = [models.UniqueConstraint(Lower("name"), name="unique_workflow_name_ci")]
        indexes = [models.Index(fields=["is_active", "next_run_at"])]


class WorkflowStep(models.Model):
    workflow = models.ForeignKey(Workflow, on_delete=models.CASCADE, related_name="steps")
    key = models.CharField(max_length=40, validators=[RegexValidator(r"^[a-z][a-z0-9_]{0,39}\Z")])
    name = models.CharField(max_length=100)
    kind = models.CharField(max_length=10, choices=StepKind)
    agent = models.ForeignKey("agents.WritingAgent", on_delete=models.SET_NULL, null=True, blank=True)
    instructions = models.TextField(blank=True)
    config = models.JSONField(default=dict, blank=True)
    transitions = models.JSONField(default=list, blank=True)
    position = models.PositiveSmallIntegerField()

    class Meta:
        ordering = ["position", "pk"]
        constraints = [models.UniqueConstraint(fields=["workflow", "key"], name="unique_workflow_step_key")]


class WorkflowRun(models.Model):
    class Outcome(models.TextChoices):
        PUBLISHED = "published", "Publicado"
        SCHEDULED = "scheduled", "Agendado"
        REVIEW = "review", "Revisão"
        DRAFT = "draft", "Rascunho"
        NOTHING_TO_REFRESH = "nothing_to_refresh", "Nada para atualizar"

    workflow = models.ForeignKey(Workflow, on_delete=models.CASCADE, related_name="runs")
    trigger = models.CharField(max_length=10, choices=GenerationJob.Trigger, default=GenerationJob.Trigger.MANUAL)
    topic = models.CharField(max_length=300, blank=True)
    scheduled_for = models.DateTimeField()
    status = models.CharField(max_length=10, choices=GenerationJob.Status, default=GenerationJob.Status.PENDING)
    outcome = models.CharField(max_length=20, choices=Outcome, null=True, blank=True)
    current_step = models.CharField(max_length=40, null=True, blank=True)
    context = models.JSONField(default=dict, blank=True)
    workflow_steps = models.JSONField(default=list)
    workflow_defaults = models.JSONField(default=dict)
    article = models.ForeignKey("articles.Article", on_delete=models.SET_NULL, null=True, blank=True)
    target_article = models.ForeignKey(
        "articles.Article", on_delete=models.SET_NULL, null=True, blank=True, related_name="refresh_runs"
    )
    error = models.TextField(blank=True)
    error_code = models.CharField(max_length=60, blank=True)
    input_tokens = models.PositiveIntegerField(default=0)
    output_tokens = models.PositiveIntegerField(default=0)
    started_at = models.DateTimeField(null=True, blank=True)
    finished_at = models.DateTimeField(null=True, blank=True)
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, blank=True, related_name="+"
    )
    created_at = models.DateTimeField(auto_now_add=True)
    step_started_at = models.DateTimeField(null=True, blank=True)
    retry_at = models.DateTimeField(null=True, blank=True)
    attempts = models.PositiveSmallIntegerField(default=0)

    class Meta:
        ordering = ["-created_at", "-pk"]
        indexes = [models.Index(fields=["status", "scheduled_for"])]


class WorkflowStepRun(models.Model):
    class Status(models.TextChoices):
        RUNNING = "running", "Executando"
        SUCCEEDED = "succeeded", "Concluída"
        FAILED = "failed", "Falhou"
        SKIPPED = "skipped", "Pulada"
        WAITING = "waiting", "Aguardando aprovação"

    run = models.ForeignKey(WorkflowRun, on_delete=models.CASCADE, related_name="steps")
    step_key = models.CharField(max_length=40)
    step_name = models.CharField(max_length=100)
    kind = models.CharField(max_length=10, choices=StepKind)
    iteration = models.PositiveSmallIntegerField()
    status = models.CharField(max_length=10, choices=Status, default=Status.RUNNING)
    summary = models.CharField(max_length=300, blank=True)
    output = models.JSONField(default=dict, blank=True)
    input_tokens = models.PositiveIntegerField(default=0)
    output_tokens = models.PositiveIntegerField(default=0)
    model_used = models.CharField(max_length=100, blank=True)
    started_at = models.DateTimeField()
    finished_at = models.DateTimeField(null=True, blank=True)
    error = models.TextField(blank=True)

    class Meta:
        ordering = ["started_at", "pk"]
