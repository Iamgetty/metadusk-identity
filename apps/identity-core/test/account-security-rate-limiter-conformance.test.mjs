import assert from 'node:assert/strict';
import test from 'node:test';
import { runAccountSecurityRateLimiterConformance, runAccountSecurityRateLimiterRestartConformance } from '../src/account-security-rate-limiter-conformance.mjs';

function fixture(buckets = new Map()) {
  const limits = { authentication_login: { subject: 10, ip: 30 }, password_reset_request: { subject: 5, ip: 30 } };
  const limiter = async ({ action, subject, requestContext }) => {
    const policy = limits[action];
    if (!policy) throw new TypeError('unknown action');
    let allowed = true;
    for (const [scope, value, limit] of [
      ['subject', subject, policy.subject],
      ['ip', requestContext.ipAddress, policy.ip],
    ]) {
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

const base = {
  tenantId: 'mdi-conformance-rate-limiter',
  expectedSubject: 'synthetic-rate-test',
  allowTestWrites: true,
};

test('rate limiter conformance verifies atomic subject limits and reports no synthetic identifiers', async () => {
  const buckets = new Map();
  const limiter = fixture(buckets);
  const independentLimiter = fixture(buckets);
  const report = await runAccountSecurityRateLimiterConformance({ ...base, limiter, independentLimiter });
  assert.equal(report.passed, true, JSON.stringify(report.checks.filter(item => !item.passed)));
  for (const id of [
    'provider-contract', 'provider-health-primary', 'provider-health-independent', 'authentication-login-atomic-limit',
    'password-reset-ip-limit', 'password-reset-subject-limit', 'unknown-action-rejected',
  ]) assert.equal(report.checks.find(item => item.id === id)?.passed, true, id);
  assert.equal(JSON.stringify(report).includes(base.tenantId), false);
  assert.equal(JSON.stringify(report).includes(base.expectedSubject), false);
  assert.equal(JSON.stringify(report).includes('198.51.100.'), false);
});

test('rate limiter conformance refuses writes without explicit authorization', async () => {
  const report = await runAccountSecurityRateLimiterConformance({
    ...base, limiter: fixture(), independentLimiter: fixture(), allowTestWrites: false,
  });
  assert.equal(report.passed, false);
  assert.equal(report.checks[0].id, 'isolated-test-write-authorization');
});

test('rate limiter conformance requires a provider health check by default', async () => {
  const limiter = fixture();
  const independentLimiter = fixture();
  delete limiter.healthCheck;
  delete independentLimiter.healthCheck;
  const report = await runAccountSecurityRateLimiterConformance({ ...base, limiter, independentLimiter });
  assert.equal(report.passed, false);
  assert.equal(report.checks.find(item => item.id === 'provider-health-primary')?.passed, false);
  assert.equal(report.checks.find(item => item.id === 'provider-health-independent')?.passed, false);
});

test('rate limiter conformance rejects a false provider health check', async () => {
  const limiter = fixture();
  const independentLimiter = fixture();
  limiter.healthCheck = async () => false;
  independentLimiter.healthCheck = async () => false;
  const report = await runAccountSecurityRateLimiterConformance({ ...base, limiter, independentLimiter });
  assert.equal(report.passed, false);
  assert.equal(report.checks.find(item => item.id === 'provider-health-primary')?.passed, false);
});

test('rate limiter conformance rejects non-synthetic tenant or subject before calling provider', async () => {
  let calls = 0;
  const limiter = Object.assign(async () => { calls += 1; return true; }, { healthCheck: async () => true });
  const report = await runAccountSecurityRateLimiterConformance({
    ...base, tenantId: 'customer-production', limiter,
  });
  assert.equal(report.passed, false);
  assert.equal(report.checks[0].id, 'synthetic-fixtures');
  assert.equal(calls, 0);
});


test('rate limiter conformance requires a second independent client', async () => {
  const report = await runAccountSecurityRateLimiterConformance({ ...base, limiter: fixture() });
  assert.equal(report.passed, false);
  assert.equal(report.checks[0].id, 'provider-contract');
});

test('rate limiter conformance detects independent clients that do not share atomic authority', async () => {
  const report = await runAccountSecurityRateLimiterConformance({
    ...base, limiter: fixture(new Map()), independentLimiter: fixture(new Map()),
  });
  assert.equal(report.passed, false);
  assert.equal(report.checks.find(item => item.id === 'authentication-login-atomic-limit')?.passed, false);
});


test('rate limiter restart conformance requires counters to survive client replacement', async () => {
  const shared = new Map();
  const before = fixture(shared);
  const after = fixture(shared);
  const report = await runAccountSecurityRateLimiterRestartConformance({
    limiter: before,
    restartLimiterFactory: async () => after,
    tenantId: 'mdi-conformance-restart',
    expectedSubject: 'synthetic-restart',
    allowTestWrites: true,
  });
  assert.equal(report.passed, true, JSON.stringify(report.checks));
});

test('rate limiter restart conformance rejects process-local counters', async () => {
  const before = fixture(new Map());
  const after = fixture(new Map());
  const report = await runAccountSecurityRateLimiterRestartConformance({
    limiter: before,
    restartLimiterFactory: async () => after,
    tenantId: 'mdi-conformance-restart',
    expectedSubject: 'synthetic-restart',
    allowTestWrites: true,
  });
  assert.equal(report.passed, false);
  assert.equal(report.checks.find(x => x.id === 'restart-counter-durability')?.passed, false);
});
