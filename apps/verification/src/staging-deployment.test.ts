import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const startScript = await readFile(new URL('../deploy/start-mts-staging-runtime.sh', import.meta.url), 'utf8');
const stopScript = await readFile(new URL('../deploy/stop-mts-staging-runtime.sh', import.meta.url), 'utf8');

test('MTS staging deployment uses the explicit sandbox-only entrypoint and approval gate', () => {
  assert.match(startScript, /METADUSK_VERIFICATION_IMAGE/);
  assert.match(startScript, /@sha256:\[a-f0-9\]\{64\}/);
  assert.match(startScript, /\^sha256:\[a-f0-9\]\{64\}\$/);
  assert.match(startScript, /immutable local image ID or registry digest/);
  assert.match(startScript, /NODE_ENV=staging/);
  assert.match(startScript, /METADUSK_VERIFICATION_STAGING_APPROVED=true/);
  assert.match(startScript, /Set METADUSK_VERIFICATION_STAGING_APPROVED=true/);
  assert.match(startScript, /SMILE_ID_ENVIRONMENT=sandbox/);
  assert.match(startScript, /dist\/staging-server\.js/);
  assert.doesNotMatch(startScript, /^\s*dist\/server\.js\s*$/m);
});

test('MTS catalogue-only staging requires OIDC and coverage config but rejects provider activation', () => {
  assert.match(startScript, /METADUSK_OIDC_ISSUERS_JSON/);
  assert.match(startScript, /METADUSK_COVERAGE_REGISTRY_JSON/);
  assert.match(startScript, /runtime\.providerAdapters\.length !== 0/);
  assert.match(startScript, /entry\.status === "live"/);
  assert.match(startScript, /SMILE_ID_BASIC_KYC_ADAPTER_ENABLED=true/);
  assert.match(startScript, /METADUSK_ASYNC_PROVIDER_CONFIG_FILE/);
  assert.doesNotMatch(startScript, /--env\s+SMILE_ID_(?:API_KEY|PARTNER_ID)=|--env\s+AWS_SECRET_ACCESS_KEY=/);
});

test('MTS parser remains isolated and API has no published host port', () => {
  assert.match(startScript, /--network none/);
  assert.match(startScript, /docker network create --internal "\$network"/);
  assert.match(startScript, /--network "\$network"/);
  assert.match(startScript, /--mount "type=volume,source=\$ipc_volume/);
  assert.match(startScript, /--opt type=tmpfs/);
  assert.match(startScript, /size=16m,uid=65532,gid=65532,mode=0700/);
  assert.doesNotMatch(startScript, /--network host/);
  assert.doesNotMatch(startScript, /--publish|\s-p\s/);
  assert.doesNotMatch(startScript, /--mount type=bind/);
});

test('MTS staging cleanup cannot stop the existing qualification or production containers', () => {
  assert.match(stopScript, /mts-staging-api/);
  assert.match(stopScript, /mts-staging-parser-sidecar/);
  assert.match(stopScript, /mts-staging-parser-ipc/);
  assert.doesNotMatch(stopScript, /mts-production-qualification|mts-parser-sidecar/);
});
