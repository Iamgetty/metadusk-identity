import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtempSync, writeFileSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

test('rate-limiter conformance CLI is staging-only and requires explicit synthetic-write authorization', () => {
  const directory = mkdtempSync(join(tmpdir(), 'mdi-rate-limit-conformance-'));
  const modulePath = join(directory, 'provider.mjs');
  const scriptPath = fileURLToPath(new URL('../scripts/run-account-security-rate-limiter-conformance.mjs', import.meta.url));
  const markerPath = join(directory, 'provider-loaded');
  writeFileSync(modulePath, `
    import { writeFileSync } from 'node:fs';
    writeFileSync(${JSON.stringify(markerPath)}, 'loaded');
    const buckets = new Map();
    export function createAccountSecurityRateLimiter() {
      const limiter = async ({ action, subject, requestContext }) => {
        const policy = action === 'authentication_login' ? { subject: 10, ip: 30 } :
          action === 'password_reset_request' ? { subject: 5, ip: 30 } : null;
        if (!policy) throw new TypeError('unknown action');
        let allowed = true;
        for (const [scope, value, limit] of [['subject', subject, policy.subject], ['ip', requestContext.ipAddress, policy.ip]]) {
          const key = action + ':' + scope + ':' + value;
          const count = (buckets.get(key) ?? 0) + 1;
          buckets.set(key, count);
          if (count > limit) allowed = false;
        }
        return allowed;
      };
      limiter.healthCheck = async () => true;
      return limiter;
    }
  `);
  const env = {
    ...process.env,
    NODE_ENV: 'staging',
    IDENTITY_CONFORMANCE_RATE_LIMITER_MODULE: modulePath,
    IDENTITY_CONFORMANCE_TENANT_ID: 'mdi-conformance-cli',
    IDENTITY_CONFORMANCE_RATE_LIMIT_SUBJECT: 'synthetic-cli',
    IDENTITY_ALLOW_CONFORMANCE_RATE_LIMIT_WRITES: 'false',
  };
  try {
    const denied = spawnSync(process.execPath, [scriptPath], { env, encoding: 'utf8' });
    assert.equal(denied.status, 1);
    assert.match(denied.stderr, /conformance failed/);
    assert.equal(existsSync(markerPath), false);
    const production = spawnSync(process.execPath, [scriptPath], {
      env: { ...env, NODE_ENV: 'production', IDENTITY_ALLOW_CONFORMANCE_RATE_LIMIT_WRITES: 'true' },
      encoding: 'utf8',
    });
    assert.equal(production.status, 1);
    assert.match(production.stderr, /conformance failed/);
    assert.equal(existsSync(markerPath), false);
    const invalidTenant = spawnSync(process.execPath, [scriptPath], {
      env: { ...env, IDENTITY_ALLOW_CONFORMANCE_RATE_LIMIT_WRITES: 'true', IDENTITY_CONFORMANCE_TENANT_ID: 'customer-live' },
      encoding: 'utf8',
    });
    assert.equal(invalidTenant.status, 1);
    assert.equal(existsSync(markerPath), false);
    const passed = spawnSync(process.execPath, [scriptPath], {
      env: { ...env, IDENTITY_ALLOW_CONFORMANCE_RATE_LIMIT_WRITES: 'true' },
      encoding: 'utf8',
    });
    assert.equal(passed.status, 0, passed.stderr);
    const report = JSON.parse(passed.stdout);
    assert.equal(report.passed, true, JSON.stringify(report.checks.filter(item => !item.passed)));
    assert.equal(existsSync(markerPath), true);
    assert.equal(passed.stdout.includes('mdi-conformance-cli'), false);
    assert.equal(passed.stdout.includes('synthetic-cli'), false);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
