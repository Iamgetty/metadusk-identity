import test from 'node:test';
import assert from 'node:assert/strict';
import { InMemoryApplicationRegistry } from '../src/application-registry.mjs';
import { InMemoryOrganisationRegistry } from '../src/organisation-registry.mjs';
import { InMemoryServiceIdentityRegistry } from '../src/service-identity-registry.mjs';
import { InMemoryFederationRegistry } from '../src/product-federation.mjs';
import { customerIdentityId } from '../src/customer-identity-provider.mjs';
import { runCustomerMetadataRegistryConformance } from '../src/customer-metadata-registry-conformance.mjs';
import { CUSTOMER_METADATA_STORE_CONTRACT_VERSION, CUSTOMER_OAUTH_STATE_STORE_CONTRACT_VERSION } from '../src/customer-metadata-store.mjs';

const METHODS = {
  applications: ['create', 'list', 'find', 'authenticate', 'rotate', 'revoke'],
  organisations: ['create', 'find', 'listForIdentity', 'membership', 'members', 'addMember', 'updateRole', 'removeMember'],
  serviceIdentities: ['create', 'find', 'authenticate', 'rotate', 'revoke'],
  federation: ['create', 'list', 'find', 'findByAudience', 'revoke'],
};

function tenantBoundGroup(Registry, methods) {
  const tenants = new Map();
  const get = tenantId => {
    if (!tenants.has(tenantId)) tenants.set(tenantId, new Registry());
    return tenants.get(tenantId);
  };
  return Object.fromEntries(methods.map(method => [method, (...args) => {
    const context = args.pop();
    if (!context?.tenantId) throw new Error('tenant context required');
    return get(context.tenantId)[method](...args);
  }]));
}

function providerFixture() {
  return {
    contractVersion: CUSTOMER_METADATA_STORE_CONTRACT_VERSION,
    healthCheck: async () => true,
    applications: tenantBoundGroup(InMemoryApplicationRegistry, METHODS.applications),
    organisations: tenantBoundGroup(InMemoryOrganisationRegistry, METHODS.organisations),
    serviceIdentities: tenantBoundGroup(InMemoryServiceIdentityRegistry, METHODS.serviceIdentities),
    federation: tenantBoundGroup(InMemoryFederationRegistry, METHODS.federation),
    oauthState: {
      contractVersion: CUSTOMER_OAUTH_STATE_STORE_CONTRACT_VERSION,
      getConsent: async () => [],
      saveConsent: async () => {},
      createPending: async () => {},
      consumePending: async () => null,
      createAuthorizationCode: async () => {},
      getAuthorizationCodeChallenge: async () => null,
      redeemAuthorizationCode: async () => null,
      recordIssuedToken: async () => {},
      isTokenRevoked: async () => false,
      revokeToken: async () => {},
      revokeConsent: async () => false,
    },
  };
}

const tenantId = 'mdi-conformance-registry-tenant';
const testIdentityId = customerIdentityId(tenantId, 'synthetic-owner');

test('metadata registry conformance covers application, organisation, service identity and federation lifecycles', async () => {
  const provider = providerFixture();
  const report = await runCustomerMetadataRegistryConformance({
    provider, tenantId, testIdentityId, allowTestWrites: true,
  });
  assert.equal(report.passed, true, JSON.stringify(report.checks.filter(check => !check.passed)));
  for (const id of [
    'application-create-read-list-authenticate',
    'application-secret-rotation',
    'application-owner-binding',
    'organisation-membership-lifecycle',
    'service-identity-lifecycle',
    'federation-resource-lifecycle',
    'metadata-tenant-isolation',
    'metadata-test-cleanup',
  ]) assert.equal(report.checks.find(check => check.id === id)?.passed, true, id);
  assert.equal('tenantId' in report, false);
  assert.equal(JSON.stringify(report).includes(testIdentityId), false);
});

test('metadata registry conformance refuses writes without explicit test authorization', async () => {
  const provider = providerFixture();
  const report = await runCustomerMetadataRegistryConformance({ provider, tenantId, testIdentityId });
  assert.equal(report.passed, false);
  assert.equal(report.checks[0].id, 'isolated-test-write-authorization');
});

test('metadata registry conformance requires provider health check by default', async () => {
  const provider = providerFixture();
  delete provider.healthCheck;
  const report = await runCustomerMetadataRegistryConformance({
    provider, tenantId, testIdentityId, allowTestWrites: true,
  });
  assert.equal(report.passed, false);
  assert.equal(report.checks.find(check => check.id === 'provider-health')?.passed, false);
});
