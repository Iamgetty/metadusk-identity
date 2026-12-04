#!/usr/bin/env bash
set -euo pipefail

docker rm --force mts-production-qualification mts-parser-sidecar >/dev/null 2>&1 || true
rm -f -- /run/metadusk-mts-secrets/smile-id.json
rmdir --ignore-fail-on-non-empty /run/metadusk-mts-secrets 2>/dev/null || true
echo "MTS containers stopped and transient sandbox credential file unlinked."
