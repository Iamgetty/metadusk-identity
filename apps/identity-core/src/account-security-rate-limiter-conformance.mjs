import { randomBytes, randomUUID } from 'node:crypto';

const SYNTHETIC_TENANT = /^mdi-conformance-[a-z0-9][a-z0-9-]{0,80}$/;
const SYNTHETIC_SUBJECT = /^(?:synthetic|conformance)-[A-Za-z0-9._:-]{1,100}$/;
const TEST_NET_PREFIX = '198.51.100.';

/**
 * Qualifies an atomic, shared account-security rate limiter using only
 * synthetic subjects and TEST-NET IP addresses. The provider stores hashed
 * bucket keys with bounded expiry; no raw subject or address is reported.
 *
 * This runner deliberately does not claim that process-local maps are
 * distributed. It must be executed against the actual isolated staging
 * provider to produce integration evidence.
 */
export async function runAccountSecurityRateLimiterConformance({
  limiter,
  tenantId,
  expectedSubject,
  allowTestWrites = false,
  requireHealthCheck = true,
}) {
  const runId = randomUUID();
  const checks = [];
  const record = (id, passed, detail) => {
    checks.push(Object.freeze({ id, passed: passed === true, detail }));
    return passed === true;
  };
  const report = () => Object.freeze({
    runId,
    passed: checks.length > 0 && checks.every(check => check.passed),
    checks: Object.freeze([...checks]),
  });

  if (allowTestWrites !== true) {
    record('isolated-test-write-authorization', false,
      'Explicit authorization for synthetic rate-limit writes is required.');
    return report();
  }
  if (typeof tenantId !== 'string' || !SYNTHETIC_TENANT.test(tenantId) ||
      typeof expectedSubject !== 'string' || !SYNTHETIC_SUBJECT.test(expectedSubject)) {
    record('synthetic-fixtures', false,
      'A reserved conformance tenant and a synthetic subject are required.');
    return report();
  }
  if (typeof limiter !== 'function') {
    record('provider-contract', false, 'The configured account-security rate limiter must be a function.');
    return report();
  }
  record('provider-contract', true,
    'The configured account-security rate limiter exposes the required callable contract.');

  if (typeof limiter.healthCheck === 'function') {
    try {
      record('provider-health', (await limiter.healthCheck()) === true,
        'The distributed rate-limiter health check must return exactly true.');
    } catch {
      record('provider-health', false, 'The distributed rate-limiter health check failed.');
    }
  } else {
    record('provider-health', !requireHealthCheck,
      requireHealthCheck ? 'A distributed rate-limiter health check is required but not implemented.' :
        'Optional distributed rate-limiter health check is not implemented.');
  }

  const address = () => TEST_NET_PREFIX + (randomBytes(1)[0] % 254 + 1);
  const subject = tenantId + ':' + expectedSubject + ':' + runId;
  const invoke = async (action, key, ipAddress) => {
    try {
      const result = await limiter({
        action,
        subject: key,
        requestContext: { ipAddress },
      });
      return result === true || result === false ? result : null;
    } catch {
      return null;
    }
  };

  try {
    const loginAddress = address();
    const loginResults = await Promise.all(Array.from({ length: 11 }, () =>
      invoke('authentication_login', subject, loginAddress)));
    const allowedLogins = loginResults.filter(value => value === true).length;
    const deniedLogins = loginResults.filter(value => value === false).length;
    record('authentication-login-atomic-limit', allowedLogins === 10 && deniedLogins === 1,
      'Eleven concurrent login attempts for one synthetic subject produce exactly ten allowed and one denied result.');

    const recoveryAddress = address();
    const recoveryResults = await Promise.all(Array.from({ length: 6 }, (_, index) =>
      invoke('password_reset_request', subject + ':recovery:' + index, recoveryAddress)));
    const allowedRecovery = recoveryResults.filter(value => value === true).length;
    const deniedRecovery = recoveryResults.filter(value => value === false).length;
    record('password-reset-ip-limit', allowedRecovery === 6 && deniedRecovery === 0,
      'Six distinct synthetic subjects remain below the configured per-IP password-reset threshold.');

    const recoverySubject = subject + ':same-recovery-subject';
    const subjectRecovery = await Promise.all(Array.from({ length: 6 }, () =>
      invoke('password_reset_request', recoverySubject, address())));
    record('password-reset-subject-limit',
      subjectRecovery.filter(value => value === true).length === 5 &&
      subjectRecovery.filter(value => value === false).length === 1,
      'Six concurrent password-reset requests for one synthetic subject produce exactly five allowed and one denied result.');

    const invalidActionRejected = await limiter({
      action: 'mdi_conformance_invalid_action',
      subject,
      requestContext: { ipAddress: address() },
    }).then(() => false, () => true);
    record('unknown-action-rejected', invalidActionRejected,
      'Unknown rate-limit actions are rejected instead of silently bypassing a policy.');
  } catch {
    record('rate-limit-execution', false,
      'The isolated rate-limit policy checks could not be completed.');
  }

  return report();
}
