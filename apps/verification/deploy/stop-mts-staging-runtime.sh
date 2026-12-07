#!/usr/bin/env bash
set -euo pipefail

readonly api_container="mts-staging-api"
readonly parser_container="mts-staging-parser-sidecar"
readonly network="mts-staging-api-internal"
readonly ipc_volume="mts-staging-parser-ipc"

if [[ "$(id -u)" -ne 0 ]]; then
  echo "MTS staging runtime must be stopped as root." >&2
  exit 1
fi

# Remove only the isolated catalogue-only staging containers/resources.
# Existing MTS qualification and production containers are never targeted.
docker rm --force "$api_container" "$parser_container" >/dev/null 2>&1 || true
docker volume rm "$ipc_volume" >/dev/null 2>&1 || true
docker network rm "$network" >/dev/null 2>&1 || true

echo "MTS catalogue-only staging containers and transient IPC resources stopped."
