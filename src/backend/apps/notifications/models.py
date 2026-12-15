from django.conf import settings
from django.db import models
from django.utils import timezone


class Notification(models.Model):
    class Kind(models.TextChoices):
        BREAKER_TRIPPED = "breaker_tripped", "Disjuntor armado"
        APPROVAL_WAITING = "approval_waiting", "Aguardando aprovação"
        REFRESH_PENDING = "refresh_pending", "Atualização pendente"
        RUN_FAILED = "run_failed", "Falha na execução"

    class Level(models.TextChoices):
        INFO = "info", "Informação"
        WARNING = "warning", "Aviso"
        ERROR = "error", "Erro"

    kind = models.CharField(max_length=24, choices=Kind)
    level = models.CharField(max_length=10, choices=Level, default=Level.WARNING)
    title = models.CharField(max_length=255)
    body = models.TextField()
    link = models.CharField(max_length=500)
    dedupe_key = models.CharField(max_length=255, null=True, blank=True)
    created_at = models.DateTimeField(default=timezone.now)
    resolved_at = models.DateTimeField(null=True, blank=True, db_index=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(
                fields=["dedupe_key"], condition=models.Q(resolved_at__isnull=True), name="unique_active_notification",
            ),
        ]


class NotificationRead(models.Model):
    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE)
    notification = models.ForeignKey(Notification, on_delete=models.CASCADE, related_name="reads")
    read_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=["user", "notification"], name="unique_notification_read"),
        ]
