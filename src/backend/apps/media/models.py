from django.conf import settings
from django.db import models


def _stored_name(instance, filename: str) -> str:
    # o caminho (uploads/YYYY/MM/<uuid>.webp) é decidido pelo service; aqui só o respeitamos
    return filename


class MediaFile(models.Model):
    file = models.FileField(upload_to=_stored_name, max_length=200)
    original_name = models.CharField(max_length=255, blank=True)
    content_type = models.CharField(max_length=100)
    width = models.PositiveIntegerField()
    height = models.PositiveIntegerField()
    size = models.PositiveIntegerField(help_text="Tamanho em bytes do arquivo armazenado")
    uploaded_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="media_files"
    )
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-created_at", "-id"]

    def __str__(self) -> str:
        return self.original_name or self.file.name

    @property
    def url(self) -> str:
        return self.file.url
