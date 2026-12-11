from django.db import migrations, models


class Migration(migrations.Migration):
    # Passo 3/3: com todas as linhas preenchidas, o slug passa a ser único.

    dependencies = [("testimonials", "0003_backfill_slugs")]

    operations = [
        migrations.AlterField(
            model_name="testimonial",
            name="slug",
            field=models.SlugField(max_length=255, unique=True),
        ),
    ]
