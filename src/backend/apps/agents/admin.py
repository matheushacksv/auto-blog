from django.contrib import admin

from apps.agents.models import GenerationJob, WritingAgent


@admin.register(WritingAgent)
class WritingAgentAdmin(admin.ModelAdmin):
    list_display = ["name", "created_by", "provider", "model", "publish_mode", "cron_expression", "next_run_at", "is_active"]
    list_filter = ["is_active", "provider", "publish_mode"]
    search_fields = ["name", "description"]
    raw_id_fields = ["created_by"]


@admin.register(GenerationJob)
class GenerationJobAdmin(admin.ModelAdmin):
    list_display = ["id", "agent", "trigger", "status", "scheduled_for", "attempts", "article"]
    list_filter = ["status", "trigger"]
    raw_id_fields = ["agent", "article", "created_by"]
    readonly_fields = ["input_tokens", "output_tokens", "model_used", "started_at", "finished_at", "created_at"]
