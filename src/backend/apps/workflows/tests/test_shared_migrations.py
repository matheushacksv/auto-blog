from datetime import timedelta

import pytest
from django.db import connection
from django.db.migrations.executor import MigrationExecutor
from django.utils import timezone


@pytest.mark.django_db(transaction=True)
def test_shared_data_migrations_preserve_agents_jobs_and_latest_encrypted_keys():
    executor = MigrationExecutor(connection)
    leaves = executor.loader.graph.leaf_nodes()
    previous = [
        ("agents", "0002_writingagent_provider_alter_writingagent_model"),
        ("credentials", "0001_initial"),
    ]
    executor.migrate([("workflows", None), *previous])
    try:
        models = executor.loader.project_state(previous).apps
        users = models.get_model("users", "User")
        agents = models.get_model("agents", "WritingAgent")
        jobs = models.get_model("agents", "GenerationJob")
        credentials = models.get_model("credentials", "ProviderCredential")
        first = users.objects.create(email="first@example.com", password="")
        second = users.objects.create(email="second@example.com", password="")
        original = agents.objects.create(owner=first, name="Redator")
        duplicate = agents.objects.create(owner=second, name="REDATOR")
        suffixed = agents.objects.create(owner=first, name="Redator (2)")
        job = jobs.objects.create(agent=duplicate, created_by=second, scheduled_for=timezone.now())
        latest = credentials.objects.create(owner=first, provider="openai", encrypted_key="latest")
        old = credentials.objects.create(owner=second, provider="openai", encrypted_key="older")
        credentials.objects.filter(pk=old.pk).update(updated_at=latest.updated_at - timedelta(hours=1))
        credentials.objects.create(owner=second, provider="anthropic", encrypted_key="another provider")

        executor = MigrationExecutor(connection)
        executor.migrate(leaves)
        models = executor.loader.project_state(leaves).apps
        agents = models.get_model("agents", "WritingAgent")
        assert agents.objects.get(pk=original.pk).name == "Redator"
        renamed = agents.objects.get(pk=duplicate.pk)
        assert renamed.name == "REDATOR (3)" and renamed.created_by_id == second.pk
        assert agents.objects.get(pk=suffixed.pk).name == "Redator (2)"
        assert models.get_model("agents", "GenerationJob").objects.get(pk=job.pk).agent_id == duplicate.pk
        credentials = models.get_model("credentials", "ProviderCredential")
        retained = credentials.objects.get(provider="openai")
        assert retained.pk == latest.pk and retained.encrypted_key == "latest" and retained.updated_by_id == first.pk
        assert credentials.objects.count() == 2
    finally:
        MigrationExecutor(connection).migrate(leaves)
