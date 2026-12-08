#!/bin/sh
set -eu

# The only path that bypasses delegated-provider preflight is the explicitly
# gated, non-durable Metadusk staging preview. index.mjs independently validates
# all preview invariants before constructing any runtime services.
if [ "${IDENTITY_STAGING_EPHEMERAL_PREVIEW:-false}" = "true" ]; then
  if [ "${NODE_ENV:-}" != "staging" ] ||
     [ "${IDENTITY_AUTHORITY:-}" != "metadusk" ] ||
     [ "${IDENTITY_PERSISTENCE:-}" != "memory" ] ||
     [ "${IDENTITY_AUTO_MIGRATE:-false}" = "true" ]; then
    echo "Ephemeral DII preview entrypoint requires staging, Metadusk authority, memory persistence and migrations disabled." >&2
    exit 1
  fi
  exec node src/index.mjs
fi

node scripts/self-hosted-preflight.mjs
exec node src/index.mjs
