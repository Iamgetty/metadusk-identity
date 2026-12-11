import test from'node:test';import assert from'node:assert/strict';import{createHash,randomBytes}from'node:crypto';import{InMemoryIdentityRepository}from'../src/identity-repository.mjs';import{IdentityService}from'../src/identity-service.mjs';import{InMemoryApplicationRegistry}from'../src/application-registry.mjs';import{Ed25519SigningKeyStore}from'../src/oauth-signing-keys.mjs';import{OpenIdConnectServer}from'../src/oidc-server.mjs';
async function fixture(){const identityService=new IdentityService(new InMemoryIdentityRepository()),identity=await identityService.register({email:'oidc-user@example.test',displayName:'OIDC User',password:'correct horse battery'}),apps=new InMemoryApplicationRegistry(),app=await apps.create({ownerIdentityId:'mdi_owner',name:'OIDC app',type:'public',redirectUris:['https://client.example.test/callback'],scopes:['openid','profile','email']}),keys=new Ed25519SigningKeyStore(),oidc=new OpenIdConnectServer({applicationRegistry:apps,identityService,signingKeys:keys,issuer:'https://identity.example.test'}),verifier=randomBytes(32).toString('base64url'),challenge=createHash('sha256').update(verifier).digest('base64url'),start=()=>oidc.beginAuthorization({identityId:identity.id,authTime:new Date().toISOString(),clientId:app.application.clientId,redirectUri:app.application.redirectUris[0],scope:'openid profile email',state:randomBytes(16).toString('base64url'),nonce:randomBytes(16).toString('base64url'),codeChallenge:challenge,codeChallengeMethod:'S256'});return{identityService,identity,apps,app,keys,oidc,verifier,challenge,start}}
test('authorization validates exact redirect URI, state, nonce and mandatory PKCE S256',async()=>{const f=await fixture();await assert.rejects(f.oidc.beginAuthorization({identityId:f.identity.id,authTime:new Date().toISOString(),clientId:f.app.application.clientId,redirectUri:'https://attacker.example/cb',scope:'openid',state:'s'.repeat(20),nonce:'n'.repeat(20),codeChallenge:f.challenge}),{code:'INVALID_REDIRECT_URI'});await assert.rejects(f.oidc.beginAuthorization({identityId:f.identity.id,authTime:new Date().toISOString(),clientId:f.app.application.clientId,redirectUri:f.app.application.redirectUris[0],scope:'openid',state:'short',nonce:'n'.repeat(20),codeChallenge:f.challenge}),{code:'INVALID_STATE'});await assert.rejects(f.oidc.beginAuthorization({identityId:f.identity.id,authTime:new Date().toISOString(),clientId:f.app.application.clientId,redirectUri:f.app.application.redirectUris[0],scope:'openid',state:'s'.repeat(20),nonce:'n'.repeat(20),codeChallenge:'x'.repeat(43),codeChallengeMethod:'plain'}),{code:'INVALID_PKCE'})});
test('authorization requires openid and limits scopes to OIDC and application grants',async()=>{const f=await fixture();await assert.rejects(f.oidc.beginAuthorization({identityId:f.identity.id,authTime:new Date().toISOString(),clientId:f.app.application.clientId,redirectUri:f.app.application.redirectUris[0],scope:'profile',state:'s'.repeat(20),nonce:'n'.repeat(20),codeChallenge:f.challenge}),{code:'INVALID_SCOPE'});await assert.rejects(f.oidc.beginAuthorization({identityId:f.identity.id,authTime:new Date().toISOString(),clientId:f.app.application.clientId,redirectUri:f.app.application.redirectUris[0],scope:'openid applications:manage',state:'s'.repeat(20),nonce:'n'.repeat(20),codeChallenge:f.challenge}),{code:'INVALID_SCOPE'})});
test('consent is identity-bound, required once, and deny redirects with access_denied',async()=>{const f=await fixture(),r=await f.start();assert.equal(r.consent_required,true);await assert.rejects(f.oidc.completeConsent({identityId:'mdi_other',consentRequestId:r.consent_request_id,decision:'approve'}),{code:'INVALID_CONSENT'});const denied=await f.oidc.completeConsent({identityId:f.identity.id,consentRequestId:r.consent_request_id,decision:'deny'});assert.equal(denied.approved,false);assert.match(denied.redirect_url,/error=access_denied/)});
test('approved consent issues one-time authorization code and records granted scopes',async()=>{const f=await fixture(),r=await f.start(),approved=await f.oidc.completeConsent({identityId:f.identity.id,consentRequestId:r.consent_request_id,decision:'approve'});assert.equal(approved.approved,true);assert.match(approved.redirect_url,/code=/);assert.equal((await f.start()).consent_required,false)});
test('authorization code is single-use but a PKCE mismatch does not consume it',async()=>{const f=await fixture(),r=await f.start(),a=await f.oidc.completeConsent({identityId:f.identity.id,consentRequestId:r.consent_request_id,decision:'approve'}),code=new URL(a.redirect_url).searchParams.get('code');await assert.rejects(f.oidc.exchangeCode({code,clientId:f.app.application.clientId,redirectUri:f.app.application.redirectUris[0],codeVerifier:'z'.repeat(43)}),{code:'INVALID_GRANT'});const tokens=await f.oidc.exchangeCode({code,clientId:f.app.application.clientId,redirectUri:f.app.application.redirectUris[0],codeVerifier:f.verifier});assert.ok(tokens.access_token);await assert.rejects(f.oidc.exchangeCode({code,clientId:f.app.application.clientId,redirectUri:f.app.application.redirectUris[0],codeVerifier:f.verifier}),{code:'INVALID_GRANT'})});
test('exchange issues distinct signed ID and access tokens with OIDC claims',async()=>{const f=await fixture(),r=await f.start(),a=await f.oidc.completeConsent({identityId:f.identity.id,consentRequestId:r.consent_request_id,decision:'approve'}),code=new URL(a.redirect_url).searchParams.get('code'),t=await f.oidc.exchangeCode({code,clientId:f.app.application.clientId,redirectUri:f.app.application.redirectUris[0],codeVerifier:f.verifier}),id=f.keys.verifyToken(t.id_token),access=f.keys.verifyToken(t.access_token);assert.equal(id.sub,f.identity.id);assert.equal(id.aud,f.app.application.clientId);assert.ok(id.nonce);assert.ok(id.auth_time);assert.equal(access.token_use,'oidc_access');assert.equal(access.sub,f.identity.id);assert.deepEqual(await f.oidc.userInfo(t.access_token),{sub:f.identity.id,name:'OIDC User',email:'oidc-user@example.test',email_verified:false})});
test('user access-token revocation and consent revocation invalidate userinfo',async()=>{const f=await fixture(),r=await f.start(),a=await f.oidc.completeConsent({identityId:f.identity.id,consentRequestId:r.consent_request_id,decision:'approve'}),code=new URL(a.redirect_url).searchParams.get('code'),t=await f.oidc.exchangeCode({code,clientId:f.app.application.clientId,redirectUri:f.app.application.redirectUris[0],codeVerifier:f.verifier});assert.equal(await f.oidc.revoke(t.access_token,f.app.application.clientId),true);await assert.rejects(f.oidc.userInfo(t.access_token),{code:'INVALID_TOKEN'})});
test('consent revocation invalidates outstanding access tokens and requires new consent',async()=>{const f=await fixture(),r=await f.start(),a=await f.oidc.completeConsent({identityId:f.identity.id,consentRequestId:r.consent_request_id,decision:'approve'}),code=new URL(a.redirect_url).searchParams.get('code'),t=await f.oidc.exchangeCode({code,clientId:f.app.application.clientId,redirectUri:f.app.application.redirectUris[0],codeVerifier:f.verifier});assert.equal(await f.oidc.revokeConsent(f.identity.id,f.app.application.clientId),true);await assert.rejects(f.oidc.userInfo(t.access_token),{code:'INVALID_TOKEN'});assert.equal((await f.start()).consent_required,true)});
test('discovery advertises implemented OIDC capabilities and only S256 PKCE',async()=>{const f=await fixture(),m=f.oidc.metadata();assert.deepEqual(m.response_types_supported,['code']);assert.deepEqual(m.code_challenge_methods_supported,['S256']);assert.ok(m.userinfo_endpoint.endsWith('/oauth2/userinfo'));assert.deepEqual(m.id_token_signing_alg_values_supported,['EdDSA']);assert.deepEqual(m.grant_types_supported,['authorization_code','refresh_token'])});

test('consent approval fails if identity becomes inactive while consent is pending',async()=>{const f=await fixture(),r=await f.start();await f.identityService.setStatus?.(f.identity.id,'suspended');await assert.rejects(f.oidc.completeConsent({identityId:f.identity.id,consentRequestId:r.consent_request_id,decision:'approve'}),{code:'INVALID_CONSENT'});});
test('authorization code exchange refuses inactive identity before issuing tokens',async()=>{const f=await fixture(),r=await f.start(),a=await f.oidc.completeConsent({identityId:f.identity.id,consentRequestId:r.consent_request_id,decision:'approve'}),code=new URL(a.redirect_url).searchParams.get('code');await f.identityService.setStatus?.(f.identity.id,'suspended');await assert.rejects(f.oidc.exchangeCode({code,clientId:f.app.application.clientId,redirectUri:f.app.application.redirectUris[0],codeVerifier:f.verifier}),{code:'INVALID_IDENTITY'});});

test('consent approval fails if client becomes inactive while consent is pending',async()=>{const f=await fixture(),r=await f.start();await f.apps.revoke(f.app.application.clientId,'mdi_owner');await assert.rejects(f.oidc.completeConsent({identityId:f.identity.id,consentRequestId:r.consent_request_id,decision:'approve'}),{code:'INVALID_CONSENT'});});

test('authorization-code client and redirect binding failures do not consume the code',async()=>{
 const f=await fixture(),r=await f.start(),approved=await f.oidc.completeConsent({identityId:f.identity.id,consentRequestId:r.consent_request_id,decision:'approve'}),code=new URL(approved.redirect_url).searchParams.get('code');
 const other=await f.apps.create({ownerIdentityId:'mdi_owner',name:'Other public client',type:'public',redirectUris:['https://other.example.test/callback'],scopes:['openid']});
 await assert.rejects(f.oidc.exchangeCode({code,clientId:other.application.clientId,redirectUri:other.application.redirectUris[0],codeVerifier:f.verifier}),{code:'INVALID_GRANT'});
 await assert.rejects(f.oidc.exchangeCode({code,clientId:f.app.application.clientId,redirectUri:'https://attacker.example.test/callback',codeVerifier:f.verifier}),{code:'INVALID_GRANT'});
 const tokens=await f.oidc.exchangeCode({code,clientId:f.app.application.clientId,redirectUri:f.app.application.redirectUris[0],codeVerifier:f.verifier});
 assert.ok(tokens.access_token);
});

test('confidential client authentication failure does not consume an authorization code',async()=>{
 const f=await fixture();
 const confidential=await f.apps.create({ownerIdentityId:'mdi_owner',name:'Confidential OIDC app',type:'confidential',redirectUris:['https://confidential.example.test/callback'],scopes:['openid']});
 const verifier=randomBytes(32).toString('base64url'),challenge=createHash('sha256').update(verifier).digest('base64url');
 const request=await f.oidc.beginAuthorization({identityId:f.identity.id,authTime:new Date().toISOString(),clientId:confidential.application.clientId,redirectUri:confidential.application.redirectUris[0],scope:'openid',state:randomBytes(16).toString('base64url'),nonce:randomBytes(16).toString('base64url'),codeChallenge:challenge,codeChallengeMethod:'S256'});
 const approved=await f.oidc.completeConsent({identityId:f.identity.id,consentRequestId:request.consent_request_id,decision:'approve'});
 const code=new URL(approved.redirect_url).searchParams.get('code');
 await assert.rejects(f.oidc.exchangeCode({code,clientId:confidential.application.clientId,clientSecret:'incorrect-secret',redirectUri:confidential.application.redirectUris[0],codeVerifier:verifier}),{code:'INVALID_CLIENT'});
 const tokens=await f.oidc.exchangeCode({code,clientId:confidential.application.clientId,clientSecret:confidential.clientSecret,redirectUri:confidential.application.redirectUris[0],codeVerifier:verifier});
 assert.ok(tokens.access_token);
});


test('consent revocation invalidates outstanding authorization codes and pending consent',async()=>{
 const f=await fixture(),first=await f.start();
 const approved=await f.oidc.completeConsent({identityId:f.identity.id,consentRequestId:first.consent_request_id,decision:'approve'});
 const code=new URL(approved.redirect_url).searchParams.get('code');
 assert.equal(await f.oidc.revokeConsent(f.identity.id,f.app.application.clientId),true);
 await assert.rejects(f.oidc.exchangeCode({code,clientId:f.app.application.clientId,redirectUri:f.app.application.redirectUris[0],codeVerifier:f.verifier}),{code:'INVALID_GRANT'});
 const pending=await f.start();
 assert.equal(pending.consent_required,true);
 await f.oidc.revokeConsent(f.identity.id,f.app.application.clientId);
 await assert.rejects(f.oidc.completeConsent({identityId:f.identity.id,consentRequestId:pending.consent_request_id,decision:'approve'}),{code:'INVALID_CONSENT'});
});

test('identity suspension revokes pending consent, unused codes and issued OIDC access tokens',async()=>{
 const f=await fixture(),pending=await f.start();
 const approved=await f.oidc.completeConsent({identityId:f.identity.id,consentRequestId:pending.consent_request_id,decision:'approve'});
 const unusedCode=new URL(approved.redirect_url).searchParams.get('code');
 const next=await f.start(),code=new URL(next.redirect_url).searchParams.get('code');
 const token=await f.oidc.exchangeCode({code,clientId:f.app.application.clientId,redirectUri:f.app.application.redirectUris[0],codeVerifier:f.verifier});
 await f.oidc.revokeIdentity(f.identity.id);
 await assert.rejects(f.oidc.exchangeCode({code:unusedCode,clientId:f.app.application.clientId,redirectUri:f.app.application.redirectUris[0],codeVerifier:f.verifier}),{code:'INVALID_GRANT'});
 await assert.rejects(f.oidc.userInfo(token.access_token),{code:'INVALID_TOKEN'});
 await assert.equal((await f.start()).consent_required,true);
});

test('authorization requires a valid original authentication time',async()=>{
 const f=await fixture();
 const request={identityId:f.identity.id,clientId:f.app.application.clientId,redirectUri:f.app.application.redirectUris[0],scope:'openid',state:randomBytes(16).toString('base64url'),nonce:randomBytes(16).toString('base64url'),codeChallenge:f.challenge,codeChallengeMethod:'S256'};
 await assert.rejects(f.oidc.beginAuthorization({...request}),{code:'INVALID_AUTH_TIME'});
 await assert.rejects(f.oidc.beginAuthorization({...request,authTime:new Date(Date.now()+60_000).toISOString()}),{code:'INVALID_AUTH_TIME'});
 await assert.rejects(f.oidc.beginAuthorization({...request,authTime:'2026-12-01'}),{code:'INVALID_AUTH_TIME'});
 await assert.doesNotReject(f.oidc.beginAuthorization({...request,authTime:new Date().toISOString()}));
});

test('S256 PKCE challenge must have the exact SHA-256 base64url length', async () => {
  const f = await fixture();
  await assert.rejects(f.oidc.beginAuthorization({
    identityId: f.identity.id,
    authTime: new Date().toISOString(),
    clientId: f.app.application.clientId,
    redirectUri: f.app.application.redirectUris[0],
    scope: 'openid',
    state: randomBytes(16).toString('base64url'),
    nonce: randomBytes(16).toString('base64url'),
    codeChallenge: 'A'.repeat(44),
    codeChallengeMethod: 'S256',
  }), { code: 'INVALID_PKCE' });
});

test('authorization evaluates auth_time using the configured server clock', async () => {
 const f = await fixture();
 const fixedNow = Math.floor(Date.parse('2026-12-03T00:00:00.000Z') / 1000);
 const clocked = new OpenIdConnectServer({
  applicationRegistry: f.apps,
  identityService: f.identityService,
  signingKeys: f.keys,
  issuer: 'https://identity.example.test',
  now: () => fixedNow,
 });
 const request = {
  identityId: f.identity.id,
  clientId: f.app.application.clientId,
  redirectUri: f.app.application.redirectUris[0],
  scope: 'openid',
  state: randomBytes(16).toString('base64url'),
  nonce: randomBytes(16).toString('base64url'),
  codeChallenge: f.challenge,
  codeChallengeMethod: 'S256',
 };
 await assert.rejects(
  clocked.beginAuthorization({ ...request, authTime: '2026-12-03T00:00:01.000Z' }),
  { code: 'INVALID_AUTH_TIME' },
 );
 await assert.doesNotReject(
  clocked.beginAuthorization({ ...request, authTime: '2026-12-02T23:59:59.000Z' }),
 );
});


test('offline_access issues a rotating refresh token and reuse revokes its entire token family',async()=>{
 const f=await fixture();
 const request=await f.oidc.beginAuthorization({identityId:f.identity.id,authTime:new Date().toISOString(),clientId:f.app.application.clientId,redirectUri:f.app.application.redirectUris[0],scope:'openid offline_access',state:randomBytes(16).toString('base64url'),nonce:randomBytes(16).toString('base64url'),codeChallenge:f.challenge,codeChallengeMethod:'S256'});
 const approved=await f.oidc.completeConsent({identityId:f.identity.id,consentRequestId:request.consent_request_id,decision:'approve'});
 const code=new URL(approved.redirect_url).searchParams.get('code');
 const first=await f.oidc.exchangeCode({code,clientId:f.app.application.clientId,redirectUri:f.app.application.redirectUris[0],codeVerifier:f.verifier});
 assert.equal(typeof first.refresh_token,'string');
 const rotated=await f.oidc.exchangeRefreshToken({refreshToken:first.refresh_token,clientId:f.app.application.clientId});
 assert.notEqual(rotated.refresh_token,first.refresh_token);
 assert.ok(await f.oidc.validateAccessToken(rotated.access_token));
 await assert.rejects(f.oidc.exchangeRefreshToken({refreshToken:first.refresh_token,clientId:f.app.application.clientId}),{code:'INVALID_GRANT'});
 assert.equal(await f.oidc.validateAccessToken(rotated.access_token),null);
});

test('refresh-token client mismatch and scope expansion do not consume a valid token',async()=>{
 const f=await fixture();
 const request=await f.oidc.beginAuthorization({identityId:f.identity.id,authTime:new Date().toISOString(),clientId:f.app.application.clientId,redirectUri:f.app.application.redirectUris[0],scope:'openid offline_access',state:randomBytes(16).toString('base64url'),nonce:randomBytes(16).toString('base64url'),codeChallenge:f.challenge,codeChallengeMethod:'S256'});
 const approved=await f.oidc.completeConsent({identityId:f.identity.id,consentRequestId:request.consent_request_id,decision:'approve'});
 const code=new URL(approved.redirect_url).searchParams.get('code');
 const first=await f.oidc.exchangeCode({code,clientId:f.app.application.clientId,redirectUri:f.app.application.redirectUris[0],codeVerifier:f.verifier});
 const other=await f.apps.create({ownerIdentityId:'mdi_owner',name:'Other refresh client',type:'public',redirectUris:['https://other-refresh.example.test/callback'],scopes:['openid']});
 await assert.rejects(f.oidc.exchangeRefreshToken({refreshToken:first.refresh_token,clientId:other.application.clientId}),{code:'INVALID_GRANT'});
 await assert.rejects(f.oidc.exchangeRefreshToken({refreshToken:first.refresh_token,clientId:f.app.application.clientId,scope:'openid profile'}),{code:'INVALID_SCOPE'});
 const rotated=await f.oidc.exchangeRefreshToken({refreshToken:first.refresh_token,clientId:f.app.application.clientId,scope:'openid'});
 assert.ok(rotated.refresh_token);
 assert.equal(rotated.scope,'openid');
});

test('OIDC discovery advertises refresh_token only alongside the implemented authorization-code grant',async()=>{
 const f=await fixture(),metadata=f.oidc.metadata();
 assert.deepEqual(metadata.grant_types_supported,['authorization_code','refresh_token']);
 assert.ok(metadata.scopes_supported.includes('offline_access'));
});


test('revoking a refresh token revokes its whole family and associated access tokens',async()=>{
 const f=await fixture();
 const request=await f.oidc.beginAuthorization({identityId:f.identity.id,authTime:new Date().toISOString(),clientId:f.app.application.clientId,redirectUri:f.app.application.redirectUris[0],scope:'openid offline_access',state:randomBytes(16).toString('base64url'),nonce:randomBytes(16).toString('base64url'),codeChallenge:f.challenge,codeChallengeMethod:'S256'});
 const approved=await f.oidc.completeConsent({identityId:f.identity.id,consentRequestId:request.consent_request_id,decision:'approve'});
 const code=new URL(approved.redirect_url).searchParams.get('code');
 const issued=await f.oidc.exchangeCode({code,clientId:f.app.application.clientId,redirectUri:f.app.application.redirectUris[0],codeVerifier:f.verifier});
 const rotated=await f.oidc.exchangeRefreshToken({refreshToken:issued.refresh_token,clientId:f.app.application.clientId});
 assert.equal(await f.oidc.revoke(rotated.refresh_token,f.app.application.clientId),true);
 assert.equal(await f.oidc.validateAccessToken(rotated.access_token),null);
 await assert.rejects(f.oidc.exchangeRefreshToken({refreshToken:rotated.refresh_token,clientId:f.app.application.clientId}),{code:'INVALID_GRANT'});
});


test('concurrent refresh-token reuse fails closed and revokes the family',async()=>{
 const f=await fixture();
 const request=await f.oidc.beginAuthorization({identityId:f.identity.id,authTime:new Date().toISOString(),clientId:f.app.application.clientId,redirectUri:f.app.application.redirectUris[0],scope:'openid offline_access',state:randomBytes(16).toString('base64url'),nonce:randomBytes(16).toString('base64url'),codeChallenge:f.challenge,codeChallengeMethod:'S256'});
 const approved=await f.oidc.completeConsent({identityId:f.identity.id,consentRequestId:request.consent_request_id,decision:'approve'});
 const code=new URL(approved.redirect_url).searchParams.get('code');
 const issued=await f.oidc.exchangeCode({code,clientId:f.app.application.clientId,redirectUri:f.app.application.redirectUris[0],codeVerifier:f.verifier});
 const outcomes=await Promise.allSettled([1,2].map(()=>f.oidc.exchangeRefreshToken({refreshToken:issued.refresh_token,clientId:f.app.application.clientId})));
 assert.equal(outcomes.filter(value=>value.status==='fulfilled').length,0);
 assert.equal(outcomes.filter(value=>value.status==='rejected'&&value.reason.code==='INVALID_GRANT').length,2);
 assert.equal(await f.oidc.validateAccessToken(issued.access_token),null);
});


test('refresh-token families are revoked when a client loses a previously granted permission',async()=>{
 const f=await fixture();
 await f.apps.updateScopes(f.app.application.clientId,'mdi_owner',['openid','profile','email','organisation:read']);
 const verifier=randomBytes(32).toString('base64url'),challenge=createHash('sha256').update(verifier).digest('base64url');
 const authorization=await f.oidc.beginAuthorization({identityId:f.identity.id,authTime:new Date().toISOString(),clientId:f.app.application.clientId,redirectUri:f.app.application.redirectUris[0],scope:'openid offline_access organisation:read',state:randomBytes(16).toString('base64url'),nonce:randomBytes(16).toString('base64url'),codeChallenge:challenge,codeChallengeMethod:'S256'});
 assert.equal(authorization.consent_required,true);
 const approved=await f.oidc.completeConsent({identityId:f.identity.id,consentRequestId:authorization.consent_request_id,decision:'approve'});
 const code=new URL(approved.redirect_url).searchParams.get('code');
 const tokens=await f.oidc.exchangeCode({code,clientId:f.app.application.clientId,redirectUri:f.app.application.redirectUris[0],codeVerifier:verifier});
 assert.ok(tokens.refresh_token);
 await f.apps.updateScopes(f.app.application.clientId,'mdi_owner',['openid','profile','email']);
 await assert.rejects(f.oidc.exchangeRefreshToken({refreshToken:tokens.refresh_token,clientId:f.app.application.clientId}),{code:'INVALID_GRANT'});
 await assert.rejects(f.oidc.exchangeRefreshToken({refreshToken:tokens.refresh_token,clientId:f.app.application.clientId}),{code:'INVALID_GRANT'});
});


test('authorization codes are invalidated when the client permission version changes',async()=>{
 const f=await fixture(),request=await f.oidc.beginAuthorization({identityId:f.identity.id,authTime:new Date().toISOString(),clientId:f.app.application.clientId,redirectUri:f.app.application.redirectUris[0],scope:'openid profile',state:randomBytes(16).toString('base64url'),nonce:randomBytes(16).toString('base64url'),codeChallenge:f.challenge});
 const approved=await f.oidc.completeConsent({identityId:f.identity.id,consentRequestId:request.consent_request_id,decision:'approve'}),code=new URL(approved.redirect_url).searchParams.get('code');
 await f.apps.updateScopes(f.app.application.clientId,'mdi_owner',['openid','email']);
 await assert.rejects(f.oidc.exchangeCode({code,clientId:f.app.application.clientId,redirectUri:f.app.application.redirectUris[0],codeVerifier:f.verifier}),{code:'INVALID_GRANT'});
});


test('OIDC email_verified reflects the identity authority verification state',async()=>{
 const f=await fixture();
 f.oidc.identities={getById:async id=>({...f.identity,id,emailVerified:true})};
 const request=await f.start(),approved=await f.oidc.completeConsent({identityId:f.identity.id,consentRequestId:request.consent_request_id,decision:'approve'}),code=new URL(approved.redirect_url).searchParams.get('code');
 const tokens=await f.oidc.exchangeCode({code,clientId:f.app.application.clientId,redirectUri:f.app.application.redirectUris[0],codeVerifier:f.verifier});
 assert.equal((await f.oidc.userInfo(tokens.access_token)).email_verified,true);
 assert.ok(f.oidc.metadata().claims_supported.includes('email_verified'));
});


test('signed-in identities can list only their current OAuth consent grants',async()=>{
 const f=await fixture(),request=await f.start(),approved=await f.oidc.completeConsent({identityId:f.identity.id,consentRequestId:request.consent_request_id,decision:'approve'});
 assert.equal(approved.approved,true);
 const grants=await f.oidc.listConsents(f.identity.id);
 assert.equal(grants.length,1);
 assert.equal(grants[0].clientId,f.app.application.clientId);
 assert.equal(grants[0].clientName,'OIDC app');
 assert.deepEqual(new Set(grants[0].scopes),new Set(['openid','profile','email']));
 assert.equal(typeof grants[0].grantedAt,'string');
 await f.oidc.revokeConsent(f.identity.id,f.app.application.clientId);
 assert.deepEqual(await f.oidc.listConsents(f.identity.id),[]);
});

test('durable refresh-token rotation rejects and revokes a family after the client token version changes',async()=>{
 const f=await fixture();
 const stored={tokenHash:null,familyId:'synthetic-refresh-family',identityId:f.identity.id,clientId:f.app.application.clientId,scopes:['openid','offline_access'],authTime:Math.floor(Date.now()/1000),expiresAt:Math.floor(Date.now()/1000)+3600,clientVersion:1};
 let revoked=false,expectedVersion=null,authorizationCode=null;
 const stateStore={
  async getConsent(){return ['openid','offline_access']},
  async saveConsent(){},
  async createAuthorizationCode(hash,record){authorizationCode=record},
  async getAuthorizationCodeChallenge(){return authorizationCode?.codeChallenge??null},
  async redeemAuthorizationCode(){const value=authorizationCode;authorizationCode=null;return value},
  async createRefreshToken(record){stored.tokenHash=record.tokenHash},
  async rotateRefreshToken(args){expectedVersion=args.expectedClientVersion;return{status:'rotated',familyId:stored.familyId,identityId:stored.identityId,clientId:stored.clientId,scopes:stored.scopes,authTime:stored.authTime,clientVersion:stored.clientVersion}},
  async revokeRefreshToken(){revoked=true;return true},
  async recordIssuedToken(){},
  async isTokenRevoked(){return false},
  async revokeToken(){},
 };
 const oidc=new OpenIdConnectServer({applicationRegistry:f.apps,identityService:f.identityService,signingKeys:f.keys,issuer:'https://identity.example.test',stateStore});
 const request=await oidc.beginAuthorization({identityId:f.identity.id,authTime:new Date().toISOString(),clientId:f.app.application.clientId,redirectUri:f.app.application.redirectUris[0],scope:'openid offline_access',state:randomBytes(16).toString('base64url'),nonce:randomBytes(16).toString('base64url'),codeChallenge:f.challenge,codeChallengeMethod:'S256'});
 const code=new URL(request.redirect_url).searchParams.get('code');
 const issued=await oidc.exchangeCode({code,clientId:f.app.application.clientId,redirectUri:f.app.application.redirectUris[0],codeVerifier:f.verifier});
 assert.ok(issued.refresh_token);
 await f.apps.updateScopes(f.app.application.clientId,'mdi_owner',['openid']);
 await assert.rejects(oidc.exchangeRefreshToken({refreshToken:issued.refresh_token,clientId:f.app.application.clientId}),{code:'INVALID_GRANT'});
 assert.equal(expectedVersion,2);
 assert.equal(revoked,true);
});

test('durable authorization-code redemption rejects a code from an older client token version',async()=>{
 const f=await fixture();
 let authorizationCode=null;
 const stateStore={
  async getConsent(){return ['openid']},
  async saveConsent(){},
  async createAuthorizationCode(hash,record){authorizationCode=record},
  async getAuthorizationCodeChallenge(){return authorizationCode?.codeChallenge??null},
  async redeemAuthorizationCode(){const value=authorizationCode;authorizationCode=null;return value},
  async createRefreshToken(){throw new Error('refresh token creation is not expected')},
  async rotateRefreshToken(){throw new Error('refresh token rotation is not expected')},
  async revokeRefreshToken(){return true},
  async recordIssuedToken(){},
  async isTokenRevoked(){return false},
  async revokeToken(){},
 };
 const oidc=new OpenIdConnectServer({applicationRegistry:f.apps,identityService:f.identityService,signingKeys:f.keys,issuer:'https://identity.example.test',stateStore});
 const request=await oidc.beginAuthorization({identityId:f.identity.id,authTime:new Date().toISOString(),clientId:f.app.application.clientId,redirectUri:f.app.application.redirectUris[0],scope:'openid',state:randomBytes(16).toString('base64url'),nonce:randomBytes(16).toString('base64url'),codeChallenge:f.challenge,codeChallengeMethod:'S256'});
 const code=new URL(request.redirect_url).searchParams.get('code');
 await f.apps.updateScopes(f.app.application.clientId,'mdi_owner',['openid','profile']);
 await assert.rejects(oidc.exchangeCode({code,clientId:f.app.application.clientId,redirectUri:f.app.application.redirectUris[0],codeVerifier:f.verifier}),{code:'INVALID_GRANT'});
});
