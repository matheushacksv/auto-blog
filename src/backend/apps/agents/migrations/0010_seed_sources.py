from django.db import migrations


RULES = [
    ("Growth Machine", "growthmachine.com.br"),
    ("MKT4EDU", "mkt4edu.com"),
]


def seed(apps, schema_editor):
    SourceRule = apps.get_model("agents", "SourceRule")
    SourceRule.objects.bulk_create([
        SourceRule(name=name, domains=[domain]) for name, domain in RULES
    ])


def unseed(apps, schema_editor):
    SourceRule = apps.get_model("agents", "SourceRule")
    for name, domain in RULES:
        SourceRule.objects.filter(name=name, domains=[domain]).delete()


class Migration(migrations.Migration):
    dependencies = [("agents", "0009_source_rule")]
    operations = [migrations.RunPython(seed, unseed)]
