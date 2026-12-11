import django.db.models.deletion
from django.conf import settings
from django.db import migrations, models
from django.db.models.functions import Lower


def deduplicate_names(apps, schema_editor):
    agents = apps.get_model("agents", "WritingAgent").objects.using(schema_editor.connection.alias)
    rows = list(agents.annotate(normalized=Lower("name")).order_by("pk"))
    reserved = {agent.normalized for agent in rows}
    seen = set()
    for agent in rows:
        if agent.normalized not in seen:
            seen.add(agent.normalized)
            continue
        number = 2
        while True:
            suffix = f" ({number})"
            candidate = agent.name[:100 - len(suffix)] + suffix
            if candidate.lower() not in reserved and not agents.filter(name__iexact=candidate).exists():
                break
            number += 1
        agents.filter(pk=agent.pk).update(name=candidate)
        reserved.add(candidate.lower())


class Migration(migrations.Migration):
    dependencies = [("agents", "0002_writingagent_provider_alter_writingagent_model")]

    operations = [
        migrations.RemoveConstraint(model_name="writingagent", name="unique_agent_name_per_owner"),
        migrations.RunPython(deduplicate_names, migrations.RunPython.noop),
        migrations.RenameField(model_name="writingagent", old_name="owner", new_name="created_by"),
        migrations.AlterField(
            model_name="writingagent",
            name="created_by",
            field=models.ForeignKey(
                to=settings.AUTH_USER_MODEL, on_delete=django.db.models.deletion.SET_NULL,
                null=True, blank=True, related_name="writing_agents",
            ),
        ),
        migrations.AddConstraint(
            model_name="writingagent",
            constraint=models.UniqueConstraint(Lower("name"), name="unique_agent_name_ci"),
        ),
    ]
