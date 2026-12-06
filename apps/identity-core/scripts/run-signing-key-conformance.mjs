import { pathToFileURL } from 'node:url';
import { resolve, isAbsolute } from 'node:path';
import { runSigningKeyProviderConformance } from '../src/signing-key-provider-conformance.mjs';

const TENANT_PATTERN = /^mdi-conformance-[a-z0-9][a-z0-9-]{0,80}$/;
const NAMESPACE_PATTERN = /^mdi-conformance-[a-z0-9][a-z0-9-]{0,80}$/;

async function main() {
  if (!['staging', 'test'].includes(process.env.NODE_ENV)) {
    throw new Error('Signing-provider conformance is restricted to explicit staging or test mode.');
  }
  if (process.env.IDENTITY_ALLOW_CONFORMANCE_SIGNING !== 'true' ||
      process.env.IDENTITY_ALLOW_CONFORMANCE_ROTATION !== 'true') {
    throw new Error('Explicit isolated test-key signing and rotation authorization is required.');
  }
  const modulePath = process.env.IDENTITY_SIGNING_KEY_PROVIDER_MODULE;
  const tenantId = process.env.IDENTITY_CONFORMANCE_TENANT_ID;
  const keyNamespace = process.env.IDENTITY_CONFORMANCE_SIGNING_KEY_NAMESPACE;
  if (!modulePath || !isAbsolute(modulePath) || !tenantId || !keyNamespace ||
      !TENANT_PATTERN.test(tenantId) || !NAMESPACE_PATTERN.test(keyNamespace)) {
    throw new Error('A trusted absolute provider module path, reserved synthetic tenant and dedicated synthetic key namespace are required.');
  }
  let provider;
  try {
    const loaded = await import(pathToFileURL(resolve(modulePath)).href);
    const factory = loaded.createSigningKeyProvider ?? loaded.default;
    if (typeof factory !== 'function') throw new Error('Signing-key provider module must export createSigningKeyProvider() or a default factory.');
    provider = await factory({ tenantId, keyNamespace, env: process.env });
    const report = await runSigningKeyProviderConformance({
      provider, allowTestSigning: true, allowTestRotation: true, requireHealthCheck: true, requireRotation: true,
    });
    process.stdout.write(JSON.stringify(report, null, 2) + '\n');
    if (!report.passed) process.exitCode = 1;
  } finally {
    if (typeof provider?.close === 'function') {
      try { await provider.close(); } catch { process.exitCode = 1; }
    }
  }
}

main().catch(() => {
  process.stderr.write('Signing-key provider conformance failed. Verify isolated synthetic key configuration and inspect the redacted report.\n');
  process.exitCode = 1;
});
