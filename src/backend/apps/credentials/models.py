from django.conf import settings
from django.db import models


class Provider(models.TextChoices):
    ANTHROPIC = "anthropic", "Anthropic (Claude)"
    OPENAI = "openai", "OpenAI (GPT)"


class ProviderCredential(models.Model):
    """API key de um provedor de LLM, compartilhada pelo blog. Guardada criptografada; nunca sai pela API."""

    updated_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, blank=True, related_name="credentials"
    )
    provider = models.CharField(max_length=20, choices=Provider)
    encrypted_key = models.TextField()
    key_hint = models.CharField(max_length=12, help_text="Últimos caracteres, para o usuário reconhecer a chave")
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["provider"]
        constraints = [models.UniqueConstraint(fields=["provider"], name="unique_credential_per_provider")]

    def __str__(self):
        return f"{self.provider} ({self.key_hint})"
