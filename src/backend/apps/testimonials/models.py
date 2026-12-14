from django.conf import settings
from django.db import models
from pgvector.django import HnswIndex, VectorField


class Testimonial(models.Model):
    class Status(models.TextChoices):
        DRAFT = "draft", "Rascunho"
        PUBLISHED = "published", "Publicado"

    customer_name = models.CharField(max_length=120)
    slug = models.SlugField(max_length=255, unique=True)
    role = models.CharField(max_length=120, blank=True, help_text="Cargo, ex.: Diretor comercial")
    company = models.CharField(max_length=120, blank=True)
    quote = models.TextField(help_text="Texto do depoimento")
    photo_url = models.URLField(max_length=500, blank=True, help_text="Foto do cliente")
    highlight = models.CharField(max_length=40, blank=True, help_text="Resultado curto, ex.: +38%")
    highlight_label = models.CharField(max_length=80, blank=True, help_text="Ex.: em conversão de propostas")

    # a página do "case": título, história completa em Markdown e capa
    title = models.CharField(max_length=160, blank=True, help_text="Título do case")
    content = models.TextField(blank=True, help_text="História completa em Markdown (sem H1)")
    cover_image_url = models.URLField(max_length=500, blank=True, help_text="Imagem de capa do case")
    reading_time = models.PositiveIntegerField(default=0, help_text="Minutos de leitura (calculado)")

    status = models.CharField(max_length=16, choices=Status, default=Status.DRAFT)
    position = models.PositiveIntegerField(default=0, help_text="Ordem de exibição (menor primeiro)")

    embedding = VectorField(dimensions=settings.EMBEDDING_DIMENSIONS, null=True, blank=True)
    embedding_hash = models.CharField(max_length=64, blank=True, default="", editable=False)

    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)
    published_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ["position", "-published_at", "-id"]
        indexes = [
            HnswIndex(
                name="testimonial_embedding_hnsw",
                fields=["embedding"],
                m=16,
                ef_construction=64,
                opclasses=["vector_cosine_ops"],
            ),
        ]

    def __str__(self):
        return f"{self.customer_name} — {self.company}" if self.company else self.customer_name
