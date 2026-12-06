import { pathToFileURL } from 'node:url';
import { resolve, isAbsolute } from 'node:path';
import { runAccountSecurityRateLimiterConformance } from '../src/account-security-rate-limiter-conformance.mjs';

const TENANT_PATTERN = /^mdi-conformance-[a-z0-9][a-z0-9-]{0,80}$/;
const SUBJECT_PATTERN = /^(?:synthetic|conformance)-[A-Za-z0-9._:-]{1,100}$/;

async function main() {
  if (!['staging', 'test'].includes(process.env.NODE_ENV)) {
    throw new Error('Rate-limiter conformance is restricted to explicit staging or test mode.');
  }
  if (process.env.IDENTITY_ALLOW_CONFORMANCE_RATE_LIMIT_WRITES !== 'true') {
    throw new Error('Explicit authorization for isolated synthetic rate-limit writes is required.');
  }
  const modulePath = process.env.IDENTITY_CONFORMANCE_RATE_LIMITER_MODULE;
  const tenantId = process.env.IDENTITY_CONFORMANCE_TENANT_ID;
  const expectedSubject = process.env.IDENTITY_CONFORMANCE_RATE_LIMIT_SUBJECT;
  if (!modulePath || !isAbsolute(modulePath) || !tenantId || !expectedSubject ||
      !TENANT_PATTERN.test(tenantId) || !SUBJECT_PATTERN.test(expectedSubject)) {
    throw new Error('Conformance requires an absolute trusted provider module path, reserved synthetic tenant and synthetic subject.');
  }
  const loaded = await import(pathToFileURL(resolve(modulePath)).href);
  const factory = loaded.createAccountSecurityRateLimiter ?? loaded.default;
  if (typeof factory !== 'function') {
    throw new Error('Rate-limiter module must export createAccountSecurityRateLimiter() or a default factory.');
  }
  let limiter;
  let independentLimiter;
  try {
    limiter = await factory({ tenantId, env: process.env });
    independentLimiter = await factory({ tenantId, env: process.env });
    const report = await runAccountSecurityRateLimiterConformance({
      limiter, independentLimiter, tenantId, expectedSubject,
      allowTestWrites: true, requireHealthCheck: true,
    });
    process.stdout.write(JSON.stringify(report, null, 2) + '\n');
    if (!report.passed) process.exitCode = 1;
  } finally {
    for (const client of new Set([limiter, independentLimiter])) {
      if (typeof client?.close === 'function') {
        try { await client.close(); } catch { process.exitCode = 1; }
      }
    }
  }
}

main().catch(() => {
  process.stderr.write('Account-security rate-limiter conformance failed. Verify isolated staging configuration and inspect the redacted report.\n');
  process.exitCode = 1;
});
