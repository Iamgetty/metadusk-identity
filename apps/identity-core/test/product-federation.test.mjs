import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes, createHash } from 'node:crypto';
import { InMemoryIdentityRepository } from '../src/identity-repository.mjs';
import { IdentityService } from '../src/identity-service.mjs';
import { InMemoryApplicationRegistry } from '../src/application-registry.mjs';
import { Ed25519SigningKeyStore } from '../src/oauth-signing-keys.mjs';
import { OpenIdConnectServer } from '../src/oidc-server.mjs';
import { InMemoryFederationRegistry, ProductFederationService } from '../src/product-federation.mjs';

async function fixture() {
  const identities = new IdentityService(new InMemoryIdentityRepository());
  const owner = await identities.register({ email:'federation@example.test', displayName:'Federation Owner', password:'correct horse battery' });
  const apps = new InMemoryApplicationRegistry();
  const source = await apps.create({ ownerIdentityId:owner.id, name:'Source product', type:'public', redirectUris:['https://source.example.test/cb'], scopes:['openid','profile'] });
  const caller = await apps.create({ ownerIdentityId:owner.id, name:'Target product', type:'confidential', redirectUris:['https://target.example.test/cb'], scopes:[] });
  const keys = new Ed25519SigningKeyStore();
  const oidc = new OpenIdConnectServer({ applicationRegistry:apps, identityService:identities, signingKeys:keys, issuer:'https://identity.example.test' });
  const registry = new InMemoryFederationRegistry();
  const federation = new ProductFederationService({ registry, applications:apps, identities, oidcServer:oidc, signingKeys:keys, issuer:'https://identity.example.test' });
  const verifier = randomBytes(32).toString('base64url');
  const challenge = createHash('sha256').update(verifier).digest('base64url');
  const start = await oidc.beginAuthorization({ identityId:owner.id, authTime:new Date().toISOString(), clientId:source.application.clientId, redirectUri:source.application.redirectUris[0], scope:'openid profile', state:randomBytes(16).toString('base64url'), nonce:randomBytes(16).toString('base64url'), codeChallenge:challenge, codeChallengeMethod:'S256' });
  const consent = await oidc.completeConsent({ identityId:owner.id, consentRequestId:start.consent_request_id, decision:'approve' });
  const code = new URL(consent.redirect_url).searchParams.get('code');
  const tokens = await oidc.exchangeCode({ code, clientId:source.application.clientId, redirectUri:source.application.redirectUris[0], codeVerifier:verifier });
  const resource = await federation.createResource({ ownerIdentityId:owner.id, name:'Target API', audience:'https://wrong-audience.example.test/', clientIds:[caller.application.clientId], scopes:['records:read','records:write'] });
  return { identities, owner, apps, source, caller, keys, oidc, registry, federation, tokens, resource };
}

test('resource registration validates canonical HTTPS audience, owner and unique scopes', async () => {
  const f=await fixture();
  await assert.rejects(f.federation.createResource({ownerIdentityId:f.owner.id,name:'Non-canonical API',audience:'https://api.example.test',clientIds:[f.caller.application.clientId],scopes:['records:read']}),{code:'INVALID_RESOURCE_AUDIENCE'});
  await assert.rejects(f.federation.createResource({ownerIdentityId:f.owner.id,name:'Bad API',audience:'http://api.example.test/',clientIds:[f.caller.application.clientId],scopes:['records:read']}),{code:'INVALID_RESOURCE_AUDIENCE'});
  await assert.rejects(f.federation.createResource({ownerIdentityId:'mdi_missing',name:'Bad API',audience:'https://other.example.test/',clientIds:[f.caller.application.clientId],scopes:['records:read']}),{code:'INVALID_RESOURCE_OWNER'});
  await assert.rejects(f.federation.createResource({ownerIdentityId:f.owner.id,name:'Bad API',audience:'https://other.example.test/',clientIds:[f.caller.application.clientId],scopes:['bad scope']}),{code:'INVALID_RESOURCE_SCOPES'});
});

test('resource registration only trusts active applications owned by its owner', async () => {
  const f=await fixture();
  await assert.rejects(f.federation.createResource({ownerIdentityId:f.owner.id,name:'Foreign API',audience:'https://foreign.example.test/',clientIds:['mdi_app_'+'f'.repeat(32)],scopes:['records:read']}),{code:'INVALID_RESOURCE_CLIENTS'});
});

test('resource audience cannot be registered twice while active and can be revoked by owner', async () => {
  const f=await fixture();
  await assert.rejects(f.federation.createResource({ownerIdentityId:f.owner.id,name:'Duplicate',audience:f.resource.audience,clientIds:[f.caller.application.clientId],scopes:['records:read']}),{code:'RESOURCE_AUDIENCE_EXISTS'});
  assert.equal(await f.registry.revoke(f.resource.id,'mdi_other'),false);
  assert.equal(await f.registry.revoke(f.resource.id,f.owner.id),true);
  assert.equal((await f.registry.find(f.resource.id)).status,'revoked');
});

test('resource registry lists only the requesting owner resources', async () => {
  const f=await fixture();
  assert.equal((await f.registry.list(f.owner.id)).length,1);
  assert.deepEqual(await f.registry.list('mdi_other'),[]);
});

test('federated exchange requires authenticated confidential client and trusted target', async () => {
  const f=await fixture();
  await assert.rejects(f.federation.exchange({clientId:f.caller.application.clientId,clientSecret:'wrong secret',subjectToken:f.tokens.access_token,audience:f.resource.audience}),{code:'INVALID_CLIENT'});
  await assert.rejects(f.federation.exchange({clientId:f.caller.application.clientId,clientSecret:f.caller.clientSecret,subjectToken:f.tokens.access_token,audience:'https://unknown.example.test/'}),{code:'INVALID_TARGET'});
});

test('federated exchange requires client allow-list membership and active OIDC subject', async () => {
  const f=await fixture();
  const other=await f.apps.create({ownerIdentityId:f.owner.id,name:'Untrusted caller',type:'confidential',redirectUris:['https://other.example.test/cb'],scopes:[]});
  await assert.rejects(f.federation.exchange({clientId:other.application.clientId,clientSecret:other.clientSecret,subjectToken:f.tokens.access_token,audience:f.resource.audience}),{code:'UNAUTHORIZED_CLIENT'});
  await f.identities.setStatus(f.owner.id,'suspended');
  await assert.rejects(f.federation.exchange({clientId:f.caller.application.clientId,clientSecret:f.caller.clientSecret,subjectToken:f.tokens.access_token,audience:f.resource.audience}),{code:'INVALID_SUBJECT_TOKEN'});
});

test('exchange issues short-lived audience-bound delegated token with subject and actor claims', async () => {
  const f=await fixture();
  const result=await f.federation.exchange({clientId:f.caller.application.clientId,clientSecret:f.caller.clientSecret,subjectToken:f.tokens.access_token,audience:f.resource.audience,scope:'records:read'});
  const claims=f.keys.verifyToken(result.access_token);
  assert.equal(result.token_type,'Bearer');
  assert.equal(result.expires_in,300);
  assert.equal(claims.sub,f.owner.id);
  assert.equal(claims.aud,f.resource.audience);
  assert.equal(claims.client_id,f.caller.application.clientId);
  assert.equal(claims.act.sub,f.caller.application.clientId);
  assert.equal(claims.scope,'records:read');
  assert.equal(claims.token_use,'federated_access');
});

test('requested scopes cannot exceed resource grants', async () => {
  const f=await fixture();
  await assert.rejects(f.federation.exchange({clientId:f.caller.application.clientId,clientSecret:f.caller.clientSecret,subjectToken:f.tokens.access_token,audience:f.resource.audience,scope:'records:admin'}),{code:'INVALID_SCOPE'});
});

test('federated token validation checks audience and required scopes', async () => {
  const f=await fixture();
  const result=await f.federation.exchange({clientId:f.caller.application.clientId,clientSecret:f.caller.clientSecret,subjectToken:f.tokens.access_token,audience:f.resource.audience,scope:'records:read'});
  assert.ok(await f.federation.validate(result.access_token,{audience:f.resource.audience,scope:'records:read'}));
  assert.equal(await f.federation.validate(result.access_token,{audience:'https://wrong.example.test/'}),null);
  assert.equal(await f.federation.validate(result.access_token,{scope:'records:write'}),null);
});

test('federated token revocation is bound to the exchanging client', async () => {
  const f=await fixture();
  const result=await f.federation.exchange({clientId:f.caller.application.clientId,clientSecret:f.caller.clientSecret,subjectToken:f.tokens.access_token,audience:f.resource.audience});
  assert.equal(f.federation.revoke(result.access_token,'mdi_app_'+'f'.repeat(32)),false);
  assert.equal(f.federation.revoke(result.access_token,f.caller.application.clientId),true);
  assert.equal(await f.federation.validate(result.access_token,{audience:f.resource.audience}),null);
});

test('federation metadata advertises only implemented token exchange capabilities', async () => {
  const f=await fixture(), metadata=f.federation.metadata();
  assert.deepEqual(metadata.grant_types_supported,['urn:ietf:params:oauth:grant-type:token-exchange']);
  assert.deepEqual(metadata.token_endpoint_auth_methods_supported,['client_secret_basic']);
  assert.ok(metadata.jwks_uri.endsWith('/oauth2/jwks'));
});

test('unsupported token types are rejected and revoked resources invalidate existing tokens', async () => {
  const f=await fixture();
  await assert.rejects(f.federation.exchange({clientId:f.caller.application.clientId,clientSecret:f.caller.clientSecret,subjectToken:f.tokens.access_token,subjectTokenType:'urn:ietf:params:oauth:token-type:id_token',audience:f.resource.audience}),{code:'INVALID_TOKEN_TYPE'});
  const result=await f.federation.exchange({clientId:f.caller.application.clientId,clientSecret:f.caller.clientSecret,subjectToken:f.tokens.access_token,audience:f.resource.audience,scope:'records:read'});
  assert.ok(await f.federation.validate(result.access_token,{audience:f.resource.audience}));
  await f.registry.revoke(f.resource.id,f.owner.id);
  assert.equal(await f.federation.validate(result.access_token,{audience:f.resource.audience}),null);
});


test('federated token revocation uses the injected durable revocation store', async () => {
  const revoked = new Set();
  const calls = [];
  const revocationStore = {
    async isTokenRevoked(jti) { return revoked.has(jti); },
    async revokeToken(jti, clientId, tokenUse, expiresAt) {
      calls.push({ jti, clientId, tokenUse, expiresAt });
      revoked.add(jti);
    },
  };
  const f = await fixture();
  const federation = new ProductFederationService({
    registry: f.registry, applications: f.apps, identities: f.identities,
    oidcServer: f.oidc, signingKeys: f.keys, issuer: 'https://identity.example.test',
    revocationStore,
  });
  const issued = await federation.exchange({
    clientId: f.caller.application.clientId, clientSecret: f.caller.clientSecret,
    subjectToken: f.tokens.access_token, audience: f.resource.audience,
  });
  const claims = f.keys.verifyToken(issued.access_token);
  assert.ok(await federation.validate(issued.access_token,{audience:f.resource.audience}));
  assert.equal(await federation.revokeAsync(issued.access_token, f.caller.application.clientId), true);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].jti, claims.jti);
  assert.equal(calls[0].clientId, f.caller.application.clientId);
  assert.equal(calls[0].tokenUse, 'federated_access');
  assert.equal(calls[0].expiresAt, claims.exp);
  assert.equal(await federation.validate(issued.access_token), null);
});

test('synchronous federation revocation refuses process-local fallback with durable storage', async () => {
  const f = await fixture();
  const store = { isTokenRevoked: async () => false, revokeToken: async () => {} };
  const federation = new ProductFederationService({
    registry: f.registry, applications: f.apps, identities: f.identities,
    oidcServer: f.oidc, signingKeys: f.keys, issuer: 'https://identity.example.test',
    revocationStore: store,
  });
  const issued = await federation.exchange({
    clientId: f.caller.application.clientId, clientSecret: f.caller.clientSecret,
    subjectToken: f.tokens.access_token, audience: f.resource.audience,
  });
  assert.throws(() => federation.revoke(issued.access_token, f.caller.application.clientId), /Use revokeAsync/);
});

test('federated token validation requires an explicit canonical audience',async()=>{const f=await fixture(),result=await f.federation.exchange({clientId:f.caller.application.clientId,clientSecret:f.caller.clientSecret,subjectToken:f.tokens.access_token,audience:f.resource.audience,scope:'records:read'});assert.equal(await f.federation.validate(result.access_token),null);assert.equal(await f.federation.validate(result.access_token,{audience:'https://api.target.example.test/'}),null);assert.ok(await f.federation.validate(result.access_token,{audience:f.resource.audience}));});


test('revoked resource tokens stay invalid after the same audience is registered again', async () => {
  const f = await fixture();
  const issued = await f.federation.exchange({
    clientId: f.caller.application.clientId,
    clientSecret: f.caller.clientSecret,
    subjectToken: f.tokens.access_token,
    audience: f.resource.audience,
    scope: 'records:read',
  });
  const originalClaims = f.keys.verifyToken(issued.access_token);
  assert.equal(originalClaims.resource_id, f.resource.id);
  assert.ok(await f.federation.validate(issued.access_token, { audience: f.resource.audience }));

  assert.equal(await f.registry.revoke(f.resource.id, f.owner.id), true);
  const replacement = await f.federation.createResource({
    ownerIdentityId: f.owner.id,
    name: 'Replacement Target API',
    audience: f.resource.audience,
    clientIds: [f.caller.application.clientId],
    scopes: ['records:read'],
  });
  assert.notEqual(replacement.id, f.resource.id);
  assert.equal(await f.federation.validate(issued.access_token, { audience: f.resource.audience }), null);
  assert.equal((await f.registry.findByAudience(f.resource.audience)).id, replacement.id);
  const renewed = await f.federation.exchange({
    clientId: f.caller.application.clientId,
    clientSecret: f.caller.clientSecret,
    subjectToken: f.tokens.access_token,
    audience: f.resource.audience,
    scope: 'records:read',
  });
  assert.ok(await f.federation.validate(renewed.access_token, { audience: f.resource.audience }));
});
