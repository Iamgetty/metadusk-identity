import { pathToFileURL } from 'node:url';
import { isAbsolute, resolve } from 'node:path';
import { runCustomerWebAuthnConformance } from '../src/customer-webauthn-conformance.mjs';
import { clearSensitiveValues } from '../src/clear-sensitive-values.mjs';

async function main() {
  if (!['staging', 'test'].includes(process.env.NODE_ENV)) {
    throw new Error('WebAuthn conformance is restricted to explicit staging or test mode.');
  }
  if (process.env.IDENTITY_ALLOW_WEBAUTHN_CONFORMANCE_WRITES !== 'true') {
    throw new Error('Explicit authorization for synthetic WebAuthn writes is required.');
  }
  const modulePath = process.env.IDENTITY_WEBAUTHN_CONFORMANCE_MODULE;
  const tenantId = process.env.IDENTITY_CONFORMANCE_TENANT_ID;
  const expectedSubject = process.env.IDENTITY_CONFORMANCE_WEBAUTHN_SUBJECT;
  if (!modulePath || !isAbsolute(modulePath) ||
      typeof tenantId !== 'string' || !/^mdi-conformance-[a-z0-9][a-z0-9-]{0,80}$/.test(tenantId) ||
      typeof expectedSubject !== 'string' || !/^(?:synthetic|conformance)-[A-Za-z0-9._:-]{1,100}$/.test(expectedSubject)) {
    throw new Error('An absolute trusted fixture path, reserved synthetic tenant and synthetic subject are required.');
  }
  const loaded = await import(pathToFileURL(resolve(modulePath)).href);
  const factory = loaded.createCustomerWebAuthnConformanceFixture ?? loaded.default;
  if (typeof factory !== 'function') throw new Error('Fixture module must export createCustomerWebAuthnConformanceFixture() or a default factory.');
  const fixture = await factory({ tenantId, expectedSubject, env: process.env });
  if (!fixture || typeof fixture !== 'object') throw new Error('The WebAuthn conformance fixture is invalid.');
  try {
    if (fixture.tenantId !== tenantId || fixture.expectedSubject !== expectedSubject) {
      throw new Error('The fixture tenant or subject does not match the explicitly selected synthetic identity.');
    }
    const report = await runCustomerWebAuthnConformance({
      provider: fixture.provider, tenantId, expectedSubject,
      fixtures: fixture.fixtures,
      checkSessionsAfterDisable: fixture.checkSessionsAfterDisable,
      allowTestWrites: true,
    });
    process.stdout.write(JSON.stringify(report, null, 2) + '\\n');
    if (!report.passed) process.exitCode = 1;
  } finally {
    clearSensitiveValues(fixture.fixtures);
    if (typeof fixture.close === 'function') {
      try { await fixture.close(); } catch { process.exitCode = 1; }
    }
  }
}
main().catch(() => {
  process.stderr.write('Customer WebAuthn conformance failed. Verify isolated synthetic fixtures and inspect the redacted report.\\n');
  process.exitCode = 1;
});
