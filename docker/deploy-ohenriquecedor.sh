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

docker stack deploy --resolve-image never --detach=true -c "$temp_dir/compose.yml" ge-blog

# Check tasks selected by Swarm and probe the public API before saving the release.
ready() {
    local service image container label="com.docker.swarm.service.name"
    for service in api worker web; do
        image="$BLOG_API_IMAGE"
        if [[ "$service" == web ]]; then image="$BLOG_WEB_IMAGE"; fi
        container=$(docker ps -q --filter "label=$label=ge-blog_$service" --filter "ancestor=$image" | head -n 1)
        [[ -n "$container" ]] || return 1
        if [[ "$service" != worker ]]; then
            [[ "$(docker inspect --format '{{.State.Health.Status}}' "$container")" == healthy ]] || return 1
        fi
    done
    curl --fail --silent --show-error --max-time 10 --output /dev/null "https://$BLOG_DOMAIN/api/categories"
}

for attempt in {1..50}; do
    if ready; then break; fi
    if [[ "$attempt" == 50 ]]; then
        docker stack ps ge-blog
        echo "Blog did not become ready" >&2
        exit 1
    fi
    sleep 6
done
docker stack services ge-blog
install -m 0600 "$temp_dir/compose.yml" "$deploy_dir/docker-compose.prod.yml"
printf '%s\n' "$revision" >"$deploy_dir/revision"
