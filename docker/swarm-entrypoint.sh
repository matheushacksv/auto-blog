#!/bin/sh
set -eu

# These files are mounted by Docker Swarm. Postgres reads its copy via _FILE.
SECRET_KEY=$(cat /run/secrets/django_secret_key)
CREDENTIALS_ENCRYPTION_KEY=$(cat /run/secrets/credentials_encryption_key)
POSTGRES_PASSWORD=$(cat /run/secrets/postgres_password)
S3_ACCESS_KEY=$(cat /run/secrets/s3_access_key)
S3_SECRET_KEY=$(cat /run/secrets/s3_secret_key)
export SECRET_KEY CREDENTIALS_ENCRYPTION_KEY POSTGRES_PASSWORD S3_ACCESS_KEY S3_SECRET_KEY

tries=0
until python -c '
import os
import psycopg

try:
    with psycopg.connect(
        host=os.environ["POSTGRES_HOST"], port=os.environ["POSTGRES_PORT"],
        dbname=os.environ["POSTGRES_DB"], user=os.environ["POSTGRES_USER"],
        password=os.environ["POSTGRES_PASSWORD"], connect_timeout=3,
    ):
        pass
except psycopg.OperationalError:
    raise SystemExit(1)
'; do
    tries=$((tries + 1))
    if [ "$tries" -ge 30 ]; then
        echo "PostgreSQL did not become ready" >&2
        exit 1
    fi
    sleep 2
done

if [ "$#" -ge 3 ] && [ "$1" = python ] && [ "$2" = manage.py ] && [ "$3" = run_agents ]; then
    # Swarm can start the worker while the API is still applying migrations.
    tries=0
    until python manage.py migrate --check --noinput; do
        tries=$((tries + 1))
        if [ "$tries" -ge 30 ]; then
            echo "Database migrations did not complete" >&2
            exit 1
        fi
        sleep 2
    done
fi

exec /entrypoint.sh "$@"
