import test from 'node:test';
import assert from 'node:assert/strict';
import { customerIdentityId } from '../src/customer-identity-provider.mjs';
import { createCustomerAccountDeletionServices } from '../src/customer-account-deletion.mjs';

const tenantId = 'tenant-a';
const identityId = customerIdentityId(tenantId, 'customer-user-1');

test('customer account deletion schedules a fixed 30-day window through tenant-owned lifecycle authority', async () => {
  let received;
  const requestedAt = new Date(Date.now()).toISOString();
  const scheduledFor = new Date(Date.parse(requestedAt) + 30*24*60*60*1000).toISOString();
  const service = createCustomerAccountDeletionServices({ tenantId, provider: {
    async requestAccountDeletion(subject, input, context) {
      received = { subject, input, tenantId: context.tenantId };
      return { status:'pending_deletion', requestedAt, scheduledFor, gracePeriodDays:30 };
    },
  }});
  const result = await service.request(identityId, { requestId:'request-123' });
  assert.deepEqual(result, { status:'pending_deletion', requestedAt, scheduledFor, gracePeriodDays:30 });
  assert.deepEqual(received, { subject:'customer-user-1', input:{requestId:'request-123'}, tenantId });
});

test('customer account deletion rejects foreign tenant identities before provider access', async () => {
  let called = false;
  const service = createCustomerAccountDeletionServices({ tenantId, provider: {
    async requestAccountDeletion() { called = true; return null; },
  }});
  await assert.rejects(service.request(customerIdentityId('tenant-b','customer-user-1')), { code:'INVALID_ACCOUNT_DELETION_REQUEST' });
  assert.equal(called,false);
});

test('customer account deletion fails closed when the provider returns a non-30-day grace period', async () => {
  const now = new Date().toISOString();
  const service = createCustomerAccountDeletionServices({ tenantId, provider: {
    async requestAccountDeletion() { return {status:'pending_deletion',requestedAt:now,scheduledFor:new Date(Date.now()+7*86400000).toISOString(),gracePeriodDays:7}; },
  }});
  await assert.rejects(service.request(identityId), { code:'INVALID_ACCOUNT_DELETION_RESULT' });
});

test('customer pending-deletion recovery verifies proof at provider and issues only an active identity session', async () => {
  let received;
  const service = createCustomerAccountDeletionServices({ tenantId, provider: {
    async cancelPendingDeletion(input, context) {
      received = { input, tenantId:context.tenantId };
      return { cancelled:true, subject:'customer-user-1', sessionToken:'s'.repeat(43),
        expiresAt:new Date(Date.now()+60_000).toISOString(), authTime:new Date(Date.now()-1_000).toISOString() };
    },
    async getIdentity(subject) { return {subject,email:'person@example.test',displayName:'Synthetic User',status:'active'}; },
  }});
  const result = await service.cancelPendingDeletion({email:'Person@example.test',password:'synthetic password 123',
    mfaMethod:'webauthn',mfaResponse:{id:'AQID',rawId:'AQID',type:'public-key',
      response:{clientDataJSON:'AQID',authenticatorData:'BAUG',signature:'BwgJ'}},requestId:'request-123'});
  assert.equal(received.tenantId,tenantId);
  assert.equal(received.input.email,'person@example.test');
  assert.equal(received.input.mfaMethod,'webauthn');
  assert.equal(received.input.mfaProof.response.signature,'BwgJ');
  assert.equal(result.cancelled,true);
  assert.equal(result.identity.id,identityId);
  assert.equal(result.token,'s'.repeat(43));
});

test('customer pending-deletion recovery revokes a session if identity is no longer active', async () => {
  let revoked = false;
  const service = createCustomerAccountDeletionServices({ tenantId, provider: {
    async cancelPendingDeletion() { return {cancelled:true,subject:'customer-user-1',sessionToken:'s'.repeat(43),
      expiresAt:new Date(Date.now()+60_000).toISOString(),authTime:new Date(Date.now()-1_000).toISOString()}; },
    async getIdentity(subject) { return {subject,status:'suspended'}; },
    async revokeSession(token,context) { revoked=token==='s'.repeat(43)&&context.tenantId===tenantId; },
  }});
  await assert.rejects(service.cancelPendingDeletion({email:'person@example.test',password:'synthetic password 123',mfaCode:'123456'}), {code:'INVALID_DELETION_RECOVERY'});
  assert.equal(revoked,true);
});

test('customer pending-deletion recovery refuses malformed proof and provider configuration', async () => {
  const service = createCustomerAccountDeletionServices({ tenantId, provider:{} });
  await assert.rejects(service.cancelPendingDeletion({email:'person@example.test',password:'synthetic password 123',mfaCode:'bad'}), {code:'INVALID_DELETION_RECOVERY'});
  await assert.rejects(service.cancelPendingDeletion({email:'person@example.test',password:'synthetic password 123',mfaCode:'123456'}), {code:'CAPABILITY_NOT_CONFIGURED'});
});


test('HTTP account-deletion request accepts bounded WebAuthn step-up proof and schedules deletion', async t => {
  const { createIdentityHttpServer } = await import('../src/http-server.mjs');
  let received;
  const identity = { id:identityId, status:'active' };
  const server = createIdentityHttpServer({
    identityService:{},
    authenticationService:{
      async authenticate(){return{identity,authTime:new Date().toISOString()};},
    },
    accountDeletionService:{async request(id,input){return{status:'pending_deletion',gracePeriodDays:30};}},
    accountSecurityService:{async verifyCurrentMfa(id,proof,method){received={id,proof,method};return{required:true,verified:true};}},
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  t.after(()=>new Promise(resolve=>server.close(resolve)));
  const proof={id:'AQID',rawId:'AQID',type:'public-key',response:{clientDataJSON:'AQID',authenticatorData:'BAUG',signature:'BwgJ'}};
  const response=await fetch('http://127.0.0.1:'+server.address().port+'/v1/account-deletion/requests',{
    method:'POST',headers:{'content-type':'application/json',authorization:'Bearer '+('s'.repeat(43))},
    body:JSON.stringify({confirmation:'DELETE MY ACCOUNT',mfaMethod:'webauthn',mfaResponse:proof}),
  });
  assert.equal(response.status,202);
  assert.equal(received.id,identityId);
  assert.equal(received.method,'webauthn');
  assert.equal(received.proof.response.signature,'BwgJ');
});

test('HTTP account-deletion cancellation forwards typed MFA proof to customer recovery authority', async t => {
  const { createIdentityHttpServer } = await import('../src/http-server.mjs');
  let received;
  const identity={id:identityId,status:'active'};
  const server=createIdentityHttpServer({
    identityService:{},
    authenticationService:{
      async cancelPendingDeletion(input){received=input;return{identity,token:'r'.repeat(43),expiresAt:new Date(Date.now()+60_000).toISOString()};},
    },
    accountDeletionService:{},
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  t.after(()=>new Promise(resolve=>server.close(resolve)));
  const proof={id:'AQID',rawId:'AQID',type:'public-key',response:{clientDataJSON:'AQID',authenticatorData:'BAUG',signature:'BwgJ'}};
  const response=await fetch('http://127.0.0.1:'+server.address().port+'/v1/account-deletion/cancel',{
    method:'POST',headers:{'content-type':'application/json'},
    body:JSON.stringify({email:'person@example.test',password:'synthetic password 123',mfaMethod:'webauthn',mfaResponse:proof}),
  });
  assert.equal(response.status,200);
  assert.equal(received.mfaMethod,'webauthn');
  assert.equal(received.mfaResponse.response.signature,'BwgJ');
});
