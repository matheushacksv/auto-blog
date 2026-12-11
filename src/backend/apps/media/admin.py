from django import forms
from django.contrib import admin
from django.utils.html import format_html

from apps.media.models import MediaFile
from apps.media.services import delete_media_service, process_image, upload_media_service
from core.exceptions import InvalidData


def validate_upload(form: forms.Form, field: str) -> None:
    """Valida o upload pelo mesmo caminho da API, para o erro aparecer no formulário."""
    uploaded = form.cleaned_data.get(field)
    if not uploaded:
        return
    try:
        process_image(uploaded)
    except InvalidData as exc:
        form.add_error(field, exc.detail)


class MediaUploadForm(forms.ModelForm):
    upload = forms.FileField(label="Imagem", help_text="JPEG, PNG, WEBP ou GIF. Será convertida para WebP.")

    class Meta:
        model = MediaFile
        fields: list[str] = []

    def clean(self):
        cleaned = super().clean()
        validate_upload(self, "upload")
        return cleaned


class UrlUploadForm(forms.ModelForm):
    """Base para forms com campos de upload que preenchem um campo URL do model."""

    upload_targets: dict[str, str] = {}  # campo de upload -> campo URL

    def clean(self):
        cleaned = super().clean()
        for field in self.upload_targets:
            validate_upload(self, field)
        return cleaned


class UrlUploadAdminMixin:
    """Ao salvar, envia os arquivos pelo service e grava a URL resultante no campo alvo."""

    def save_model(self, request, obj, form, change):
        for field, target in getattr(form, "upload_targets", {}).items():
            uploaded = form.cleaned_data.get(field)
            if uploaded:
                uploaded.seek(0)
                setattr(obj, target, upload_media_service(request.user, uploaded).url)
        super().save_model(request, obj, form, change)


@admin.register(MediaFile)
class MediaFileAdmin(admin.ModelAdmin):
    form = MediaUploadForm
    list_display = ["thumbnail", "original_name", "url_link", "width", "height", "size", "created_at"]
    list_display_links = ["thumbnail", "original_name"]
    search_fields = ["original_name"]
    readonly_fields = ["preview", "url_link", "original_name", "content_type", "width", "height", "size",
                       "uploaded_by", "created_at"]

    def get_fields(self, request, obj=None):
        if obj is None:
            return ["upload"]
        return ["preview", "url_link", *self.readonly_fields[2:]]

    def has_change_permission(self, request, obj=None):
        # arquivos são imutáveis: para trocar, envie outro
        return False if obj is not None else super().has_change_permission(request, obj)

    def save_model(self, request, obj, form, change):
        # passa pelo service: validação, conversão para WebP e remoção de metadados
        uploaded = form.cleaned_data["upload"]
        uploaded.seek(0)
        saved = upload_media_service(request.user, uploaded)
        obj.__dict__.update(saved.__dict__)  # o admin segue usando `obj` (log, redirect)

    def delete_model(self, request, obj):
        delete_media_service(request.user, obj.pk)

    def delete_queryset(self, request, queryset):
        for pk in list(queryset.values_list("pk", flat=True)):
            delete_media_service(request.user, pk)

    @admin.display(description="Prévia")
    def thumbnail(self, obj):
        return format_html('<img src="{}" alt="" style="height:48px;border-radius:4px">', obj.url)

    @admin.display(description="Prévia")
    def preview(self, obj):
        return format_html('<img src="{}" alt="" style="max-width:480px">', obj.url)

    @admin.display(description="URL")
    def url_link(self, obj):
        return format_html('<a href="{0}" target="_blank" rel="noopener">{0}</a>', obj.url)
