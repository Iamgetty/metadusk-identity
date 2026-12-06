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
  independentLimiter,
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
  if (typeof limiter !== 'function' || typeof independentLimiter !== 'function' ||
      limiter === independentLimiter) {
    record('provider-contract', false,
      'Two distinct independent rate-limiter clients connected to the same customer-owned authority are required.');
    return report();
  }
  record('provider-contract', true,
    'Two distinct independent rate-limiter clients expose the required callable contract.');

  for (const [clientName, client] of [['primary', limiter], ['independent', independentLimiter]]) {
    if (typeof client.healthCheck === 'function') {
      try {
        record('provider-health-' + clientName, (await client.healthCheck()) === true,
          'The ' + clientName + ' distributed rate-limiter client health check must return exactly true.');
      } catch {
        record('provider-health-' + clientName, false,
          'The ' + clientName + ' distributed rate-limiter health check failed.');
      }
    } else {
      record('provider-health-' + clientName, !requireHealthCheck,
        requireHealthCheck ? 'A ' + clientName + ' distributed rate-limiter health check is required but not implemented.' :
          'Optional ' + clientName + ' distributed rate-limiter health check is not implemented.');
    }
  }

  const address = () => TEST_NET_PREFIX + (randomBytes(1)[0] % 254 + 1);
  const subject = tenantId + ':' + expectedSubject + ':' + runId;
  const invoke = async (action, key, ipAddress, client = limiter) => {
    try {
      const result = await client({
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
    const loginResults = await Promise.all(Array.from({ length: 11 }, (_, index) =>
      invoke('authentication_login', subject, loginAddress, index % 2 === 0 ? limiter : independentLimiter)));
    const allowedLogins = loginResults.filter(value => value === true).length;
    const deniedLogins = loginResults.filter(value => value === false).length;
    record('authentication-login-atomic-limit', allowedLogins === 10 && deniedLogins === 1,
      'Eleven concurrent login attempts for one synthetic subject produce exactly ten allowed and one denied result.');

    const recoveryAddress = address();
    const recoveryResults = await Promise.all(Array.from({ length: 6 }, (_, index) =>
      invoke('password_reset_request', subject + ':recovery:' + index, recoveryAddress,
        index % 2 === 0 ? limiter : independentLimiter)));
    const allowedRecovery = recoveryResults.filter(value => value === true).length;
    const deniedRecovery = recoveryResults.filter(value => value === false).length;
    record('password-reset-ip-limit', allowedRecovery === 6 && deniedRecovery === 0,
      'Six distinct synthetic subjects remain below the configured per-IP password-reset threshold.');

    const recoverySubject = subject + ':same-recovery-subject';
    const subjectRecovery = await Promise.all(Array.from({ length: 6 }, (_, index) =>
      invoke('password_reset_request', recoverySubject, address(),
        index % 2 === 0 ? limiter : independentLimiter)));
    record('password-reset-subject-limit',
      subjectRecovery.filter(value => value === true).length === 5 &&
      subjectRecovery.filter(value => value === false).length === 1,
      'Six concurrent password-reset requests for one synthetic subject produce exactly five allowed and one denied result.');

    const invalidActionRejected = await independentLimiter({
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


/**
 * Verifies that an account-security subject counter survives termination of
 * the process holding the first provider client. The replacement client must
 * connect to the same customer-owned authority and observe the prior limit.
 */
export async function runAccountSecurityRateLimiterRestartConformance({
  limiter, restartLimiterFactory, tenantId, expectedSubject, allowTestWrites = false,
}) {
  const checks = [];
  const record = (id, passed, detail) => checks.push(Object.freeze({ id, passed: passed === true, detail }));
  const report = () => Object.freeze({ passed: checks.length > 0 && checks.every(x => x.passed), checks: Object.freeze([...checks]) });
  if (allowTestWrites !== true || typeof tenantId !== 'string' || !SYNTHETIC_TENANT.test(tenantId) ||
      typeof expectedSubject !== 'string' || !SYNTHETIC_SUBJECT.test(expectedSubject) ||
      typeof limiter !== 'function' || typeof restartLimiterFactory !== 'function') {
    record('restart-test-authorization', false,
      'A reserved synthetic tenant/subject, explicit write authorization and process replacement factory are required.');
    return report();
  }
  const subject = tenantId + ':' + expectedSubject + ':restart:' + randomUUID();
  const address = index => TEST_NET_PREFIX + (index + 1);
  try {
    const before = await Promise.all(Array.from({ length: 5 }, (_, index) => limiter({
      action: 'password_reset_request', subject, requestContext: { ipAddress: address(index) },
    })));
    record('restart-counter-seeding', before.every(value => value === true),
      'Five synthetic password-reset requests establish a subject counter below the provider threshold.');
    const replacement = await restartLimiterFactory();
    if (typeof replacement !== 'function' || typeof replacement.healthCheck !== 'function' ||
        await replacement.healthCheck() !== true) {
      record('restart-provider-health', false, 'The replacement process did not reconnect to a healthy provider.');
      return report();
    }
    record('restart-provider-health', true, 'The replacement process reconnected to a healthy provider.');
    const after = await replacement({
      action: 'password_reset_request', subject,
      requestContext: { ipAddress: TEST_NET_PREFIX + '250' },
    });
    record('restart-counter-durability', after === false,
      'The replacement process observes the pre-restart subject counter and denies the next request.');
  } catch {
    record('restart-counter-durability', false,
      'The rate-limit counter did not survive provider process replacement or the authority became unavailable.');
  }
  return report();
}
