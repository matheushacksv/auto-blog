from django.contrib import admin

from apps.credentials.models import ProviderCredential


@admin.register(ProviderCredential)
class ProviderCredentialAdmin(admin.ModelAdmin):
    list_display = ["updated_by", "provider", "key_hint", "updated_at"]
    list_filter = ["provider"]
    raw_id_fields = ["updated_by"]
    exclude = ["encrypted_key"]
    readonly_fields = ["key_hint", "created_at", "updated_at"]

    def has_add_permission(self, request):
        return False  # chaves são cadastradas pelo próprio usuário via API
