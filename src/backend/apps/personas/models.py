from django.db import models
from django.utils.text import slugify


class Persona(models.Model):
    name = models.CharField(max_length=80)
    slug = models.SlugField(max_length=100, unique=True)
    role = models.CharField(max_length=100, blank=True)
    bio = models.TextField(max_length=800, blank=True)
    avatar_url = models.URLField(blank=True)
    linkedin_url = models.URLField(blank=True)
    categories = models.ManyToManyField("articles.Category", blank=True, related_name="personas")
    is_active = models.BooleanField(default=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["name", "pk"]

    def save(self, **kwargs):
        if not self.slug:
            self.slug = slugify(self.name) or "persona"
        super().save(**kwargs)

    def __str__(self):
        return self.name
