#!/usr/bin/env bash
set -euo pipefail

IMAGE="${1:-metadusk-verification:ci}"
# This is the verified linux/amd64 manifest for Trivy 0.69.3. Do not replace
# it with a floating tag or the compromised 0.69.4-0.69.6 Docker Hub releases.
SCANNER_IMAGE="ghcr.io/aquasecurity/trivy:0.69.3@sha256:7228e304ae0f610a1fad937baa463598cadac0c2ac4027cc68f3a8b997115689"

if ! docker image inspect "$IMAGE" >/dev/null 2>&1; then
  echo "Image not found: $IMAGE" >&2
  exit 2
fi

workdir="$(mktemp -d)"
# The pinned Distroless scanner runs as its non-root UID. Make only this
# ephemeral directory traversable and the exported archive readable.
chmod 0755 "$workdir"
cleanup() {
  rm -rf "$workdir"
}
trap cleanup EXIT

image_archive="$workdir/mts-runtime-image.tar"
echo "Exporting final runtime image for offline secret scanning..."
docker save --output "$image_archive" "$IMAGE"
chmod 0444 "$image_archive"

echo "Pulling the pinned Trivy scanner..."
docker pull "$SCANNER_IMAGE" >/dev/null

echo "Scanning image filesystem layers with Trivy secret rules (no Docker socket, scanner network disabled)..."
docker run --rm \
  --network none \
  --read-only \
  --tmpfs /tmp:rw,noexec,nosuid,nodev,size=512m \
  --cap-drop ALL \
  --security-opt no-new-privileges:true \
  --mount "type=bind,src=$image_archive,dst=/input/image.tar,readonly" \
  --entrypoint /usr/local/bin/trivy \
  "$SCANNER_IMAGE" \
  image --input /input/image.tar \
  --scanners secret \
  --exit-code 1 \
  --no-progress \
  --quiet \
  --cache-dir /tmp/trivy-cache

echo "PASS: Trivy reported no findings from its enabled secret rules in the scanned image layers."
