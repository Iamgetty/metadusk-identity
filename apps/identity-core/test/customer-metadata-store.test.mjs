import test from 'node:test';
import assert from 'node:assert/strict';
import { createCustomerMetadataRegistries, validateCustomerMetadataStore, CUSTOMER_METADATA_STORE_CONTRACT_VERSION } from '../src/customer-metadata-store.mjs';

function fixture() {
  const calls = [];
  const provider = {};
  const methods = {
    applications: ['create', 'list', 'find', 'authenticate', 'rotate', 'revoke'],
    organisations: ['create', 'find', 'listForIdentity', 'membership', 'members', 'addMember', 'updateRole', 'removeMember'],
    serviceIdentities: ['create', 'find', 'authenticate', 'rotate', 'revoke'],
    federation: ['create', 'list', 'find', 'findByAudience', 'revoke'],
  };
  for (const [group, names] of Object.entries(methods)) {
    provider[group] = {};
    for (const name of names) {
      provider[group][name] = async (...args) => {
        calls.push({ group, name, args });
        return { group, name };
      };
    }
  }
  return { provider, calls };
}

test('customer metadata contract requires every registry operation', () => {
  const { provider } = fixture();
  assert.equal(validateCustomerMetadataStore(provider).contractVersion, CUSTOMER_METADATA_STORE_CONTRACT_VERSION);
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
  assert.throws(() => createCustomerMetadataRegistries({ provider: {}, tenantId: 'tenant-a' }), /missing required methods/);
});

test('provider errors propagate to the service boundary without local fallback', async () => {
  const { provider } = fixture();
  provider.applications.find = async () => { throw new Error('customer store unavailable'); };
  const registries = createCustomerMetadataRegistries({ provider, tenantId: 'tenant-a' });
  await assert.rejects(registries.applicationRegistry.find('mdi_app_id'), /customer store unavailable/);
});
