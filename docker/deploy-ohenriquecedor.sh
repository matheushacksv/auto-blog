#!/usr/bin/env bash
set -euo pipefail
umask 077

deploy_dir=/opt/ge-blog
exec 9>"$deploy_dir/deploy.lock"
flock -w 300 9

read -r revision
[[ "$revision" =~ ^[a-f0-9]{40}$ ]]
temp_dir=$(mktemp -d "$deploy_dir/deploy.XXXXXXXX")
trap 'rm -rf -- "$temp_dir"' EXIT

# Read only these two entries. Do not extract arbitrary paths from the archive.
cat >"$temp_dir/release.tar"
tar -xOf "$temp_dir/release.tar" docker-compose.prod.yml >"$temp_dir/compose.yml"

set -a
source "$deploy_dir/deploy.env"
set +a
export BLOG_API_IMAGE="ge-blog-api:$revision"
export BLOG_WEB_IMAGE="ge-blog-web:$revision"

docker stack config -c "$temp_dir/compose.yml" >/dev/null
tar -xOf "$temp_dir/release.tar" images.tar.gz | docker image load
docker image inspect "$BLOG_API_IMAGE" "$BLOG_WEB_IMAGE" >/dev/null

timeout 300 docker stack deploy --resolve-image never --detach=false -c "$temp_dir/compose.yml" ge-blog
docker stack services ge-blog
install -m 0600 "$temp_dir/compose.yml" "$deploy_dir/docker-compose.prod.yml"
printf '%s\n' "$revision" >"$deploy_dir/revision"
