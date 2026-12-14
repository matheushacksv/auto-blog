# syntax=docker/dockerfile:1

# ---------- Stage 1: builder (resolve e instala dependências com uv) ----------
FROM ghcr.io/astral-sh/uv:python3.13-bookworm-slim AS builder

ENV UV_COMPILE_BYTECODE=1 \
    UV_LINK_MODE=copy \
    UV_PYTHON_DOWNLOADS=0

WORKDIR /app

RUN --mount=type=cache,target=/root/.cache/uv \
    --mount=type=bind,source=uv.lock,target=uv.lock \
    --mount=type=bind,source=pyproject.toml,target=pyproject.toml \
    uv sync --locked --no-dev --no-install-project

COPY src/backend /app/src/backend

# collectstatic não acessa o banco; variáveis dummy só para o settings carregar
RUN cd /app/src/backend && \
    SECRET_KEY=build DEBUG=False ALLOWED_HOSTS=* \
    POSTGRES_DB=x POSTGRES_USER=x POSTGRES_PASSWORD=x POSTGRES_HOST=x POSTGRES_PORT=5432 \
    /app/.venv/bin/python manage.py collectstatic --noinput


# ---------- Stage 2: runtime (imagem final enxuta, sem uv/toolchain) ----------
FROM python:3.13-slim-bookworm AS runtime

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PATH="/app/.venv/bin:$PATH"

RUN groupadd --system app && useradd --system --gid app --create-home --home-dir /home/app app

WORKDIR /app/src/backend

COPY --from=builder --chown=app:app /app/.venv /app/.venv
COPY --from=builder --chown=app:app /app/src/backend /app/src/backend
COPY --chmod=755 docker/entrypoint.sh /entrypoint.sh
COPY --chmod=755 docker/swarm-entrypoint.sh /swarm-entrypoint.sh

USER app
EXPOSE 8000

ENTRYPOINT ["/entrypoint.sh"]
CMD ["gunicorn", "core.wsgi:application", "--bind", "0.0.0.0:8000", "--workers", "3", "--access-logfile", "-"]
