#!/usr/bin/env bash
set -euo pipefail

image=metadusk-verification:arm64-ci
network=mts-parser-api-arm64-ci
volume=mts-parser-ipc-arm64-ci
parser=mts-parser-sidecar-arm64-qualification
service_container=mts-api-arm64-qualification
secret_dir=/run/metadusk-mts-secrets-arm64-ci

cleanup() {
  docker rm --force "$service_container" "$parser" >/dev/null 2>&1 || true
  docker network rm "$network" >/dev/null 2>&1 || true
  docker volume rm "$volume" >/dev/null 2>&1 || true
  sudo rm -rf "$secret_dir" >/dev/null 2>&1 || true
}
trap cleanup EXIT

actual_arch="$(uname -m)"
if [ "$actual_arch" != "aarch64" ]; then
  echo "Expected native AArch64 runner, received $actual_arch"
  exit 1
fi

docker build --pull --file apps/verification/Dockerfile --tag "$image" .
image_arch="$(docker image inspect "$image" --format '{{.Os}}/{{.Architecture}}')"
if [ "$image_arch" != "linux/arm64" ]; then
  echo "Expected linux/arm64 MTS image, received $image_arch"
  exit 1
fi

sudo install -d -o 65532 -g 65532 -m 0700 "$secret_dir"
printf '{"partner_id":"9691","api%s":"%s" }\n' '_key' 'synthetic' | sudo tee "$secret_dir/smile-id.json" >/dev/null
sudo chown 65532:65532 "$secret_dir/smile-id.json"
sudo chmod 0400 "$secret_dir/smile-id.json"

docker network create --internal "$network" >/dev/null
docker volume create --driver local \
  --opt type=tmpfs --opt device=tmpfs \
  --opt o=size=16m,uid=65532,gid=65532,mode=0700 "$volume" >/dev/null

docker run --detach --name "$parser" \
  --network none \
  --no-healthcheck \
  --read-only \
  --tmpfs /tmp:rw,noexec,nosuid,nodev,size=16m \
  --cap-drop ALL \
  --security-opt no-new-privileges:true \
  --ulimit core=0:0 --ulimit nofile=64:64 \
  --pids-limit 32 --memory 512m --memory-swap 512m --cpus 1 \
  --log-driver none --user 65532:65532 \
  --mount "type=volume,source=$volume,target=/run/metadusk-evidence-parser,volume-nocopy" \
  --env METADUSK_PARSER_SOCKET=/run/metadusk-evidence-parser/parser.sock \
  --env METADUSK_PARSER_LAUNCHER=/app/evidence-parser-launcher \
  --entrypoint /nodejs/bin/node "$image" dist/evidence-parser-supervisor.js >/dev/null

for attempt in $(seq 1 30); do
  if docker exec "$parser" /nodejs/bin/node -e "const s=require('node:fs').lstatSync('/run/metadusk-evidence-parser/parser.sock');if(!s.isSocket()||s.uid!==65532||(s.mode&511)!==384)process.exit(1)" >/dev/null 2>&1; then break; fi
  sleep 1
done
docker exec "$parser" /nodejs/bin/node -e "const fs=require('node:fs');const p='/run/metadusk-evidence-parser';const s=fs.lstatSync(p+'/parser.sock');const f=fs.statfsSync(p);const m=fs.readFileSync('/proc/self/mountinfo','utf8').split('\n').find(x=>x.includes(p));if(!s.isSocket()||s.uid!==65532||(s.mode&511)!==384||f.type!==0x01021994||f.blocks*f.bsize>16*1024*1024||!m?.includes('- tmpfs tmpfs'))process.exit(1);console.log('PASS: ARM64 parser socket is UID 65532/mode 0600 on a 16 MiB tmpfs')"

docker run --detach --name "$service_container" \
  --network "$network" --network-alias mts \
  --read-only \
  --tmpfs /tmp:rw,noexec,nosuid,nodev,size=16m \
  --cap-drop ALL \
  --security-opt no-new-privileges:true \
  --ulimit core=0:0 \
  --pids-limit 32 --memory 512m --memory-swap 512m --cpus 1 \
  --log-driver none --user 65532:65532 \
  --mount "type=volume,source=$volume,target=/run/metadusk-evidence-parser,volume-nocopy" \
  --mount "type=bind,source=$secret_dir,target=/run/metadusk-secrets,readonly" \
  --env NODE_ENV=production \
  --env METADUSK_PARSER_SOCKET=/run/metadusk-evidence-parser/parser.sock \
  --env SMILE_ID_CREDENTIALS_FILE=/run/metadusk-secrets/smile-id.json \
  --env SMILE_ID_ENVIRONMENT=sandbox \
  "$image" >/dev/null

for attempt in $(seq 1 40); do
  if docker exec "$service_container" /nodejs/bin/node -e "fetch('http://127.0.0.1:8080/health/live').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))" >/dev/null 2>&1; then break; fi
  sleep 1
done
docker exec "$service_container" /nodejs/bin/node -e "fetch('http://127.0.0.1:8080/health/live').then(r=>{if(!r.ok)process.exit(1);console.log('PASS: ARM64 API is live with synthetic sandbox credentials')}).catch(e=>{console.error(e);process.exit(1)})"

docker inspect "$parser" "$service_container" | node --input-type=commonjs -e '
  const assert = require("node:assert/strict");
  let input = "";
  process.stdin.setEncoding("utf8");
  process.stdin.on("data", chunk => input += chunk);
  process.stdin.on("end", () => {
    const [parser, api] = JSON.parse(input);
    for (const c of [parser, api]) {
      assert.equal(c.Config.User, "65532:65532");
      assert.equal(c.HostConfig.ReadonlyRootfs, true);
      assert.deepEqual(c.HostConfig.CapDrop, ["ALL"]);
      assert.ok(c.HostConfig.SecurityOpt.includes("no-new-privileges:true"));
      assert.equal(c.HostConfig.Memory, 512 * 1024 * 1024);
      assert.equal(c.HostConfig.MemorySwap, 512 * 1024 * 1024);
      assert.equal(c.HostConfig.PidsLimit, 32);
      assert.equal(c.HostConfig.LogConfig.Type, "none");
      assert.equal(c.Mounts.some(m => m.Type === "bind" && m.Destination !== "/run/metadusk-secrets"), false);
    }
    assert.equal(parser.HostConfig.NetworkMode, "none");
    assert.equal(api.HostConfig.NetworkMode, "mts-parser-api-arm64-ci");
    console.log("PASS: ARM64 parser has no network; API is internal-only; both containers are bounded and read-only.");
  });
'

pdf_base64="$(node --input-type=module -e 'import("./apps/verification/test/synthetic-pdf.mjs").then(m => process.stdout.write(m.createSyntheticPdf().toString("base64")))' )"
docker exec --env "MTS_SYNTHETIC_PDF=$pdf_base64" "$service_container" /nodejs/bin/node -e '
  import("./dist/evidence-validation-process.js").then(async m => {
    const accepted = await m.validateEvidenceInIsolatedProcess([{ type: "selfie", mediaType: "application/pdf", data: process.env.MTS_SYNTHETIC_PDF }]);
    if (accepted !== true) throw new Error("synthetic PDF was not accepted by the ARM64 parser");
    const malformed = await m.validateEvidenceInIsolatedProcess([{ type: "selfie", mediaType: "image/png", data: "AAAA" }]);
    if (malformed !== false) throw new Error("malformed synthetic evidence was not rejected by the ARM64 parser");
    console.log("PASS: ARM64 API helper validated synthetic PDF and rejected malformed evidence through the isolated parser.");
  }).catch(error => { process.stderr.write(String(error?.stack ?? error)); process.exitCode = 1; });
'

docker stop "$parser" >/dev/null
docker exec "$service_container" /nodejs/bin/node -e '
  import("./dist/evidence-validation-process.js").then(async m => {
    try {
      await m.validateEvidenceInIsolatedProcess([{ type: "selfie", mediaType: "image/png", data: "AAAA" }]);
      throw new Error("API accepted evidence while the ARM64 parser was stopped");
    } catch (error) {
      if (error.name !== "EvidenceParserUnavailableError") throw error;
      console.log("PASS: ARM64 API fails closed when the parser sidecar is stopped.");
    }
  }).catch(error => { process.stderr.write(String(error?.stack ?? error)); process.exitCode = 1; });
'
docker start "$parser" >/dev/null
for attempt in $(seq 1 30); do
  if docker exec "$parser" /nodejs/bin/node -e "const s=require('node:fs').lstatSync('/run/metadusk-evidence-parser/parser.sock');if(s.isSocket())process.exit(0);process.exit(1)" >/dev/null 2>&1; then break; fi
  sleep 1
done
docker exec "$service_container" /nodejs/bin/node -e '
  import("./dist/evidence-validation-process.js").then(async m => {
    const malformed = await m.validateEvidenceInIsolatedProcess([{ type: "selfie", mediaType: "image/png", data: "AAAA" }]);
    if (malformed !== false) throw new Error("ARM64 parser did not recover after restart");
    console.log("PASS: ARM64 parser socket recovered after restart.");
  }).catch(error => { process.stderr.write(String(error?.stack ?? error)); process.exitCode = 1; });
'

for container in "$parser" "$service_container"; do
  unexpected="$(docker diff "$container" | grep -Ev '^(C /run|A /run/metadusk-evidence-parser|A /run/metadusk-secrets)$' || true)"
  if [ -n "$unexpected" ]; then
    printf '%s\n' "$unexpected"
    echo "Unexpected container-layer write in $container."
    exit 1
  fi
done
echo "PASS: ARM64 parser and API have no unexpected container-layer writes."
