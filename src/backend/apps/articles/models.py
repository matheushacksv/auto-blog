from django.conf import settings
from django.db import models
from pgvector.django import HnswIndex, VectorField


class Category(models.Model):
    name = models.CharField(max_length=80, unique=True)
    slug = models.SlugField(max_length=100, unique=True)
    description = models.TextField(blank=True)

    class Meta:
        ordering = ["name"]
        verbose_name_plural = "categories"

    def __str__(self):
        return self.name


class Tag(models.Model):
    name = models.CharField(max_length=50, unique=True)
    slug = models.SlugField(max_length=60, unique=True)

    class Meta:
        ordering = ["name"]

    def __str__(self):
        return self.name


class Article(models.Model):
    class Status(models.TextChoices):
        DRAFT = "draft", "Rascunho"
        REVIEW = "review", "Em revisão"
        PUBLISHED = "published", "Publicado"
        ARCHIVED = "archived", "Arquivado"

    class Origin(models.TextChoices):
        HUMAN = "human", "Humano"
        AI = "ai", "IA"

    author = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name="articles")
    persona = models.ForeignKey("personas.Persona", on_delete=models.SET_NULL, null=True, blank=True, related_name="articles")
    category = models.ForeignKey(Category, on_delete=models.SET_NULL, null=True, blank=True, related_name="articles")
    tags = models.ManyToManyField(Tag, blank=True, related_name="articles")

    title = models.CharField(max_length=200)
    slug = models.SlugField(max_length=255, unique=True)
    excerpt = models.CharField(max_length=300, blank=True)
    content = models.TextField(help_text="Markdown")
    cover_image_url = models.URLField(blank=True)
    meta_description = models.CharField(max_length=160, blank=True)
    reading_time = models.PositiveSmallIntegerField(default=1, help_text="Minutos")

    status = models.CharField(max_length=16, choices=Status, default=Status.DRAFT)
    origin = models.CharField(max_length=8, choices=Origin, default=Origin.HUMAN)
    agent = models.ForeignKey(
        "agents.WritingAgent", on_delete=models.SET_NULL, null=True, blank=True, related_name="articles"
    )
    sources = models.JSONField(default=list, blank=True, help_text="URLs consultadas pelo agente")

    # Embedding semântico (busca/artigos relacionados/RAG do agente de escrita).
    embedding = VectorField(dimensions=settings.EMBEDDING_DIMENSIONS, null=True, blank=True)
    embedding_hash = models.CharField(max_length=64, blank=True, default="", editable=False)

    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)
    published_at = models.DateTimeField(null=True, blank=True)
    refreshed_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ["-published_at", "-created_at"]
        indexes = [
            models.Index(fields=["status", "-published_at"]),
            HnswIndex(
                name="article_embedding_hnsw",
                fields=["embedding"],
                m=16,
                ef_construction=64,
                opclasses=["vector_cosine_ops"],
            ),
        ]

    def __str__(self):
        return self.title


class ArticleVersion(models.Model):
    class Source(models.TextChoices):
        HUMAN = "human", "Humano"
        AI_JOB = "ai_job", "Agente"
        WORKFLOW = "workflow", "Fluxo"
        REFRESH = "refresh", "Atualização"
        APPROVAL = "approval", "Aprovação"
        RESTORE = "restore", "Restauração"

    article = models.ForeignKey(Article, on_delete=models.CASCADE, related_name="versions")
    number = models.PositiveIntegerField()
    persona_id = models.PositiveBigIntegerField(null=True, blank=True)
    title = models.CharField(max_length=200)
    excerpt = models.CharField(max_length=300, blank=True)
    meta_description = models.CharField(max_length=160, blank=True)
    content = models.TextField()
    tags = models.JSONField(default=list)
    cover_url = models.URLField(blank=True)
    status = models.CharField(max_length=16, choices=Article.Status)
    source = models.CharField(max_length=16, choices=Source)
    created_by = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, on_delete=models.SET_NULL)
    created_at = models.DateTimeField(auto_now_add=True)
    note = models.CharField(max_length=255, blank=True)
    content_hash = models.CharField(max_length=64)

    class Meta:
        ordering = ["-number"]
        constraints = [
            models.UniqueConstraint(fields=["article", "number"], name="unique_article_version"),
        ]

    @property
    def word_count(self):
        return len(self.content.split())
