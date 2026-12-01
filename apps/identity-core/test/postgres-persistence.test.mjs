import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { PostgresIdentityRepository, PostgresSessionService } from '../src/postgres-persistence.mjs';

test('PostgreSQL identity repository uses parameterized inserts and maps persisted identity fields', async () => {
  const calls=[];
  const pool={query:async(sql,values)=>{calls.push({sql,values});return{rows:[{
    id:'mdi_test',email_normalized:'person@example.test',display_name:'Person',
    password_hash:'scrypt$hash',status:'active',
    created_at:new Date('2026-01-01T00:00:00Z'),updated_at:new Date('2026-01-01T00:00:00Z'),
  }]};}};
  const repository=new PostgresIdentityRepository(pool);
  const record=await repository.create({email:'person@example.test',displayName:'Person',passwordHash:'scrypt$hash'});
  assert.equal(record.email,'person@example.test');
  assert.equal(record.passwordHash,'scrypt$hash');
  assert.match(calls[0].sql,/VALUES\(\$1,\$2,\$2,\$3,\$4\)/);
  assert.deepEqual(calls[0].values.slice(1),['person@example.test','Person','scrypt$hash']);
});

test('PostgreSQL identity repository maps unique email conflicts to stable domain error', async () => {
  const pool={query:async()=>{throw Object.assign(new Error('duplicate'),{code:'23505'});}};
  const repository=new PostgresIdentityRepository(pool);
  await assert.rejects(repository.create({email:'taken@example.test',displayName:'Taken',passwordHash:'hash'}),{code:'IDENTITY_EXISTS'});
});

test('PostgreSQL session service persists only a SHA-256 token digest and returns opaque bearer token once', async () => {
  const calls=[];
  const client={query:async(sql,values)=>{calls.push({sql,values});if(sql.includes('SELECT id FROM identities'))return{rows:[{id:'mdi_identity'}]};return{rowCount:1,rows:[]};},release(){}};
  const pool={query:async()=>({rows:[]}),connect:async()=>client};
  const sessions=new PostgresSessionService(pool,{ttlSeconds:600,now:()=>Date.parse('2026-01-01T00:00:00Z')});
  const created=await sessions.create('mdi_identity');
  const insert=calls.find(call=>call.sql.includes('INSERT INTO identity_sessions'));
  assert.equal(created.token.length,43);
  assert.equal(insert.values[0].length,32);
  assert.deepEqual(insert.values[0],createHash('sha256').update(created.token,'utf8').digest());
  assert.equal(insert.values[1],'mdi_identity');
  assert.equal(created.expiresAt,'2026-01-01T00:10:00.000Z');
  assert.doesNotMatch(insert.sql,/token\s*\)/i);
  assert.ok(calls.some(call=>call.sql.includes('FOR SHARE')));
  assert.ok(calls.some(call=>call.sql==='COMMIT'));
});

test('PostgreSQL session lookup rejects malformed tokens and maps active session rows', async () => {
  const calls=[];
  const pool={query:async(sql,values)=>{calls.push({sql,values});return{rows:[{
    identity_id:'mdi_identity',created_at:new Date('2026-01-01T00:00:00Z'),
    expires_at:new Date('2026-01-01T01:00:00Z'),
  }]};}};
  const sessions=new PostgresSessionService(pool);
  assert.equal(await sessions.get('short'),null);
  assert.equal(calls.length,0);
  const session=await sessions.get('A'.repeat(43));
  assert.equal(session.identityId,'mdi_identity');
  assert.equal(session.authTime,'2026-01-01T00:00:00.000Z');
  assert.match(calls[0].sql,/s\.revoked_at IS NULL AND s\.expires_at>now\(\)/);
});

test('PostgreSQL session revocation is idempotent and identity-wide revocation returns count', async () => {
  const calls=[];
  const pool={query:async(sql,values)=>{calls.push({sql,values});return{rowCount:sql.includes('identity_id=$1')?3:1,rows:[]};}};
  const sessions=new PostgresSessionService(pool);
  assert.equal(await sessions.revoke('B'.repeat(43)),true);
  assert.equal(await sessions.revokeAllForIdentity('mdi_identity'),3);
  assert.match(calls[0].sql,/revoked_at=now\(\)/);
});
