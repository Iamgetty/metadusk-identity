import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createAccountSecurityRateLimiter, customerRateLimitSubjectDigest } from '../src/trademate-postgres-rate-limiter.mjs';

test('customer limiter hashes account subjects and uses IP only as fallback', () => {
  const digest = customerRateLimitSubjectDigest('email:opaque-hash');
  assert.match(digest, /^[0-9a-f]{64}$/);
  assert.notEqual(digest, 'email:opaque-hash');
  assert.equal(customerRateLimitSubjectDigest(null, { ipAddress: '192.0.2.1' }).length, 64);
  assert.equal(customerRateLimitSubjectDigest(null, {}), null);
  assert.equal(customerRateLimitSubjectDigest('x'.repeat(1025)), null);
});

test('TradeMate limiter requires verified TLS and delegates atomic limits to the customer DB', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'mdi-rate-limit-'));
  const caPath = join(directory, 'customer-ca.pem');
  await writeFile(caPath, '-----BEGIN CERTIFICATE-----\\nTEST\\n-----END CERTIFICATE-----\\n');
  let poolErrorHandler;
  class FakePool {
    constructor(options) { this.options = options; this.calls = []; FakePool.instance = this; }
    on(event, handler) { assert.equal(event, 'error'); poolErrorHandler = handler; }
    async query(sql, values) {
      this.calls.push({ sql, values });
      if (sql.includes('to_regprocedure')) return { rowCount: 1, rows: [{ available: true }] };
      return { rowCount: 1, rows: [{ allowed: true }] };
    }
    async end() { this.closed = true; }
  }
  try {
    await assert.rejects(
      createAccountSecurityRateLimiter({ env: { TRADEMATE_IDENTITY_DATABASE_URL: 'postgres://customer/db', TRADEMATE_IDENTITY_PGSSLMODE: 'require' }, PoolClass: FakePool }),
      /TLS verify-full/,
    );
    const limiter = await createAccountSecurityRateLimiter({
      env: {
        TRADEMATE_IDENTITY_DATABASE_URL: 'postgres://customer/db',
        TRADEMATE_IDENTITY_PGSSLMODE: 'verify-full',
        TRADEMATE_IDENTITY_PGSSLROOTCERT: caPath,
        TRADEMATE_IDENTITY_PGSSL_SERVERNAME: 'trademate-db.example.test',
      },
      PoolClass: FakePool,
    });
    assert.equal(FakePool.instance.options.ssl.rejectUnauthorized, true);
    assert.equal(FakePool.instance.options.ssl.servername, 'trademate-db.example.test');
    assert.equal(typeof poolErrorHandler, 'function');
    let assumedRole = false;
    await FakePool.instance.options.onConnect({ query: async sql => { assumedRole = sql === 'SET ROLE trademate_identity'; } });
    assert.equal(assumedRole, true, 'each connection must explicitly assume the restricted NOINHERIT capability role');
    assert.equal(await limiter({ action: 'authentication_login', subject: 'email:abc' }), true);
    assert.equal(FakePool.instance.calls[0].values[0], 'authentication_login');
    assert.match(FakePool.instance.calls[0].values[1], /^[0-9a-f]{64}$/);
    assert.equal(await limiter({ action: 'unlisted_action', subject: 'x' }), false);
    assert.equal(FakePool.instance.calls.length, 1);
    assert.equal(await limiter.healthCheck(), true);
    await limiter.close();
    assert.equal(FakePool.instance.closed, true);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
