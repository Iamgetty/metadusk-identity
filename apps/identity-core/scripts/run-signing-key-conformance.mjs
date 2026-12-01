import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { runSigningKeyProviderConformance } from '../src/signing-key-provider-conformance.mjs';

async function main() {
  if (!['staging', 'test'].includes(process.env.NODE_ENV)) {
    throw new Error('Signing-provider conformance is restricted to explicit staging or test mode.');
  }
  if (process.env.IDENTITY_ALLOW_CONFORMANCE_SIGNING !== 'true' ||
      process.env.IDENTITY_ALLOW_CONFORMANCE_ROTATION !== 'true') {
    throw new Error('Explicit isolated test-key signing and rotation authorization is required.');
  }
  const modulePath = process.env.IDENTITY_SIGNING_KEY_PROVIDER_MODULE;
  if (!modulePath) throw new Error('A trusted signing-key provider module is required.');
  const loaded = await import(pathToFileURL(resolve(modulePath)).href);
  const factory = loaded.createSigningKeyProvider ?? loaded.default;
  if (typeof factory !== 'function') throw new Error('Signing-key provider module must export createSigningKeyProvider() or a default factory.');
  const provider = await factory({ env: process.env });
  const report = await runSigningKeyProviderConformance({
    provider,
    allowTestSigning: true,
    allowTestRotation: true,
    requireHealthCheck: true,
    requireRotation: true,
  });
  process.stdout.write(JSON.stringify(report, null, 2) + '\n');
  if (!report.passed) process.exitCode = 1;
}

main().catch(() => {
  process.stderr.write('Signing-key provider conformance failed. Verify isolated test-key configuration and inspect the redacted report.\n');
  process.exitCode = 1;
});
