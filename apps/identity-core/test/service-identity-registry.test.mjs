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


test('service identity permission updates are owner-organisation bound and advance token version',async()=>{
 const registry=new InMemoryServiceIdentityRegistry(),created=await registry.create({organisationId,name:'Scoped integration',scopes:['organisation:read','identity:read']});
 const updated=await registry.updateScopes(created.serviceIdentity.id,organisationId,['organisation:read']);
 assert.deepEqual(updated.scopes,['organisation:read']);
 assert.equal(updated.tokenVersion,2);
 assert.equal(await registry.updateScopes(created.serviceIdentity.id,'mdi_org_'+'b'.repeat(32),['identity:read']),null);
 await assert.rejects(registry.updateScopes(created.serviceIdentity.id,organisationId,['*']),{code:'INVALID_SERVICE_SCOPES'});
});


test('PostgreSQL service identity scope updates require active organisation ownership and advance token version',async()=>{
 let statement,args;
 const registry=new PostgresServiceIdentityRegistry({async query(sql,values){statement=sql;args=values;return{rows:[{id:'mdi_svc_'+'c'.repeat(32),organisation_id:organisationId,name:'Worker',scopes:['organisation:read'],status:'active',token_version:2,created_at:new Date(0),updated_at:new Date(0)}]}}});
 const updated=await registry.updateScopes('mdi_svc_'+'c'.repeat(32),organisationId,['organisation:read']);
 assert.equal(updated.tokenVersion,2);
 assert.match(statement,/JOIN identities owner/);
 assert.match(statement,/o\.status='active'/);
 assert.deepEqual(args,['mdi_svc_'+'c'.repeat(32),organisationId,['organisation:read']]);
});


test('service identity listings are organisation-scoped and never expose credential hashes',async()=>{
 const registry=new InMemoryServiceIdentityRegistry(),first=await registry.create({organisationId,name:'First worker',scopes:['organisation:read']}),otherOrg='mdi_org_'+'e'.repeat(32);
 await registry.create({organisationId:otherOrg,name:'Other worker',scopes:['organisation:read']});
 const listed=await registry.list(organisationId);
 assert.equal(listed.length,1);
 assert.equal(listed[0].id,first.serviceIdentity.id);
 assert.equal('secretHash' in listed[0],false);
 assert.equal('clientSecret' in listed[0],false);
});
