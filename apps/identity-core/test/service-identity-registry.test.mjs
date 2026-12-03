import test from 'node:test';
import assert from 'node:assert/strict';
import { InMemoryServiceIdentityRegistry } from '../src/service-identity-registry.mjs';
import { PostgresServiceIdentityRegistry } from '../src/postgres-persistence.mjs';

const organisationId = 'mdi_org_' + 'a'.repeat(32);

test('in-memory service identities accept only centrally approved permission scopes', async () => {
  const registry = new InMemoryServiceIdentityRegistry();
  for (const scope of ['admin', '*', 'organisation:read write', 'unknown:manage', ' organisation:read']) {
    await assert.rejects(
      registry.create({ organisationId, name: 'Integration', scopes: [scope] }),
      { code: 'INVALID_SERVICE_SCOPES' },
    );
  }
  const created = await registry.create({
    organisationId,
    name: 'Integration',
    scopes: ['organisation:read', 'identity:read'],
  });
  assert.deepEqual(created.serviceIdentity.scopes, ['organisation:read', 'identity:read']);
  assert.equal(typeof created.clientSecret, 'string');
});

test('PostgreSQL service identities reject unapproved scopes before issuing SQL', async () => {
  let queries = 0;
  const registry = new PostgresServiceIdentityRegistry({
    async query() { queries += 1; return { rows: [] }; },
  });
  await assert.rejects(
    registry.create({ organisationId, name: 'Integration', scopes: ['admin'] }),
    { code: 'INVALID_SERVICE_SCOPES' },
  );
  assert.equal(queries, 0, 'invalid scopes must be rejected before persistence');
});
