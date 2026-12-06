import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { runCustomerAccountSecurityConformance } from '../src/customer-account-security-conformance.mjs';
import { clearSensitiveValues } from '../src/clear-sensitive-values.mjs';

async function main() {
  if (!['staging', 'test'].includes(process.env.NODE_ENV)) {
    throw new Error('Account-security conformance is restricted to explicit staging or test mode.');
  }
  if (process.env.IDENTITY_ALLOW_ACCOUNT_SECURITY_CONFORMANCE_WRITES !== 'true') {
    throw new Error('Explicit authorization for synthetic account-security writes is required.');
  }
  const modulePath = process.env.IDENTITY_ACCOUNT_SECURITY_CONFORMANCE_MODULE;
  const tenantId = process.env.IDENTITY_CONFORMANCE_TENANT_ID;
  if (!modulePath || typeof tenantId !== 'string' ||
      !/^mdi-conformance-[a-z0-9][a-z0-9-]{0,80}$/.test(tenantId)) {
    throw new Error('A fixture module and reserved synthetic conformance tenant are required.');
  }
  const loaded = await import(pathToFileURL(resolve(modulePath)).href);
  const factory = loaded.createAccountSecurityConformanceFixture ?? loaded.default;
  if (typeof factory !== 'function') {
    throw new Error('Fixture module must export createAccountSecurityConformanceFixture() or a default factory.');
  }
  const fixture = await factory({ env: process.env });
  if (!fixture || typeof fixture !== 'object') {
    throw new Error('The conformance fixture is invalid.');
  }
  let report;
  try {
    if (fixture.tenantId !== process.env.IDENTITY_CONFORMANCE_TENANT_ID) {
      throw new Error('The conformance fixture tenant does not match the explicitly selected tenant.');
    }
    report = await runCustomerAccountSecurityConformance({
      provider: fixture.provider,
      tenantId: fixture.tenantId,
      expectedSubject: fixture.expectedSubject,
      email: fixture.email,
      unknownEmail: fixture.unknownEmail,
      fixtures: fixture.fixtures,
      checkPasswordResetSubject: fixture.checkPasswordResetSubject,
      checkEmailVerificationSubject: fixture.checkEmailVerificationSubject,
      checkSessionAfterPasswordReset: fixture.checkSessionAfterPasswordReset,
      checkSessionsAfterMfaDisable: fixture.checkSessionsAfterMfaDisable,
      checkRecoveryCodeStoredAsVerifier: fixture.checkRecoveryCodeStoredAsVerifier,
      allowTestWrites: true,
    });
    process.stdout.write(JSON.stringify(report, null, 2) + '\n');
    if (!report.passed) process.exitCode = 1;
  } finally {
    clearSensitiveMemory(fixture.fixtures);
    if (typeof fixture.close === 'function') {
      try { await fixture.close(); } catch { process.exitCode = 1; }
    }
  }
}

main().catch(() => {
  process.stderr.write('Customer account-security conformance failed. Verify isolated synthetic fixtures and inspect the redacted report.\n');
  process.exitCode = 1;
});
