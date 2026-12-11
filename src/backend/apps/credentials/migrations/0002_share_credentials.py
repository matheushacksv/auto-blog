import django.db.models.deletion
from django.conf import settings
from django.db import migrations, models


def keep_latest_credentials(apps, schema_editor):
    credentials = apps.get_model("credentials", "ProviderCredential").objects.using(
        schema_editor.connection.alias
    )
    seen = set()
    duplicates = []
    for pk, provider in credentials.order_by("-updated_at", "-pk").values_list("pk", "provider"):
        if provider in seen:
            duplicates.append(pk)
        seen.add(provider)
    credentials.filter(pk__in=duplicates).delete()


class Migration(migrations.Migration):
    dependencies = [("credentials", "0001_initial")]

    operations = [
        migrations.RemoveConstraint(model_name="providercredential", name="unique_credential_per_provider"),
        migrations.RunPython(keep_latest_credentials, migrations.RunPython.noop),
        migrations.RenameField(model_name="providercredential", old_name="owner", new_name="updated_by"),
        migrations.AlterField(
            model_name="providercredential",
            name="updated_by",
            field=models.ForeignKey(
                to=settings.AUTH_USER_MODEL, on_delete=django.db.models.deletion.SET_NULL,
                null=True, blank=True, related_name="credentials",
            ),
        ),
        migrations.AddConstraint(
            model_name="providercredential",
            constraint=models.UniqueConstraint(fields=["provider"], name="unique_credential_per_provider"),
        ),
    ]
