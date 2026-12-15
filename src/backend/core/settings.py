from datetime import timedelta
from pathlib import Path

from decouple import Csv, config

from core.storage import build_default_storage_from_env

# Build paths inside the project like this: BASE_DIR / 'subdir'.
BASE_DIR = Path(__file__).resolve().parent.parent


# Quick-start development settings - unsuitable for production
# See https://docs.djangoproject.com/en/6.1/howto/deployment/checklist/

# SECURITY WARNING: keep the secret key used in production secret!
SECRET_KEY = config("SECRET_KEY")

# SECURITY WARNING: don't run with debug turned on in production!
DEBUG = config("DEBUG", cast=bool)

ALLOWED_HOSTS = config("ALLOWED_HOSTS", cast=Csv())

AUTH_USER_MODEL = "apps.User"

# Application definition

INSTALLED_APPS = [
    "django.contrib.admin",
    "django.contrib.auth",
    "django.contrib.contenttypes",
    "django.contrib.sessions",
    "django.contrib.messages",
    "django.contrib.staticfiles",
    "django.contrib.postgres",
    # Third Party
    "ninja",
    "ninja_extra",
    "ninja_jwt",
    "ninja_jwt.token_blacklist",
    # Local apps
    "apps.users",
    "apps.articles",
    "apps.credentials",
    "apps.agents",
    "apps.workflows",
    "apps.notifications",
    "apps.testimonials",
    "apps.personas",
    "apps.media",
    "apps.search_console",
]

AUTH_USER_MODEL = "users.User"

MIDDLEWARE = [
    "django.middleware.security.SecurityMiddleware",
    "whitenoise.middleware.WhiteNoiseMiddleware",
    "django.contrib.sessions.middleware.SessionMiddleware",
    "django.middleware.common.CommonMiddleware",
    "django.middleware.csrf.CsrfViewMiddleware",
    "django.contrib.auth.middleware.AuthenticationMiddleware",
    "django.contrib.messages.middleware.MessageMiddleware",
    "django.middleware.clickjacking.XFrameOptionsMiddleware",
]

ROOT_URLCONF = "core.urls"

TEMPLATES = [
    {
        "BACKEND": "django.template.backends.django.DjangoTemplates",
        "DIRS": [],
        "APP_DIRS": True,
        "OPTIONS": {
            "context_processors": [
                "django.template.context_processors.request",
                "django.contrib.auth.context_processors.auth",
                "django.contrib.messages.context_processors.messages",
            ],
        },
    },
]

WSGI_APPLICATION = "core.wsgi.application"


# Database
# https://docs.djangoproject.com/en/6.1/ref/settings/#databases

# Sessão do admin: access curto, refresh de 7 dias com rotação. A cada
# renovação sai um refresh novo e o anterior vai para a blacklist, então a
# sessão dura enquanto houver uso e um refresh vazado vale uma vez só.
NINJA_JWT = {
    "ACCESS_TOKEN_LIFETIME": timedelta(minutes=5),
    "REFRESH_TOKEN_LIFETIME": timedelta(days=7),
    "ROTATE_REFRESH_TOKENS": True,
    "BLACKLIST_AFTER_ROTATION": True,
    "UPDATE_LAST_LOGIN": True,
    "TOKEN_OBTAIN_PAIR_INPUT_SCHEMA": "api.auth.SessionTokenPairInput",
    "TOKEN_OBTAIN_PAIR_REFRESH_INPUT_SCHEMA": "api.auth.SessionTokenRefreshInput",
}
PASSWORD_RESET_TIMEOUT = 3600

DATABASES = {
    "default": {
        "ENGINE": "django.db.backends.postgresql",
        "NAME": config("POSTGRES_DB"),
        "USER": config("POSTGRES_USER"),
        "PASSWORD": config("POSTGRES_PASSWORD"),
        "HOST": config("POSTGRES_HOST"),
        "PORT": config("POSTGRES_PORT"),
        "CONN_MAX_AGE": 60,
    }
}


# Password validation
# https://docs.djangoproject.com/en/6.1/ref/settings/#auth-password-validators

AUTH_PASSWORD_VALIDATORS = [
    {
        "NAME": "django.contrib.auth.password_validation.UserAttributeSimilarityValidator",
    },
    {
        "NAME": "django.contrib.auth.password_validation.MinimumLengthValidator",
    },
    {
        "NAME": "django.contrib.auth.password_validation.CommonPasswordValidator",
    },
    {
        "NAME": "django.contrib.auth.password_validation.NumericPasswordValidator",
    },
]


# Internationalization
# https://docs.djangoproject.com/en/6.1/topics/i18n/

LANGUAGE_CODE = "pt-BR"

TIME_ZONE = "America/Sao_Paulo"

USE_I18N = True

USE_TZ = True


# Static files (CSS, JavaScript, Images)
# https://docs.djangoproject.com/en/6.1/howto/static-files/

STATIC_URL = "static/"
STATIC_ROOT = BASE_DIR / "staticfiles"

# Mídia: S3/MinIO quando S3_BUCKET está definido; senão disco local (dev sem MinIO e testes).
MEDIA_URL = "media/"
MEDIA_ROOT = BASE_DIR / "media"

STORAGES = {
    "default": build_default_storage_from_env(
        {key: config(key, default="") for key in (
            "S3_BUCKET", "S3_ENDPOINT_URL", "S3_ACCESS_KEY", "S3_SECRET_KEY", "S3_PUBLIC_URL", "S3_REGION",
        )}
    ),
    "staticfiles": {"BACKEND": "whitenoise.storage.CompressedManifestStaticFilesStorage"},
}

DEFAULT_AUTO_FIELD = "django.db.models.BigAutoField"


# Proxy / CSRF (admin atrás de proxy reverso)

CSRF_TRUSTED_ORIGINS = config("CSRF_TRUSTED_ORIGINS", cast=Csv(), default="")


# Embeddings (pgvector) - dimensão do vetor usado pelos artigos.
# Alterar este valor exige uma nova migration.

EMBEDDING_DIMENSIONS = config("EMBEDDING_DIMENSIONS", cast=int, default=1536)
EMBEDDING_EMBEDDER = config("EMBEDDING_EMBEDDER", default="apps.articles.embeddings.OpenAIEmbedder")


# Email
# https://docs.djangoproject.com/en/6.1/topics/email/#topic-email-configuration

MAILERS = {
    "default": {
        "BACKEND": "django.core.mail.backends.console.EmailBackend",
    },
}


# Agentes de escrita (Agno: Claude ou GPT, com a API key de cada usuário)

AGENTS_WRITER = config("AGENTS_WRITER", default="apps.agents.writer.AgnoArticleWriter")
AGENTS_WORKER_POLL_SECONDS = config("AGENTS_WORKER_POLL_SECONDS", cast=int, default=15)
BREAKER_THRESHOLD = config("BREAKER_THRESHOLD", cast=int, default=3)
AGENTS_JOB_MAX_ATTEMPTS = config("AGENTS_JOB_MAX_ATTEMPTS", cast=int, default=3)
AGENTS_JOB_STALE_MINUTES = config("AGENTS_JOB_STALE_MINUTES", cast=int, default=30)

# Chave Fernet para criptografar as API keys dos usuários.
# Gere com: python -c "from cryptography.fernet import Fernet; print(Fernet.generate_key().decode())"
CREDENTIALS_ENCRYPTION_KEY = config("CREDENTIALS_ENCRYPTION_KEY", default="")


# Uploads de mídia (apps.media)
MEDIA_MAX_UPLOAD_MB = config("MEDIA_MAX_UPLOAD_MB", cast=int, default=10)
MEDIA_MAX_WIDTH = config("MEDIA_MAX_WIDTH", cast=int, default=2400)


# Search Console (apps.search_console)
SEARCH_CONSOLE_CLIENT = config("SEARCH_CONSOLE_CLIENT", default="apps.search_console.client.GoogleSearchConsoleClient")
# Domínio público do blog: só as páginas dele entram nos dados do Search Console.
BLOG_URL = config("BLOG_URL", default="http://localhost:3000")
