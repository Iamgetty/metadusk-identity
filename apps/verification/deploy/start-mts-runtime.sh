#!/usr/bin/env bash
set -euo pipefail

readonly repo="/opt/metadusk-identity-host"
readonly compose_file="$repo/apps/verification/deploy/docker-compose.parser-sidecar.yml"
: "${METADUSK_VERIFICATION_IMAGE:?Set METADUSK_VERIFICATION_IMAGE to the reviewed MTS image}"

cd "$repo"
bash "$repo/apps/verification/deploy/prepare-smileid-secret-volume.sh"

# Replace the manually qualified containers with the declarative, restartable
# Compose deployment. The named parser and secret volumes remain external.
docker rm --force mts-production-qualification mts-parser-sidecar >/dev/null 2>&1 || true
docker compose --file "$compose_file" up --detach --force-recreate
