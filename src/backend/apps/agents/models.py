from django.conf import settings
from django.contrib.postgres.indexes import GinIndex
from django.contrib.postgres.search import SearchVector
from django.db import models
from django.db.models.functions import Lower

from apps.credentials.models import Provider


class AgentDocument(models.Model):
    agent = models.ForeignKey("WritingAgent", on_delete=models.CASCADE, related_name="documents")
    name = models.CharField(max_length=255)
    size = models.PositiveIntegerField()
    digest = models.CharField(max_length=64)

    class Meta:
        ordering = ["id"]
        constraints = [models.UniqueConstraint(fields=["agent", "digest"], name="unique_agent_document")]


class DocumentChunk(models.Model):
    document = models.ForeignKey(AgentDocument, on_delete=models.CASCADE, related_name="chunks")
    text = models.TextField()

    class Meta:
        indexes = [GinIndex(SearchVector("text", config="portuguese"), name="agent_chunk_search")]


class WritingAgent(models.Model):
    class Effort(models.TextChoices):
        LOW = "low", "Baixo"
        MEDIUM = "medium", "Médio"
        HIGH = "high", "Alto"
        XHIGH = "xhigh", "Muito alto"

    class PublishMode(models.TextChoices):
        REVIEW = "review", "Enviar para revisão"
        PUBLISH = "publish", "Publicar automaticamente"

    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, blank=True, related_name="writing_agents"
    )
    name = models.CharField(max_length=100)
    description = models.CharField(max_length=300, blank=True)

    # Como o agente escreve
    instructions = models.TextField(help_text="Persona, estilo e regras editoriais do agente")
    language = models.CharField(max_length=16, default="pt-BR")
    topics = models.JSONField(default=list, blank=True, help_text="Temas que o agente cobre")
    category = models.ForeignKey(
        "articles.Category", on_delete=models.SET_NULL, null=True, blank=True, related_name="agents"
    )
    default_tags = models.JSONField(default=list, blank=True)
    target_words = models.PositiveIntegerField(default=1200)

    # Como o agente roda
    provider = models.CharField(max_length=20, choices=Provider, default=Provider.ANTHROPIC)
    model = models.CharField(max_length=100, default="claude-opus-5-5", help_text="Id do modelo no provedor")
    effort = models.CharField(max_length=8, choices=Effort, default=Effort.HIGH)
    use_web_search = models.BooleanField(default=True)
    publish_mode = models.CharField(max_length=8, choices=PublishMode, default=PublishMode.REVIEW)
    flow_only = models.BooleanField(default=False, db_default=False)

    # Recorrência (cron no fuso settings.TIME_ZONE); vazio = só execuções manuais/agendadas
    cron_expression = models.CharField(max_length=100, blank=True)
    next_run_at = models.DateTimeField(null=True, blank=True)
    consecutive_failures = models.PositiveIntegerField(default=0)
    paused_at = models.DateTimeField(null=True, blank=True)
    paused_reason = models.CharField(max_length=255, blank=True)
    paused_link = models.CharField(max_length=200, blank=True, default="")
    is_active = models.BooleanField(default=True)

    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["name"]
        constraints = [
            models.UniqueConstraint(Lower("name"), name="unique_agent_name_ci"),
        ]
        indexes = [models.Index(fields=["is_active", "next_run_at"])]

    def __str__(self):
        return self.name


class GenerationJob(models.Model):
    class Status(models.TextChoices):
        PENDING = "pending", "Pendente"
        RUNNING = "running", "Executando"
        SUCCEEDED = "succeeded", "Concluído"
        FAILED = "failed", "Falhou"
        CANCELLED = "cancelled", "Cancelado"
        WAITING = "waiting", "Aguardando aprovação"

    class Trigger(models.TextChoices):
        MANUAL = "manual", "Manual"
        SCHEDULED = "scheduled", "Agendado"
        RECURRING = "recurring", "Recorrente"

    agent = models.ForeignKey(WritingAgent, on_delete=models.CASCADE, related_name="jobs")
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, blank=True, related_name="+"
    )
    trigger = models.CharField(max_length=10, choices=Trigger, default=Trigger.MANUAL)

    topic = models.CharField(max_length=300, blank=True, help_text="Vazio = o agente escolhe entre seus temas")
    scheduled_for = models.DateTimeField(help_text="Quando o agente deve escrever")
    publish_at = models.DateTimeField(null=True, blank=True, help_text="Publicação agendada do artigo gerado")

    status = models.CharField(max_length=10, choices=Status, default=Status.PENDING)
    attempts = models.PositiveSmallIntegerField(default=0)
    error = models.TextField(blank=True)
    article = models.OneToOneField(
        "articles.Article", on_delete=models.SET_NULL, null=True, blank=True, related_name="generation_job"
    )

    input_tokens = models.PositiveIntegerField(default=0)
    output_tokens = models.PositiveIntegerField(default=0)
    model_used = models.CharField(max_length=60, blank=True)

    started_at = models.DateTimeField(null=True, blank=True)
    finished_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-scheduled_for"]
        indexes = [models.Index(fields=["status", "scheduled_for"])]

    def __str__(self):
        return f"{self.agent} @ {self.scheduled_for:%Y-%m-%d %H:%M} ({self.status})"


class MaintenanceRun(models.Model):
    """Última execução de uma tarefa periódica do worker (ex.: limpeza de tokens)."""

    name = models.CharField(max_length=50, unique=True)
    last_run_at = models.DateTimeField()


class SourceRule(models.Model):
    name = models.CharField(max_length=100)
    domains = models.JSONField(default=list)
    aliases = models.JSONField(default=list, blank=True)
    is_active = models.BooleanField(default=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["id"]
        constraints = [models.UniqueConstraint(Lower("name"), name="unique_source_name")]
