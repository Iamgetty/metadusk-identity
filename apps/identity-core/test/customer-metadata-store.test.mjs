import test from 'node:test';
import assert from 'node:assert/strict';
import { createCustomerMetadataRegistries, validateCustomerMetadataStore, CUSTOMER_METADATA_STORE_CONTRACT_VERSION, CUSTOMER_OAUTH_STATE_STORE_CONTRACT_VERSION } from '../src/customer-metadata-store.mjs';

function fixture() {
  const calls = [];
  const provider = { contractVersion: CUSTOMER_METADATA_STORE_CONTRACT_VERSION };
  const methods = {
    applications: ['create', 'list', 'find', 'authenticate', 'rotate', 'revoke'],
    organisations: ['create', 'find', 'listForIdentity', 'membership', 'members', 'addMember', 'updateRole', 'removeMember'],
    serviceIdentities: ['create', 'find', 'authenticate', 'rotate', 'revoke'],
    federation: ['create', 'list', 'find', 'findByAudience', 'revoke'],
    oauthState: ['getConsent', 'saveConsent', 'createPending', 'consumePending', 'createAuthorizationCode', 'getAuthorizationCodeChallenge', 'redeemAuthorizationCode', 'recordIssuedToken', 'isTokenRevoked', 'revokeToken', 'revokeConsent'],
  };
  for (const [group, names] of Object.entries(methods)) {
    provider[group] = group === 'oauthState' ? { contractVersion: CUSTOMER_OAUTH_STATE_STORE_CONTRACT_VERSION } : {};
    for (const name of names) {
      provider[group][name] = async (...args) => {
        calls.push({ group, name, args });
        if (group === 'oauthState' && name === 'isTokenRevoked') return false;
        return { group, name };
      };
    }
  }
  return { provider, calls };
}

test('customer metadata contract requires every registry operation', () => {
  const { provider } = fixture();
  assert.equal(validateCustomerMetadataStore(provider).contractVersion, CUSTOMER_METADATA_STORE_CONTRACT_VERSION);
  assert.equal(validateCustomerMetadataStore(provider).oauthStateContractVersion, '1.2.0');
  delete provider.federation.findByAudience;
  assert.throws(() => validateCustomerMetadataStore(provider), /federation.findByAudience/);
});

test('all registry calls are delegated with immutable tenant context', async () => {
  const { provider, calls } = fixture();
  const registries = createCustomerMetadataRegistries({ provider, tenantId: 'tenant-a' });
  await registries.applicationRegistry.create({ name: 'App' });
  await registries.organisationRegistry.addMember('org-id', 'subject-id', 'member');
  await registries.serviceIdentityRegistry.authenticate('service-id', 'secret');
  await registries.federationRegistry.findByAudience('https://resource.example');
  assert.deepEqual(calls.map(call => [call.group, call.name]), [
    ['applications', 'create'], ['organisations', 'addMember'],
    ['serviceIdentities', 'authenticate'], ['federation', 'findByAudience'],
  ]);
  for (const call of calls) assert.deepEqual(call.args.at(-1), { tenantId: 'tenant-a' });
  assert.equal(Object.isFrozen(calls[0].args.at(-1)), true);
});

test('tenant context is isolated between metadata adapters', async () => {
  const { provider, calls } = fixture();
  const first = createCustomerMetadataRegistries({ provider, tenantId: 'tenant-a' });
  const second = createCustomerMetadataRegistries({ provider, tenantId: 'tenant-b' });
  await first.applicationRegistry.find('mdi_app_id');
  await second.applicationRegistry.find('mdi_app_id');
  assert.deepEqual(calls.map(call => call.args.at(-1).tenantId), ['tenant-a', 'tenant-b']);
});

test('invalid tenant identifiers and incomplete providers fail closed', () => {
  const { provider } = fixture();
  assert.throws(() => createCustomerMetadataRegistries({ provider, tenantId: 'tenant a' }), /tenant identifier/);
  assert.throws(() => createCustomerMetadataRegistries({ provider: { contractVersion: CUSTOMER_METADATA_STORE_CONTRACT_VERSION, oauthState: { contractVersion: CUSTOMER_OAUTH_STATE_STORE_CONTRACT_VERSION } }, tenantId: 'tenant-a' }), /missing required methods/);
});

test('provider errors propagate to the service boundary without local fallback', async () => {
  const { provider } = fixture();
  provider.applications.find = async () => { throw new Error('customer store unavailable'); };
  const registries = createCustomerMetadataRegistries({ provider, tenantId: 'tenant-a' });
  await assert.rejects(registries.applicationRegistry.find('mdi_app_id'), /customer store unavailable/);
});


test('OAuth and OIDC protocol state and revocation are delegated to the customer store', async () => {
  const { provider, calls } = fixture();
  const registries = createCustomerMetadataRegistries({ provider, tenantId: 'tenant-oauth' });
  await registries.oauthStateStore.getConsent('mdi_subject_1', 'mdi_app_1');
  await registries.oauthStateStore.createPending(Buffer.from('request-hash'), { identityId: 'mdi_subject_1', clientId: 'mdi_app_1' }, 2000000000);
  await registries.oauthStateStore.consumePending(Buffer.from('request-hash'), 'mdi_subject_1');
  await registries.oauthStateStore.createAuthorizationCode(Buffer.from('code-hash'), { identityId: 'mdi_subject_1' });
  await registries.oauthStateStore.getAuthorizationCodeChallenge(Buffer.from('code-hash'), 'mdi_app_1', 'https://client.example.test/callback');
  await registries.oauthStateStore.redeemAuthorizationCode(Buffer.from('code-hash'), 'mdi_app_1', 'https://client.example.test/callback', 'synthetic-pkce-challenge');
  await registries.oauthStateStore.recordIssuedToken('jti-1', 'mdi_subject_1', 'mdi_app_1', 2000000000);
  await registries.revocationStore.revokeToken('jti-1', 'mdi_app_1', 'oidc_access', 2000000000);
  await registries.revocationStore.isTokenRevoked('jti-1');
  await registries.oauthStateStore.revokeConsent('mdi_subject_1', 'mdi_app_1');
  assert.equal(registries.oauthStateStore, registries.revocationStore);
  assert.deepEqual(calls.filter(call => call.group === 'oauthState').map(call => call.name), [
    'getConsent', 'createPending', 'consumePending', 'createAuthorizationCode',
    'getAuthorizationCodeChallenge', 'redeemAuthorizationCode', 'recordIssuedToken', 'revokeToken', 'isTokenRevoked', 'revokeConsent',
  ]);
  for (const call of calls) {
    assert.equal(call.args.at(-1).tenantId, 'tenant-oauth');
    assert.equal(Object.isFrozen(call.args.at(-1)), true);
  }
});

test('OAuth state provider failures propagate without in-memory fallback', async () => {
  const { provider } = fixture();
  provider.oauthState.isTokenRevoked = async () => { throw new Error('customer revocation store unavailable'); };
  const registries = createCustomerMetadataRegistries({ provider, tenantId: 'tenant-oauth' });
  await assert.rejects(registries.revocationStore.isTokenRevoked('jti-1'), /customer revocation store unavailable/);
});


test('customer token-revocation checks reject non-boolean results fail closed', async () => {
  const { provider } = fixture();
  provider.oauthState.isTokenRevoked = async () => undefined;
  const registries = createCustomerMetadataRegistries({ provider, tenantId: 'tenant-oauth' });
  await assert.rejects(registries.revocationStore.isTokenRevoked('jti-1'), /must return a boolean/);
});


test('customer metadata provider health check is optional and fails closed when configured', async () => {
  const { provider } = fixture();
  const defaultStore = createCustomerMetadataRegistries({ provider, tenantId: 'tenant-health' });
  assert.equal(await defaultStore.healthCheck(), true);
  provider.healthCheck = async context => context.tenantId === 'tenant-health';
  const healthyStore = createCustomerMetadataRegistries({ provider, tenantId: 'tenant-health' });
  const unhealthyStore = createCustomerMetadataRegistries({ provider, tenantId: 'tenant-other' });
  assert.equal(await healthyStore.healthCheck(), true);
  assert.equal(await unhealthyStore.healthCheck(), false);
  provider.healthCheck = async () => { throw new Error('private connection details'); };
  const failingStore = createCustomerMetadataRegistries({ provider, tenantId: 'tenant-health' });
  await assert.rejects(failingStore.healthCheck(), /private connection details/);
});


test('customer metadata store rejects missing and unsupported contract versions', () => {
  const { provider } = fixture();
  delete provider.contractVersion;
  assert.throws(() => validateCustomerMetadataStore(provider), /contractVersion must equal 1.2.0/);
  provider.contractVersion = '1.0.0';
  assert.throws(() => validateCustomerMetadataStore(provider), /contractVersion must equal 1.1.0/);
});


test('customer metadata store rejects missing and unsupported OAuth state contract versions', () => {
  const { provider } = fixture();
  delete provider.oauthState.contractVersion;
  assert.throws(() => validateCustomerMetadataStore(provider), /OAuth\/OIDC state store contractVersion must equal 1.1.0/);
  provider.oauthState.contractVersion = '0.9.0';
  assert.throws(() => validateCustomerMetadataStore(provider), /OAuth\/OIDC state store contractVersion must equal 1.1.0/);
});
