from django.conf import settings
from django.db import models


class SearchConsoleConfig(models.Model):
    """Singleton (pk=1) com a propriedade do Search Console e a service account, criptografada."""

    property = models.CharField(max_length=300, blank=True)
    encrypted_service_account = models.TextField(blank=True)
    client_email = models.CharField(max_length=300, blank=True)
    last_sync_at = models.DateTimeField(null=True, blank=True)
    last_error = models.TextField(blank=True)
    last_error_code = models.CharField(max_length=60, blank=True)
    updated_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, blank=True, related_name="+"
    )
    updated_at = models.DateTimeField(auto_now=True)

    def is_configured(self) -> bool:
        return bool(self.property and self.encrypted_service_account)


class PagePerformance(models.Model):
    date = models.DateField()
    path = models.CharField(max_length=300)
    clicks = models.IntegerField(default=0)
    impressions = models.IntegerField(default=0)
    ctr = models.FloatField(default=0)
    position = models.FloatField(default=0)

    class Meta:
        constraints = [models.UniqueConstraint(fields=["date", "path"], name="unique_page_performance")]
        indexes = [models.Index(fields=["path", "date"])]


class QueryPerformance(models.Model):
    date = models.DateField()
    query = models.CharField(max_length=300)
    path = models.CharField(max_length=300)
    clicks = models.IntegerField(default=0)
    impressions = models.IntegerField(default=0)
    position = models.FloatField(default=0)

    class Meta:
        constraints = [models.UniqueConstraint(fields=["date", "query", "path"], name="unique_query_performance")]
        indexes = [models.Index(fields=["path", "date"]), models.Index(fields=["date"])]
