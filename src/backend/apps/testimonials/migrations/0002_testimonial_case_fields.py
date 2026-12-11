from django.db import migrations, models


class Migration(migrations.Migration):
    # Passo 1/3: campos novos. O slug entra sem unique para o backfill rodar antes (0003/0004).

    dependencies = [("testimonials", "0001_initial")]

    operations = [
        migrations.AddField(
            model_name="testimonial",
            name="slug",
            field=models.SlugField(max_length=255, default="", blank=True),
            preserve_default=False,
        ),
        migrations.AddField(
            model_name="testimonial",
            name="title",
            field=models.CharField(blank=True, help_text="Título do case", max_length=160),
        ),
        migrations.AddField(
            model_name="testimonial",
            name="content",
            field=models.TextField(blank=True, help_text="História completa em Markdown (sem H1)"),
        ),
        migrations.AddField(
            model_name="testimonial",
            name="cover_image_url",
            field=models.URLField(blank=True, help_text="Imagem de capa do case", max_length=500),
        ),
        migrations.AddField(
            model_name="testimonial",
            name="reading_time",
            field=models.PositiveIntegerField(default=0, help_text="Minutos de leitura (calculado)"),
        ),
    ]
