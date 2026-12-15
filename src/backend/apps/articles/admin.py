from django import forms
from django.contrib import admin

from apps.articles.models import Article, Category, Tag
from apps.articles.versions import record_version
from apps.media.admin import UrlUploadAdminMixin, UrlUploadForm
from core.text import reading_time


@admin.register(Category)
class CategoryAdmin(admin.ModelAdmin):
    list_display = ["name", "slug"]
    prepopulated_fields = {"slug": ["name"]}
    search_fields = ["name"]


@admin.register(Tag)
class TagAdmin(admin.ModelAdmin):
    list_display = ["name", "slug"]
    prepopulated_fields = {"slug": ["name"]}
    search_fields = ["name"]


class ArticleAdminForm(UrlUploadForm):
    cover_upload = forms.FileField(required=False, label="Enviar capa", help_text="Preenche a URL da capa.")
    upload_targets = {"cover_upload": "cover_image_url"}


@admin.register(Article)
class ArticleAdmin(UrlUploadAdminMixin, admin.ModelAdmin):
    form = ArticleAdminForm
    list_display = ["title", "status", "origin", "author", "category", "published_at"]
    list_filter = ["status", "origin", "category"]
    search_fields = ["title", "excerpt", "content"]
    prepopulated_fields = {"slug": ["title"]}
    autocomplete_fields = ["tags", "category"]
    raw_id_fields = ["author"]
    exclude = ["embedding"]
    readonly_fields = ["reading_time", "created_at", "updated_at"]

    def save_model(self, request, obj, form, change):
        obj.reading_time = reading_time(obj.content)
        if not change and not obj.author_id:
            obj.author = request.user
        super().save_model(request, obj, form, change)

    def save_related(self, request, form, formsets, change):
        super().save_related(request, form, formsets, change)
        record_version(form.instance, "human", request.user)
