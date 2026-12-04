import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';

const root = resolve(fileURLToPath(new URL('../../..', import.meta.url)));
const release = await readFile(resolve(root, 'docs/operations/CONTROLLED-PRODUCTION-RELEASE.md'), 'utf8');
const smoke = await readFile(resolve(root, 'docs/operations/PRODUCTION-SMOKE-TEST-PLAN.md'), 'utf8');

test('owner-authorized production release remains technically gated and attributable', () => {
  assert.match(release, /No production deployment, route activation/i);
  assert.match(release, /project owner has explicitly granted production release authorization/i);
  assert.match(release, /exact release SHA, artifact digest, configuration revision/i);
  assert.match(release, /separate change, not an automatic consequence/i);
  assert.match(release, /If any item is missing, keep the route disabled/i);
  assert.match(release, /Current disposition: production release authorization granted/i);
  assert.match(release, /execution remains blocked pending technical entry criteria/i);
});

test('rollback never reverts security-critical identity and revocation state', () => {
  assert.match(release, /Never restore an older identity\/metadata snapshot/i);
  assert.match(release, /Never restore a compromised signing key/i);
  assert.match(release, /keep authentication\/token issuance and verification routes disabled/i);
});

test('smoke tests use synthetic data and verify disabled route before activation', () => {
  assert.match(smoke, /No production smoke test has been run or authorized/i);
  assert.match(smoke, /synthetic accounts and non-production evidence only/i);
  assert.match(smoke, /route returns the approved 503 disabled response/i);
  assert.match(smoke, /no evidence is sent to any external provider/i);
  assert.match(smoke, /immediate FAIL and STOP/i);
});
