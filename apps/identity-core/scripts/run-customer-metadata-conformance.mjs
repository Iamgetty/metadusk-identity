import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { runCustomerMetadataStoreConformance } from '../src/customer-metadata-store-conformance.mjs';

async function main() {
  if (!['staging', 'test'].includes(process.env.NODE_ENV)) {
    throw new Error('Provider conformance is restricted to explicit staging or test mode.');
  }
  const modulePath = process.env.IDENTITY_CUSTOMER_METADATA_STORE_MODULE;
  const tenantId = process.env.IDENTITY_CUSTOMER_TENANT_ID;
  const testIdentityId = process.env.IDENTITY_CONFORMANCE_TEST_IDENTITY_ID;
  const testClientId = process.env.IDENTITY_CONFORMANCE_TEST_CLIENT_ID;
  if (!modulePath || !tenantId || !testIdentityId || !testClientId) {
    throw new Error('Conformance requires a customer metadata module, isolated tenant, synthetic identity and test client.');
  }
  const loaded = await import(pathToFileURL(resolve(modulePath)).href);
  const factory = loaded.createCustomerMetadataStore ?? loaded.default;
  if (typeof factory !== 'function') throw new Error('Customer metadata module must export createCustomerMetadataStore() or a default factory.');
  const provider = await factory({ tenantId, env: process.env });
  const report = await runCustomerMetadataStoreConformance({
    provider,
    tenantId,
    testIdentityId,
    testClientId,
    allowTestWrites: process.env.IDENTITY_ALLOW_CONFORMANCE_WRITES === 'true',
    requireHealthCheck: true,
  });
  process.stdout.write(JSON.stringify(report, null, 2) + '\n');
  if (!report.passed) process.exitCode = 1;
}

main().catch(() => {
  process.stderr.write('Customer metadata conformance failed. Verify isolated test configuration and inspect the redacted report.\n');
  process.exitCode = 1;
});
