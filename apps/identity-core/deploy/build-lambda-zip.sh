#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../../.." && pwd)"
APP_DIR="$ROOT/apps/identity-core"
OUTPUT_DIR="$APP_DIR/dist"
STAGE="$(mktemp -d)"
trap 'rm -rf "$STAGE"' EXIT

command -v node >/dev/null 2>&1 || { echo "Node.js is required." >&2; exit 1; }
command -v npm >/dev/null 2>&1 || { echo "npm is required." >&2; exit 1; }
command -v zip >/dev/null 2>&1 || { echo "zip is required." >&2; exit 1; }

node -e 'if (Number(process.versions.node.split(".")[0]) < 24) process.exit(1)' || {
  echo "Node.js 24 or later is required." >&2
  exit 1
}

cd "$APP_DIR"
npm ci --omit=dev --no-audit --no-fund

mkdir -p "$STAGE/apps/identity-core" "$OUTPUT_DIR"
cp -R src scripts adapters node_modules package.json package-lock.json "$STAGE/apps/identity-core/"
mkdir -p "$STAGE/certs"
if [[ -d "$APP_DIR/certs" ]]; then cp -R "$APP_DIR/certs/." "$STAGE/certs/"; fi

cat > "$STAGE/run.sh" <<'RUN'
#!/bin/sh
set -eu
cd /var/task/apps/identity-core
node scripts/self-hosted-preflight.mjs
exec node src/index.mjs
RUN
chmod 0755 "$STAGE/run.sh"

rm -f "$OUTPUT_DIR/metadusk-identity-lambda.zip"
(cd "$STAGE" && zip -qr "$OUTPUT_DIR/metadusk-identity-lambda.zip" .)

node -e 'const fs=require("node:fs"); const p=process.argv[1]; const s=fs.statSync(p).size; console.log("Lambda package:", p, "bytes:", s); if(s>50*1024*1024){console.error("ZIP exceeds the 50 MB direct-upload limit.");process.exit(1)}' "$OUTPUT_DIR/metadusk-identity-lambda.zip"
