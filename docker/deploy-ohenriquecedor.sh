#!/usr/bin/env bash
set -euo pipefail
umask 077

deploy_dir=/opt/ge-blog
exec 9>"$deploy_dir/deploy.lock"
flock -w 300 9

read -r actor revision
read -r registry_token
[[ "$actor" =~ ^[A-Za-z0-9_-]+$ && "$revision" =~ ^[a-f0-9]{40}$ && -n "$registry_token" ]]
temp_dir=$(mktemp -d "$deploy_dir/deploy.XXXXXXXX")
trap 'rm -rf -- "$temp_dir"' EXIT
cat >"$temp_dir/compose.yml"

set -a
source "$deploy_dir/deploy.env"
set +a
export BLOG_API_IMAGE="ghcr.io/matheushacksv/auto-blog-api:$revision"
export BLOG_WEB_IMAGE="ghcr.io/matheushacksv/auto-blog-web:$revision"
export DOCKER_CONFIG="$temp_dir/docker-config"
mkdir "$DOCKER_CONFIG"

docker stack config -c "$temp_dir/compose.yml" >/dev/null
printf '%s' "$registry_token" | docker login ghcr.io --username "$actor" --password-stdin
unset registry_token

docker pull "$BLOG_API_IMAGE"
docker pull "$BLOG_WEB_IMAGE"

timeout 300 docker stack deploy --with-registry-auth --resolve-image never --detach=false \
    -c "$temp_dir/compose.yml" ge-blog
docker stack services ge-blog
install -m 0600 "$temp_dir/compose.yml" "$deploy_dir/docker-compose.prod.yml"
printf '%s\n' "$revision" >"$deploy_dir/revision"
