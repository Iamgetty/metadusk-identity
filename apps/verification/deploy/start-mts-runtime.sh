#!/usr/bin/env bash
set -euo pipefail

: "${METADUSK_VERIFICATION_IMAGE:?Set METADUSK_VERIFICATION_IMAGE to the reviewed MTS image}"
readonly network="mts-parser-api-debian13-test"
readonly ipc_volume="mts-parser-ipc-debian13-test"
readonly secret_volume="mts-smileid-credentials"
readonly socket="/run/metadusk-evidence-parser/parser.sock"

bash /opt/metadusk-identity-host/apps/verification/deploy/prepare-smileid-secret-volume.sh

# Validate the actual protected file with the reviewed application loader before
# replacing either running container. This emits no credential material.
docker run --rm --network none --read-only --user 65532:65532 \
  --cap-drop ALL --security-opt no-new-privileges:true --pids-limit 8 \
  --memory 64m --memory-swap 64m --log-driver none \
  --mount "type=volume,source=$secret_volume,target=/run/metadusk-secrets,readonly,volume-nocopy" \
  --entrypoint /nodejs/bin/node "$METADUSK_VERIFICATION_IMAGE" \
  --input-type=module -e '
    import { loadSmileIdConfiguration } from "./dist/smile-id-auth.js";
    const configuration = loadSmileIdConfiguration({
      SMILE_ID_CREDENTIALS_FILE: "/run/metadusk-secrets/smile-id.json",
      SMILE_ID_ENVIRONMENT: "sandbox"
    });
    if (!configuration || configuration.environment !== "sandbox") process.exit(1);
    process.stdout.write("Smile ID sandbox credential file passed application validation.\\n");
  '

docker rm --force mts-production-qualification mts-parser-sidecar >/dev/null 2>&1 || true

docker run --detach --name mts-parser-sidecar \
  --restart unless-stopped \
  --network none \
  --no-healthcheck \
  --read-only \
  --tmpfs /tmp:rw,noexec,nosuid,nodev,size=16m \
  --cap-drop ALL \
  --security-opt no-new-privileges:true \
  --ulimit core=0:0 --ulimit nofile=64:64 \
  --pids-limit 32 --memory 512m --memory-swap 512m --cpus 1 \
  --log-driver none --user 65532:65532 \
  --mount "type=volume,source=$ipc_volume,target=/run/metadusk-evidence-parser,volume-nocopy" \
  --env METADUSK_PARSER_SOCKET="$socket" \
  --env METADUSK_PARSER_LAUNCHER=/app/evidence-parser-launcher \
  --entrypoint /nodejs/bin/node "$METADUSK_VERIFICATION_IMAGE" \
  dist/evidence-parser-supervisor.js >/dev/null

parser_ready=false
for attempt in $(seq 1 30); do
  if docker exec mts-parser-sidecar /nodejs/bin/node -e \
    "const fs=require('node:fs');const s=fs.lstatSync('$socket');if(s.isSocket()&&s.uid===65532&&(s.mode&511)===384)process.exit(0);process.exit(1)" \
    >/dev/null 2>&1; then
    parser_ready=true
    break
  fi
  sleep 1
done
if [ "$parser_ready" != true ]; then
  docker rm --force mts-parser-sidecar >/dev/null 2>&1 || true
  echo "MTS parser sidecar did not create its protected IPC socket." >&2
  exit 1
fi

docker run --detach --name mts-production-qualification \
  --restart unless-stopped \
  --network "$network" \
  --read-only \
  --tmpfs /tmp:rw,noexec,nosuid,nodev,size=16m \
  --cap-drop ALL \
  --security-opt no-new-privileges:true \
  --ulimit core=0:0 \
  --pids-limit 32 --memory 512m --memory-swap 512m --cpus 1 \
  --log-driver none --user 65532:65532 \
  --mount "type=volume,source=$ipc_volume,target=/run/metadusk-evidence-parser,volume-nocopy" \
  --mount "type=volume,source=$secret_volume,target=/run/metadusk-secrets,readonly,volume-nocopy" \
  --env METADUSK_PARSER_SOCKET="$socket" \
  --env SMILE_ID_CREDENTIALS_FILE=/run/metadusk-secrets/smile-id.json \
  --env SMILE_ID_ENVIRONMENT=sandbox \
  "$METADUSK_VERIFICATION_IMAGE" >/dev/null

api_ready=false
for attempt in $(seq 1 40); do
  if [ "$(docker inspect --format '{{.State.Health.Status}}' mts-production-qualification 2>/dev/null || true)" = healthy ]; then
    api_ready=true
    break
  fi
  if [ "$(docker inspect --format '{{.State.Running}}' mts-production-qualification 2>/dev/null || true)" != true ]; then
    break
  fi
  sleep 1
done
if [ "$api_ready" != true ]; then
  echo "MTS API did not become healthy after protected sandbox configuration." >&2
  exit 1
fi

echo "MTS API and isolated parser sidecar are running with sandbox-only credentials."
