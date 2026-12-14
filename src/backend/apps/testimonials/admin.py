from django import forms
from django.contrib import admin

from apps.media.admin import UrlUploadAdminMixin, UrlUploadForm
from apps.testimonials.models import Testimonial


class TestimonialAdminForm(UrlUploadForm):
    photo_upload = forms.FileField(required=False, label="Enviar foto", help_text="Preenche a URL da foto.")
    cover_upload = forms.FileField(required=False, label="Enviar capa", help_text="Preenche a URL da capa.")
    upload_targets = {"photo_upload": "photo_url", "cover_upload": "cover_image_url"}


@admin.register(Testimonial)
class TestimonialAdmin(UrlUploadAdminMixin, admin.ModelAdmin):
    form = TestimonialAdminForm
    exclude = ["embedding"]
    list_display = ["customer_name", "company", "status", "position", "published_at"]
    list_filter = ["status"]
    list_editable = ["position"]
    search_fields = ["customer_name", "company", "quote", "title"]
    prepopulated_fields = {"slug": ("customer_name", "company")}
    readonly_fields = ["created_at", "updated_at", "reading_time"]
