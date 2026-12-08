import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync, symlinkSync, chmodSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadFirstPartyAccountSecurityProvider } from '../src/first-party-account-security-provider-loader.mjs';
import {
  FIRST_PARTY_ACCOUNT_SECURITY_CONTRACT_VERSION,
  FIRST_PARTY_ACCOUNT_SECURITY_OPERATIONS,
} from '../src/first-party-account-security-provider-contract.mjs';

function completeProvider() {
  return Object.fromEntries([
    ['contractVersion', FIRST_PARTY_ACCOUNT_SECURITY_CONTRACT_VERSION],
    ...FIRST_PARTY_ACCOUNT_SECURITY_OPERATIONS.map(operation => [operation, async () => true]),
  ]);
}

test('default first-party provider remains the explicit built-in PostgreSQL adapter', async () => {
  const expected = completeProvider();
  const loaded = await loadFirstPartyAccountSecurityProvider({
    postgresProviderFactory: async dependencies => {
      assert.equal(dependencies.marker, 'dependency');
      return expected;
    },
    dependencies: { marker: 'dependency' },
  });
  assert.equal(loaded, expected);
});

test('explicit builtin:postgres selects the compatibility provider', async () => {
  const expected = completeProvider();
  const loaded = await loadFirstPartyAccountSecurityProvider({
    modulePath: 'builtin:postgres',
    postgresProviderFactory: async () => expected,
    dependencies: {},
  });
  assert.equal(loaded, expected);
});

test('trusted provider module is loaded and receives frozen dependencies', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'dii-account-security-provider-'));
  const modulePath = join(directory, 'provider.mjs');
  const source = `
    export async function createFirstPartyAccountSecurityProvider(dependencies) {
      if (!Object.isFrozen(dependencies) || dependencies.marker !== 'provided') throw new Error('invalid dependencies');
      const operations = ['healthCheck','changePassword','requestPasswordReset','completePasswordReset','requestEmailVerification','completeEmailVerification','isMfaEnabled','beginMfaEnrollment','confirmMfaEnrollment','createMfaLoginChallenge','completeMfaLogin','disableMfa','beginMfaDisable','revokeAllSessions','listSessions','revokeSession','verifyCurrentMfa'];
      return Object.fromEntries([['contractVersion','1.0.0'], ...operations.map(name => [name, async () => true])]);
    }
  `;
  try {
    writeFileSync(modulePath, source, { mode: 0o600 });
    const provider = await loadFirstPartyAccountSecurityProvider({
      modulePath,
      dependencies: { marker: 'provided' },
    });
    assert.equal(provider.contractVersion, FIRST_PARTY_ACCOUNT_SECURITY_CONTRACT_VERSION);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test('provider loader rejects relative paths, malformed modules and incomplete providers', async () => {
  await assert.rejects(() => loadFirstPartyAccountSecurityProvider({
    modulePath: './provider.mjs',
    dependencies: {},
  }), /absolute trusted module path/);

  const directory = mkdtempSync(join(tmpdir(), 'dii-account-security-invalid-'));
  const modulePath = join(directory, 'provider.mjs');
  try {
    writeFileSync(modulePath, 'export const value = true;', { mode: 0o600 });
    await assert.rejects(() => loadFirstPartyAccountSecurityProvider({
      modulePath,
      dependencies: {},
    }), /must export createFirstPartyAccountSecurityProvider/);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test('production guarantee requirements are enforced on custom providers', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'dii-account-security-guarantees-'));
  const modulePath = join(directory, 'provider.mjs');
  const operations = FIRST_PARTY_ACCOUNT_SECURITY_OPERATIONS;
  const source = `const operations = ${JSON.stringify(operations)}; export default async () => Object.fromEntries([['contractVersion','1.0.0'], ...operations.map(name => [name, async () => true]), ['guarantees', {}]]);`;
  try {
    writeFileSync(modulePath, source, { mode: 0o600 });
    await assert.rejects(() => loadFirstPartyAccountSecurityProvider({
      modulePath,
      dependencies: {},
      requireProductionGuarantees: true,
    }), error => error.code === 'ACCOUNT_SECURITY_PROVIDER_GUARANTEES_MISSING');
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});


test('provider loader rejects symbolic links and group/world-writable provider modules', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'dii-account-security-trust-'));
  const modulePath = join(directory, 'provider.mjs');
  const linkPath = join(directory, 'provider-link.mjs');
  const source = `
    export default async () => {
      const operations = ${JSON.stringify(FIRST_PARTY_ACCOUNT_SECURITY_OPERATIONS)};
      return Object.fromEntries([['contractVersion','1.0.0'], ...operations.map(name => [name, async () => true])]);
    };
  `;
  try {
    writeFileSync(modulePath, source, { mode: 0o600 });
    symlinkSync(modulePath, linkPath);
    await assert.rejects(() => loadFirstPartyAccountSecurityProvider({
      modulePath: linkPath,
      dependencies: {},
    }), /symbolic links/);

    chmodSync(modulePath, 0o666);
    await assert.rejects(() => loadFirstPartyAccountSecurityProvider({
      modulePath,
      dependencies: {},
    }), /group-writable or world-writable/);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
