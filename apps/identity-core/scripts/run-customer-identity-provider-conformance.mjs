import { constants as fsConstants, closeSync, fstatSync, openSync, readFileSync } from 'node:fs';
import { isAbsolute } from 'node:path';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { runCustomerIdentityProviderConformance } from '../src/customer-identity-provider-conformance.mjs';
import { clearSensitiveValues } from '../src/clear-sensitive-values.mjs';

function readCredentials(path) {
  if (typeof path !== 'string' || !isAbsolute(path) || path.length > 4096 || path.includes(String.fromCharCode(0))) {
    throw new Error('A protected absolute synthetic-credentials file is required.');
  }
  let fd;
  let bytes;
  try {
    fd = openSync(path, fsConstants.O_RDONLY | (fsConstants.O_NOFOLLOW ?? 0));
    const metadata = fstatSync(fd);
    const uid = typeof process.getuid === 'function' ? process.getuid() : undefined;
    if (!metadata.isFile() || metadata.size < 2 || metadata.size > 16 * 1024 ||
        ![0o400, 0o600].includes(metadata.mode & 0o777) ||
        (uid !== undefined && metadata.uid !== uid)) {
      throw new Error('Synthetic-credentials file permissions or metadata are invalid.');
    }
    bytes = readFileSync(fd);
    const parsed = JSON.parse(bytes.toString('utf8'));
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed) ||
        Object.keys(parsed).length !== 2 ||
        Object.keys(parsed).some(key => !['credentials', 'invalidCredentials'].includes(key)) ||
        !parsed.credentials || typeof parsed.credentials !== 'object' || Array.isArray(parsed.credentials) ||
        !parsed.invalidCredentials || typeof parsed.invalidCredentials !== 'object' || Array.isArray(parsed.invalidCredentials)) {
      throw new Error('Synthetic-credentials file schema is invalid.');
    }
    return { credentials: parsed.credentials, invalidCredentials: parsed.invalidCredentials };
  } finally {
    bytes?.fill(0);
    if (fd !== undefined) closeSync(fd);
  }
}

async function main() {
  if (!['staging', 'test'].includes(process.env.NODE_ENV)) {
    throw new Error('Identity-provider conformance is restricted to explicit staging or test mode.');
  }
  if (process.env.IDENTITY_ALLOW_CONFORMANCE_WRITES !== 'true') {
    throw new Error('Explicit authorization for synthetic identity-provider writes is required.');
  }
  const modulePath = process.env.IDENTITY_CONFORMANCE_PROVIDER_MODULE;
  const tenantId = process.env.IDENTITY_CONFORMANCE_TENANT_ID;
  const expectedSubject = process.env.IDENTITY_CONFORMANCE_EXPECTED_SUBJECT;
  if (!modulePath || typeof tenantId !== 'string' ||
      !/^mdi-conformance-[a-z0-9][a-z0-9-]{0,80}$/.test(tenantId) ||
      typeof expectedSubject !== 'string' ||
      !/^(?:synthetic|conformance)-[A-Za-z0-9._:-]{1,100}$/.test(expectedSubject)) {
    throw new Error('Conformance requires a provider module, reserved synthetic tenant and synthetic subject.');
  }
  const { credentials, invalidCredentials } = readCredentials(process.env.IDENTITY_CONFORMANCE_CREDENTIALS_FILE);
  let provider;
  try {
    const loaded = await import(pathToFileURL(resolve(modulePath)).href);
    const factory = loaded.createCustomerIdentityProvider ?? loaded.default;
    if (typeof factory !== 'function') {
      throw new Error('Provider module must export createCustomerIdentityProvider() or a default factory.');
    }
    provider = await factory({ tenantId, env: process.env });
    const report = await runCustomerIdentityProviderConformance({
      provider,
      tenantId,
      expectedSubject,
      credentials,
      invalidCredentials,
      allowTestWrites: true,
      requireHealthCheck: true,
    });
    process.stdout.write(JSON.stringify(report, null, 2) + '\n');
    if (!report.passed) process.exitCode = 1;
  } finally {
    clearSensitiveValues(credentials);
    clearSensitiveValues(invalidCredentials);
    if (typeof provider?.close === 'function') {
      try { await provider.close(); } catch { process.exitCode = 1; }
    }
  }
}

main().catch(() => {
  process.stderr.write('Customer identity-provider conformance failed. Verify isolated synthetic configuration and inspect the redacted report.\n');
  process.exitCode = 1;
});
