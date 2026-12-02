import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runCustomerMetadataStoreConformance } from '../src/customer-metadata-store-conformance.mjs';
import { CUSTOMER_METADATA_STORE_CONTRACT_VERSION, CUSTOMER_OAUTH_STATE_STORE_CONTRACT_VERSION } from '../src/customer-metadata-store.mjs';
import { customerIdentityId } from '../src/customer-identity-provider.mjs';

function providerFixture() {
  const consents = new Map(), pending = new Map(), codes = new Map(), issued = new Map(), revoked = new Set();
  const scoped = (context, key) => context.tenantId + ':' + key;
  const provider = {
    contractVersion: CUSTOMER_METADATA_STORE_CONTRACT_VERSION,
    healthCheck: async () => true,
    applications: {}, organisations: {}, serviceIdentities: {}, federation: {},
    oauthState: {
      contractVersion: CUSTOMER_OAUTH_STATE_STORE_CONTRACT_VERSION,
      async getConsent(identityId, clientId, context) {
        return consents.get(scoped(context, identityId + ':' + clientId)) ?? [];
      },
      async saveConsent(identityId, clientId, scopes, context) {
        consents.set(scoped(context, identityId + ':' + clientId), [...new Set([
          ...(consents.get(scoped(context, identityId + ':' + clientId)) ?? []), ...scopes,
        ])]);
      },
      async createPending(requestHash, request, expiresAt, context) {
        pending.set(scoped(context, Buffer.from(requestHash).toString('hex')), { request, expiresAt });
      },
      async consumePending(requestHash, identityId, context) {
        const key = scoped(context, Buffer.from(requestHash).toString('hex'));
        const entry = pending.get(key);
        if (!entry || entry.request.identityId !== identityId) return null;
        pending.delete(key);
        return entry.expiresAt <= Math.floor(Date.now() / 1000) ? null : entry.request;
      },
      async createAuthorizationCode(codeHash, record, context) {
        codes.set(scoped(context, Buffer.from(codeHash).toString('hex')), { record, redeemed: false });
      },
      async getAuthorizationCodeChallenge(codeHash, expectedClientId, expectedRedirectUri, context) {
        const entry = codes.get(scoped(context, Buffer.from(codeHash).toString('hex')));
        if (!entry || entry.redeemed || entry.record.clientId !== expectedClientId || entry.record.redirectUri !== expectedRedirectUri || entry.record.expiresAt <= Math.floor(Date.now() / 1000)) return null;
        const consent = consents.get(scoped(context, entry.record.identityId + ':' + entry.record.clientId)) ?? [];
        return entry.record.scopes.every(scope => consent.includes(scope)) ? entry.record.codeChallenge : null;
      },
      async getAuthorizationCodeChallenge(codeHash, expectedClientId, expectedRedirectUri, context) {
        const entry = codes.get(scoped(context, Buffer.from(codeHash).toString('hex')));
        if (!entry || entry.redeemed || entry.record.clientId !== expectedClientId || entry.record.redirectUri !== expectedRedirectUri || entry.record.expiresAt <= Math.floor(Date.now() / 1000)) return null;
        const consent = consents.get(scoped(context, entry.record.identityId + ':' + entry.record.clientId)) ?? [];
        return entry.record.scopes.every(scope => consent.includes(scope)) ? entry.record.codeChallenge : null;
      },
      async redeemAuthorizationCode(codeHash, expectedClientId, expectedRedirectUri, expectedChallenge, context) {
        const key = scoped(context, Buffer.from(codeHash).toString('hex'));
        const entry = codes.get(key);
        if (!entry || entry.redeemed || entry.record.clientId !== expectedClientId || entry.record.redirectUri !== expectedRedirectUri || entry.record.codeChallenge !== expectedChallenge || entry.record.expiresAt <= Math.floor(Date.now() / 1000)) return null;
        const consent = consents.get(scoped(context, entry.record.identityId + ':' + entry.record.clientId)) ?? [];
        if (!entry.record.scopes.every(scope => consent.includes(scope))) return null;
        entry.redeemed = true;
        return entry.record;
      },
      async recordIssuedToken(jti, identityId, clientId, expiresAt, context) {
        const key = scoped(context, identityId + ':' + clientId);
        if (!consents.has(key)) throw Object.assign(new Error('consent revoked'), { code: 'INVALID_CONSENT' });
        issued.set(scoped(context, jti), { identityId, clientId, expiresAt });
      },
      async isTokenRevoked(jti, context) { return revoked.has(scoped(context, jti)); },
      async revokeToken(jti, clientId, tokenUse, expiresAt, context) { revoked.add(scoped(context, jti)); },
      async revokeConsent(identityId, clientId, context) {
        const key = scoped(context, identityId + ':' + clientId);
        const existed = consents.delete(key);
        for (const [pendingKey, entry] of pending) {
          if (pendingKey.startsWith(context.tenantId + ':') &&
              entry.request.identityId === identityId && entry.request.clientId === clientId) pending.delete(pendingKey);
        }
        for (const [codeKey, entry] of codes) {
          if (codeKey.startsWith(context.tenantId + ':') && entry.record.identityId === identityId &&
              entry.record.clientId === clientId && !entry.redeemed) codes.delete(codeKey);
        }
        for (const [jtiKey, entry] of issued) {
          if (jtiKey.startsWith(context.tenantId + ':') && entry.identityId === identityId && entry.clientId === clientId) {
            revoked.add(jtiKey);
          }
        }
        return existed;
      },
    },
  };
  for (const [group, methods] of Object.entries({
    applications: ['create', 'list', 'find', 'authenticate', 'rotate', 'revoke'],
    organisations: ['create', 'find', 'listForIdentity', 'membership', 'members', 'addMember', 'updateRole', 'removeMember'],
    serviceIdentities: ['create', 'find', 'authenticate', 'rotate', 'revoke'],
    federation: ['create', 'list', 'find', 'findByAudience', 'revoke'],
  })) for (const method of methods) provider[group][method] = async () => null;
  return { provider, consents, pending, codes, issued, revoked };
}

const tenantId = 'mdi-conformance-tenant';
const identityId = customerIdentityId(tenantId, 'synthetic-user');
const clientId = 'mdi_app_conformance_123';

test('metadata conformance runner qualifies consent, replay, expiry, concurrency and revocation', async () => {
  const { provider } = providerFixture();
  const report = await runCustomerMetadataStoreConformance({
    provider, tenantId, testIdentityId: identityId, testClientId: clientId, allowTestWrites: true,
  });
  assert.equal(report.passed, true, JSON.stringify(report.checks.filter(check => !check.passed)));
  assert.equal(report.contractVersion, '1.1.0');
  assert.equal(report.oauthStateContractVersion, '1.2.0');
  assert.ok(report.checks.some(check => check.id === 'pending-consent-concurrency' && check.passed));
  assert.ok(report.checks.some(check => check.id === 'authorization-code-concurrency' && check.passed));
  assert.ok(report.checks.some(check => check.id === 'revocation-recording-race' && check.passed));
  assert.equal('tenantId' in report, false);
  assert.equal(JSON.stringify(report).includes(identityId), false);
  assert.equal(JSON.stringify(report).includes(clientId), false);
});


test('metadata conformance runner refuses writes outside reserved synthetic tenant and fixtures', async () => {
  const { provider, consents, pending, codes, issued } = providerFixture();
  let providerCalls = 0;
  const originalHealthCheck = provider.healthCheck;
  provider.healthCheck = async (...args) => { providerCalls++; return originalHealthCheck(...args); };
  const rejected = await runCustomerMetadataStoreConformance({
    provider, tenantId: 'customer-production-tenant', testIdentityId: identityId,
    testClientId: clientId, allowTestWrites: true,
  });
  assert.equal(rejected.passed, false);
  assert.equal(rejected.checks[0].id, 'synthetic-fixtures');
  assert.equal(providerCalls, 0);
  assert.equal(consents.size + pending.size + codes.size + issued.size, 0);

  const mismatchedIdentity = await runCustomerMetadataStoreConformance({
    provider, tenantId, testIdentityId: customerIdentityId('another-tenant', 'synthetic-user'),
    testClientId: clientId, allowTestWrites: true,
  });
  assert.equal(mismatchedIdentity.passed, false);
  assert.equal(mismatchedIdentity.checks[0].id, 'synthetic-fixtures');

  const nonConformanceClient = await runCustomerMetadataStoreConformance({
    provider, tenantId, testIdentityId: identityId, testClientId: 'mdi_app_customer_123',
    allowTestWrites: true,
  });
  assert.equal(nonConformanceClient.passed, false);
  assert.equal(nonConformanceClient.checks[0].id, 'synthetic-fixtures');
  assert.equal(providerCalls, 0);
  assert.equal(consents.size + pending.size + codes.size + issued.size, 0);
});

test('metadata conformance runner refuses test writes without explicit isolated-tenant authorization', async () => {
  const { provider, consents } = providerFixture();
  const report = await runCustomerMetadataStoreConformance({
    provider, tenantId, testIdentityId: identityId, testClientId: clientId,
  });
  assert.equal(report.passed, false);
  assert.equal(consents.size, 0);
  assert.equal(report.checks[0].id, 'isolated-test-write-authorization');
});

test('metadata conformance runner requires health checks by default', async () => {
  const { provider } = providerFixture();
  delete provider.healthCheck;
  const report = await runCustomerMetadataStoreConformance({
    provider, tenantId, testIdentityId: identityId, testClientId: clientId, allowTestWrites: true,
  });
  assert.equal(report.passed, false);
  assert.equal(report.checks.find(check => check.id === 'provider-health').passed, false);
});

test('metadata conformance runner rejects unsupported provider contract versions', async () => {
  const { provider } = providerFixture();
  provider.oauthState.contractVersion = '0.9.0';
  const report = await runCustomerMetadataStoreConformance({
    provider, tenantId, testIdentityId: identityId, testClientId: clientId, allowTestWrites: true,
  });
  assert.equal(report.passed, false);
  assert.equal(report.checks[0].id, 'provider-contract');
  assert.equal(JSON.stringify(report).includes(identityId), false);
});


test('metadata conformance CLI is staging-only and requires explicit write authorization', () => {
  const directory = mkdtempSync(join(tmpdir(), 'mdi-metadata-conformance-'));
  const modulePath = join(directory, 'provider.mjs');
  const scriptPath = fileURLToPath(new URL('../scripts/run-customer-metadata-conformance.mjs', import.meta.url));
  try {
    writeFileSync(modulePath, 'export async function createCustomerMetadataStore(){ return {}; }');
    const baseEnv = {
      ...process.env,
      NODE_ENV: 'staging',
      IDENTITY_CUSTOMER_METADATA_STORE_MODULE: modulePath,
      IDENTITY_CUSTOMER_TENANT_ID: 'mdi-conformance-synthetic',
      IDENTITY_CONFORMANCE_TEST_IDENTITY_ID: 'mdi_ext_synthetic',
      IDENTITY_CONFORMANCE_TEST_CLIENT_ID: 'mdi_app_synthetic',
      IDENTITY_ALLOW_CONFORMANCE_WRITES: 'false',
    };
    const denied = spawnSync(process.execPath, [scriptPath], { env: baseEnv, encoding: 'utf8' });
    assert.equal(denied.status, 1);
    assert.ok(denied.stdout.includes('isolated-test-write-authorization'));
    assert.equal(denied.stdout.includes('tenant-synthetic'), false);
    assert.equal(denied.stdout.includes('mdi_ext_synthetic'), false);
    const production = spawnSync(process.execPath, [scriptPath], {
      env: { ...baseEnv, NODE_ENV: 'production', IDENTITY_ALLOW_CONFORMANCE_WRITES: 'true' },
      encoding: 'utf8',
    });
    assert.equal(production.status, 1);
    assert.equal(production.stderr.includes('Customer metadata conformance failed.'), true);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
