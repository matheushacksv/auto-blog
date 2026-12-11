from django.db import migrations
from django.utils.text import slugify


def backfill_slugs(model) -> None:
    """Gera slug (nome + empresa) para linhas sem slug, com sufixo numérico em colisões.

    Recebe o model como parâmetro porque na migration é o model histórico, não o real.
    """
    taken = set(model.objects.exclude(slug="").values_list("slug", flat=True))
    for row in model.objects.filter(slug="").order_by("pk"):
        base = (slugify(f"{row.customer_name} {row.company}")[:247] or "depoimento")
        slug, n = base, 2
        while slug in taken:
            slug, n = f"{base}-{n}", n + 1
        taken.add(slug)
        model.objects.filter(pk=row.pk).update(slug=slug)


def forwards(apps, schema_editor):
    backfill_slugs(apps.get_model("testimonials", "Testimonial"))


class Migration(migrations.Migration):
    # Passo 2/3: separado do schema para não misturar DDL e dados na mesma transação (Postgres).

    dependencies = [("testimonials", "0002_testimonial_case_fields")]

    operations = [migrations.RunPython(forwards, migrations.RunPython.noop)]
