#!/usr/bin/env bash
set -euo pipefail

: "${METADUSK_VERIFICATION_IMAGE:?Set METADUSK_VERIFICATION_IMAGE to the exact reviewed MTS image}"
: "${METADUSK_VERIFICATION_STAGING_APPROVED:?Set METADUSK_VERIFICATION_STAGING_APPROVED=true to explicitly approve this non-production staging start}"
if [[ "$METADUSK_VERIFICATION_STAGING_APPROVED" != "true" ]]; then
  echo "MTS staging start requires METADUSK_VERIFICATION_STAGING_APPROVED=true." >&2
  exit 1
fi
if [[ ! "$METADUSK_VERIFICATION_IMAGE" =~ ^sha256:[a-f0-9]{64}$ &&
      ! "$METADUSK_VERIFICATION_IMAGE" =~ @sha256:[a-f0-9]{64}$ ]]; then
  echo "MTS staging requires an immutable local image ID or registry digest." >&2
  exit 1
fi

readonly config_dir="/etc/metadusk-mts-staging"
readonly env_file="${METADUSK_MTS_STAGING_ENV_FILE:-$config_dir/runtime.env}"
readonly network="${METADUSK_MTS_STAGING_NETWORK:-mts-staging-api-internal}"
readonly ipc_volume="${METADUSK_MTS_STAGING_IPC_VOLUME:-mts-staging-parser-ipc}"
readonly api_container="${METADUSK_MTS_STAGING_API_CONTAINER:-mts-staging-api}"
readonly parser_container="${METADUSK_MTS_STAGING_PARSER_CONTAINER:-mts-staging-parser-sidecar}"
readonly socket="/run/metadusk-evidence-parser/parser.sock"

for runtime_name in "$network" "$ipc_volume" "$api_container" "$parser_container"; do
  if [[ ! "$runtime_name" =~ ^[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$ ]]; then
    echo "MTS staging runtime resource names must be simple Docker identifiers." >&2
    exit 1
  fi
done

if [[ "$(id -u)" -ne 0 ]]; then
  echo "MTS staging runtime must be started as root." >&2
  exit 1
fi
if [[ -L "$config_dir" || ! -d "$config_dir" || "$(stat -c '%u:%g:%a' "$config_dir")" != "0:0:700" ]]; then
  echo "MTS staging configuration directory must be root:root mode 0700." >&2
  exit 1
fi
if [[ -L "$env_file" || ! -f "$env_file" || "$(stat -c '%u:%g:%a' "$env_file")" != "0:0:600" ]]; then
  echo "MTS staging runtime.env must be a root:root regular file with mode 0600." >&2
  exit 1
fi

grep -Eq '^METADUSK_OIDC_ISSUERS_JSON=.+$' "$env_file" || {
  echo "MTS staging requires explicit DII OIDC issuer configuration." >&2
  exit 1
}
grep -Eq '^METADUSK_COVERAGE_REGISTRY_JSON=.+$' "$env_file" || {
  echo "MTS staging requires an explicit country coverage registry." >&2
  exit 1
}

# This profile is catalogue/parser qualification only. Provider credentials,
# provider adapters, live country routes and callback registrations are not
# accepted here. They require a separate, reviewed staging qualification.
if grep -Eq '^(SMILE_ID_PARTNER_ID|SMILE_ID_API_KEY|AWS_ACCESS_KEY_ID|AWS_SECRET_ACCESS_KEY|AWS_SESSION_TOKEN)=' "$env_file"; then
  echo "Do not place provider or AWS credentials in the MTS staging environment file." >&2
  exit 1
fi
if grep -Eq '^(SMILE_ID_BASIC_KYC_ADAPTER_ENABLED=true|SMILE_ID_CREDENTIALS_FILE=|METADUSK_ASYNC_PROVIDER_CONFIG_FILE=|METADUSK_SOURCE_RESOLVERS_JSON=|METADUSK_SOURCE_RESOLVER_SIGNING_KEY_FILE=|METADUSK_CALLBACK_STATE_KEY_FILE=|METADUSK_CALLBACK_BASE_URL=)' "$env_file"; then
  echo "Provider adapters are not permitted in the catalogue-only MTS staging profile." >&2
  exit 1
fi

# Validate the exact staging entrypoint and ensure that no provider adapter or
# live country route is configured before creating or replacing containers.
docker run --rm --network none --read-only --user 65532:65532 \
  --cap-drop ALL --security-opt no-new-privileges:true --pids-limit 8 \
  --memory 256m --memory-swap 256m --log-driver none \
  --env-file "$env_file" \
  --env NODE_ENV=staging \
  --env "METADUSK_VERIFICATION_STAGING_APPROVED=$METADUSK_VERIFICATION_STAGING_APPROVED" \
  --env SMILE_ID_ENVIRONMENT=sandbox \
  --env METADUSK_ABUSE_CONTROL_MODE=process-local-single-instance \
  --entrypoint /nodejs/bin/node "$METADUSK_VERIFICATION_IMAGE" \
  --input-type=module -e '
    import { assertStagingLaunchPolicy } from "./dist/staging-server.js";
    import { loadConfiguredVerificationRuntime } from "./dist/server.js";
    assertStagingLaunchPolicy(process.env);
    const { runtime, callbackKey } = loadConfiguredVerificationRuntime(process.env);
    if (!runtime || runtime.providerAdapters.length !== 0 ||
        runtime.coverageRegistry.entries.some(entry => entry.status === "live")) {
      throw new Error("Catalogue-only staging policy validation failed.");
    }
    callbackKey?.fill(0);
    process.stdout.write("MTS catalogue-only staging configuration passed validation.\\n");
  '

cleanup_failed_start() {
  local status=$?
  if [[ "$status" -ne 0 ]]; then
    docker rm --force "$api_container" "$parser_container" >/dev/null 2>&1 || true
    docker volume rm "$ipc_volume" >/dev/null 2>&1 || true
    docker network rm "$network" >/dev/null 2>&1 || true
  fi
}
trap cleanup_failed_start EXIT

docker network inspect "$network" >/dev/null 2>&1 || docker network create --internal "$network" >/dev/null
if ! docker volume inspect "$ipc_volume" >/dev/null 2>&1; then
  docker volume create --driver local \
    --opt type=tmpfs --opt device=tmpfs \
    --opt o=size=16m,uid=65532,gid=65532,mode=0700 \
    "$ipc_volume" >/dev/null
fi
volume_config="$(docker volume inspect --format '{{.Driver}}|{{index .Options "type"}}|{{index .Options "device"}}|{{index .Options "o"}}' "$ipc_volume")"
if [[ "$volume_config" != "local|tmpfs|tmpfs|size=16m,uid=65532,gid=65532,mode=0700" ]]; then
  echo "MTS staging parser IPC volume must be a 16 MiB tmpfs owned by UID/GID 65532." >&2
  exit 1
fi

# Replace only this staging profile. The production-qualification containers
# and the existing MTS runtime are deliberately untouched.
docker rm --force "$api_container" "$parser_container" >/dev/null 2>&1 || true

docker run --detach --name "$parser_container" \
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
  if docker exec "$parser_container" /nodejs/bin/node -e \
    "const fs=require('node:fs');const s=fs.lstatSync('$socket');process.exit(s.isSocket()&&s.uid===65532&&(s.mode&511)===384?0:1)" \
    >/dev/null 2>&1; then
    parser_ready=true
    break
  fi
  sleep 1
done
if [[ "$parser_ready" != true ]]; then
  docker rm --force "$parser_container" >/dev/null 2>&1 || true
  echo "MTS staging parser did not create its protected IPC socket." >&2
  exit 1
fi

docker run --detach --name "$api_container" \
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
  --env-file "$env_file" \
  --env NODE_ENV=staging \
  --env METADUSK_VERIFICATION_STAGING_APPROVED=true \
  --env SMILE_ID_ENVIRONMENT=sandbox \
  --env METADUSK_ABUSE_CONTROL_MODE=process-local-single-instance \
  --env METADUSK_PARSER_SOCKET="$socket" \
  --env PORT=8080 --env HOST=0.0.0.0 \
  --entrypoint /nodejs/bin/node "$METADUSK_VERIFICATION_IMAGE" \
  dist/staging-server.js >/dev/null

# Optionally join the already-existing private Cloudflare Tunnel network. No host port is
# published; the API remains reachable only through the existing private connector.
if [[ -n "${METADUSK_MTS_TUNNEL_NETWORK:-}" ]]; then
  tunnel_network="$METADUSK_MTS_TUNNEL_NETWORK"
  tunnel_connector="${METADUSK_MTS_TUNNEL_CONNECTOR:-metadusk-identity-vpc-cloudflared}"
  if [[ "$(docker network inspect --format '{{.Internal}}' "$tunnel_network" 2>/dev/null || true)" != "true" ]]; then
    echo "MTS tunnel network must already exist and be marked internal." >&2
    exit 1
  fi
  if ! docker inspect --format '{{json .NetworkSettings.Networks}}' "$tunnel_connector" 2>/dev/null | grep -Fq "\"$tunnel_network\""; then
    echo "The existing Cloudflare Tunnel connector is not attached to the requested private network." >&2
    exit 1
  fi
  docker network connect "$tunnel_network" "$api_container"
  private_api_ip="$(docker inspect --format "{{(index .NetworkSettings.Networks \"$tunnel_network\").IPAddress}}" "$api_container")"
  if [[ ! "$private_api_ip" =~ ^[0-9]{1,3}(\.[0-9]{1,3}){3}$ ]]; then
    echo "Could not determine the private MTS staging API address." >&2
    exit 1
  fi
  echo "MTS staging API attached to existing private tunnel network at $private_api_ip:8080; no host port published."
fi

api_ready=false
for attempt in $(seq 1 40); do
  if [[ "$(docker inspect --format '{{.State.Health.Status}}' "$api_container" 2>/dev/null || true)" == "healthy" ]]; then
    api_ready=true
    break
  fi
  if [[ "$(docker inspect --format '{{.State.Running}}' "$api_container" 2>/dev/null || true)" != "true" ]]; then
    break
  fi
  sleep 1
done
if [[ "$api_ready" != true ]]; then
  echo "MTS catalogue-only staging API did not become healthy." >&2
  exit 1
fi

# Verify parser readiness and confirm that verification remains unavailable.
docker exec "$api_container" /nodejs/bin/node --input-type=module -e '
  const checks = [["/health/live",200],["/health/ready",200],["/health/parser-ready",200],["/health/verification-ready",503]];
  for (const [path, expected] of checks) {
    const response = await fetch("http://127.0.0.1:8080"+path);
    if (response.status !== expected) throw new Error("Unexpected MTS staging status for "+path+": "+response.status);
  }
  process.stdout.write("MTS staging health/parser checks passed; verification routes remain disabled.\\n");
'

echo "MTS catalogue-only staging runtime is healthy on an internal Docker network. No provider or country route is enabled."
