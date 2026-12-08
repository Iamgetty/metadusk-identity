import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const script = fileURLToPath(new URL('../scripts/run-trademate-customer-auth-conformance.mjs', import.meta.url));

test('TradeMate authentication conformance refuses production before provider access', () => {
  const result = spawnSync(process.execPath, [script], {
    encoding: 'utf8',
    env: {
      PATH: process.env.PATH,
      NODE_ENV: 'production',
      IDENTITY_TRADEMATE_AUTH_CONFORMANCE_APPROVED: 'true',
      IDENTITY_ALLOW_CONFORMANCE_WRITES: 'true',
    },
  });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /restricted to staging or test/);
});

test('TradeMate authentication conformance requires explicit synthetic-write authorization', () => {
  const result = spawnSync(process.execPath, [script], {
    encoding: 'utf8',
    env: {
      PATH: process.env.PATH,
      NODE_ENV: 'staging',
      IDENTITY_CUSTOMER_TENANT_ID: 'mdi-conformance-test',
      IDENTITY_TRADEMATE_CONFORMANCE_EMAIL: 'identity-test@example.invalid',
      IDENTITY_TRADEMATE_CONFORMANCE_SUBJECT: '123e4567-e89b-42d3-a456-426614174000',
      IDENTITY_TRADEMATE_CONFORMANCE_PASSWORD: 'synthetic-test-password-123',
    },
  });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /Explicit authorization/);
});
