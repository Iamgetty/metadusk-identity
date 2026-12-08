import test from'node:test';import assert from'node:assert/strict';
import{InMemoryApplicationRegistry}from'../src/application-registry.mjs';import{InMemoryServiceIdentityRegistry}from'../src/service-identity-registry.mjs';import{Ed25519SigningKeyStore}from'../src/oauth-signing-keys.mjs';import{OAuthAuthorizationServer}from'../src/oauth-server.mjs';
function setup(){let now=1800000000;const apps=new InMemoryApplicationRegistry(),keys=new Ed25519SigningKeyStore(),oauth=new OAuthAuthorizationServer({applicationRegistry:apps,signingKeys:keys,issuer:'https://identity.example.test',audiences:['metadusk-platform','trademask-api'],accessTokenTtlSeconds:300,now:()=>now});return{apps,keys,oauth,setNow:v=>now=v}}
async function client(apps,scopes=['organisation:read','applications:manage']){return apps.create({ownerIdentityId:'mdi_owner',name:'Backend integration',type:'confidential',redirectUris:['https://backend.example.test/callback'],scopes})}
test('client credentials issues signed tokens for approved audiences',async()=>{const{apps,oauth}=setup(),a=await client(apps);await assert.rejects(oauth.issueClientCredentials({clientId:a.application.clientId,clientSecret:a.clientSecret,audience:'unknown'}),{code:'INVALID_AUDIENCE'});const t=await oauth.issueClientCredentials({clientId:a.application.clientId,clientSecret:a.clientSecret,scope:'organisation:read',audience:'trademask-api'});assert.equal(t.token_type,'Bearer');assert.equal(t.expires_in,300);const c=oauth.validate(t.access_token,{audience:'trademask-api'});assert.equal(c.client_id,a.application.clientId);assert.equal(c.scope,'organisation:read')});
test('rejects invalid secrets, public clients and excessive scopes',async()=>{const{apps,oauth}=setup(),a=await client(apps),p=await apps.create({ownerIdentityId:'mdi_owner',name:'Browser',type:'public',redirectUris:['https://browser.example.test/cb'],scopes:['organisation:read']});await assert.rejects(oauth.issueClientCredentials({clientId:a.application.clientId,clientSecret:'wrong'}),{code:'INVALID_CLIENT'});await assert.rejects(oauth.issueClientCredentials({clientId:p.application.clientId,clientSecret:'none'}),{code:'INVALID_CLIENT'});await assert.rejects(oauth.issueClientCredentials({clientId:a.application.clientId,clientSecret:a.clientSecret,scope:'members:manage'}),{code:'INVALID_SCOPE'})});
test('JWT binds issuer audience subject scopes and expiry',async()=>{const{apps,oauth}=setup(),a=await client(apps),t=await oauth.issueClientCredentials({clientId:a.application.clientId,clientSecret:a.clientSecret}),c=oauth.validate(t.access_token);assert.equal(c.iss,'https://identity.example.test');assert.equal(c.sub,a.application.clientId);assert.equal(c.client_id,a.application.clientId);assert.equal(c.exp-c.iat,300);assert.equal(oauth.validate(t.access_token,{audience:'wrong'}),null)});
test('JWKS contains public Ed25519 keys only and retains previous keys during rotation',async()=>{const{keys,apps,oauth}=setup(),a=await client(apps),t=await oauth.issueClientCredentials({clientId:a.application.clientId,clientSecret:a.clientSecret}),kid=JSON.parse(Buffer.from(t.access_token.split('.')[0],'base64url')).kid;assert.equal(keys.jwks().keys.length,1);assert.equal(keys.jwks().keys[0].alg,'EdDSA');assert.equal(keys.jwks().keys[0].d,undefined);keys.rotate();assert.equal(keys.jwks().keys.length,2);assert.ok(oauth.validate(t.access_token));assert.ok(keys.jwks().keys.some(k=>k.kid===kid))});
test('revocation invalidates token and introspection is client-bound',async()=>{const{apps,oauth}=setup(),a=await client(apps),b=await client(apps),t=await oauth.issueClientCredentials({clientId:a.application.clientId,clientSecret:a.clientSecret});assert.equal(oauth.introspect(t.access_token,b.application.clientId).active,false);assert.equal(oauth.introspect(t.access_token,a.application.clientId).active,true);assert.equal(oauth.revoke(t.access_token,a.application.clientId),true);assert.equal(oauth.validate(t.access_token),null);assert.equal(oauth.introspect(t.access_token,a.application.clientId).active,false)});
test('expired and malformed tokens are rejected',async()=>{const{apps,oauth,setNow}=setup(),a=await client(apps),t=await oauth.issueClientCredentials({clientId:a.application.clientId,clientSecret:a.clientSecret});setNow(1800000301);assert.equal(oauth.validate(t.access_token),null);assert.equal(oauth.validate('bad.token.value'),null)});
test('revoked applications cannot mint new tokens',async()=>{const{apps,oauth}=setup(),a=await client(apps);await apps.revoke(a.application.clientId,'mdi_owner');await assert.rejects(oauth.issueClientCredentials({clientId:a.application.clientId,clientSecret:a.clientSecret}),{code:'INVALID_CLIENT'})});

test('synchronous OAuth revocation refuses process-local fallback when durable storage is configured',async()=>{
 const apps=new InMemoryApplicationRegistry(),keys=new Ed25519SigningKeyStore(),revocationStore={isTokenRevoked:async()=>false,revokeToken:async()=>{}};
 const oauth=new OAuthAuthorizationServer({applicationRegistry:apps,signingKeys:keys,issuer:'https://identity.example.test',revocationStore});
 const a=await client(apps),token=await oauth.issueClientCredentials({clientId:a.application.clientId,clientSecret:a.clientSecret});
 assert.throws(()=>oauth.revoke(token.access_token,a.application.clientId),/Use revokeAsync/);
 assert.equal(await oauth.revokeAsync(token.access_token,a.application.clientId),true);
});


test('synchronous OAuth validation and introspection cannot bypass durable revocation',async()=>{
 const apps=new InMemoryApplicationRegistry(),keys=new Ed25519SigningKeyStore(),revoked=new Set();
 const revocationStore={isTokenRevoked:async jti=>revoked.has(jti),revokeToken:async jti=>{revoked.add(jti)}};
 const oauth=new OAuthAuthorizationServer({applicationRegistry:apps,signingKeys:keys,issuer:'https://identity.example.test',revocationStore});
 const a=await client(apps),token=await oauth.issueClientCredentials({clientId:a.application.clientId,clientSecret:a.clientSecret});
 assert.throws(()=>oauth.validate(token.access_token),/Use validateAsync/);
 assert.throws(()=>oauth.introspect(token.access_token,a.application.clientId),/Use validateAsync/);
 assert.ok(await oauth.validateAsync(token.access_token));
 assert.equal(await oauth.revokeAsync(token.access_token,a.application.clientId),true);
 assert.equal(await oauth.validateAsync(token.access_token),null);
 assert.equal((await oauth.introspectAsync(token.access_token,a.application.clientId)).active,false);
});

test('revoked applications invalidate already-issued synchronous OAuth tokens',async()=>{const{apps,oauth}=setup(),a=await client(apps),token=await oauth.issueClientCredentials({clientId:a.application.clientId,clientSecret:a.clientSecret});assert.ok(oauth.validate(token.access_token));await apps.revoke(a.application.clientId,'mdi_owner');assert.equal(oauth.validate(token.access_token),null);assert.equal(oauth.introspect(token.access_token,a.application.clientId).active,false)});


test('service identities receive organisation-bound client-credentials tokens limited to their scopes',async()=>{
 const apps=new InMemoryApplicationRegistry(),services=new InMemoryServiceIdentityRegistry(),keys=new Ed25519SigningKeyStore();
 const organisationId='mdi_org_'+'a'.repeat(32);
 const created=await services.create({organisationId,name:'Build worker',scopes:['applications:manage','organisation:read']});
 const oauth=new OAuthAuthorizationServer({applicationRegistry:apps,serviceIdentityRegistry:services,signingKeys:keys,issuer:'https://identity.example.test',audiences:['metadusk-platform'],accessTokenTtlSeconds:300});
 await assert.rejects(oauth.issueClientCredentials({clientId:created.serviceIdentity.id,clientSecret:'wrong'}),{code:'INVALID_CLIENT'});
 await assert.rejects(oauth.issueClientCredentials({clientId:created.serviceIdentity.id,clientSecret:created.clientSecret,scope:'members:manage'}),{code:'INVALID_SCOPE'});
 const issued=await oauth.issueClientCredentials({clientId:created.serviceIdentity.id,clientSecret:created.clientSecret,scope:'applications:manage'});
 const claims=await oauth.validateAsync(issued.access_token);
 assert.equal(claims.token_use,'service_access');
 assert.equal(claims.sub,created.serviceIdentity.id);
 assert.equal(claims.organisation_id,organisationId);
 assert.equal(claims.scope,'applications:manage');
 assert.equal(oauth.validate(issued.access_token).token_use,'service_access');
 await services.revoke(created.serviceIdentity.id,organisationId);
 assert.equal(await oauth.validateAsync(issued.access_token),null);
});

test('revoked service identity tokens cannot be introspected',async()=>{
 const apps=new InMemoryApplicationRegistry(),services=new InMemoryServiceIdentityRegistry(),keys=new Ed25519SigningKeyStore();
 const organisationId='mdi_org_'+'b'.repeat(32);
 const created=await services.create({organisationId,name:'Scoped worker',scopes:['applications:manage']});
 const oauth=new OAuthAuthorizationServer({applicationRegistry:apps,serviceIdentityRegistry:services,signingKeys:keys,issuer:'https://identity.example.test'});
 const issued=await oauth.issueClientCredentials({clientId:created.serviceIdentity.id,clientSecret:created.clientSecret});
 assert.equal((await oauth.introspectAsync(issued.access_token,created.serviceIdentity.id)).active,true);
 await services.revoke(created.serviceIdentity.id,organisationId);
 assert.equal((await oauth.introspectAsync(issued.access_token,created.serviceIdentity.id)).active,false);
});


test('credential rotation invalidates previously issued application and service tokens',async()=>{
 const apps=new InMemoryApplicationRegistry(),services=new InMemoryServiceIdentityRegistry(),keys=new Ed25519SigningKeyStore();
 const oauth=new OAuthAuthorizationServer({applicationRegistry:apps,serviceIdentityRegistry:services,signingKeys:keys,issuer:'https://identity.example.test'});
 const app=await client(apps),appToken=await oauth.issueClientCredentials({clientId:app.application.clientId,clientSecret:app.clientSecret});
 assert.ok(await oauth.validateAsync(appToken.access_token));
 const rotatedApp=await apps.rotate(app.application.clientId,'mdi_owner');
 assert.equal(await oauth.validateAsync(appToken.access_token),null);
 const newAppToken=await oauth.issueClientCredentials({clientId:app.application.clientId,clientSecret:rotatedApp.clientSecret});
 assert.ok(await oauth.validateAsync(newAppToken.access_token));
 const organisationId='mdi_org_'+'c'.repeat(32);
 const service=await services.create({organisationId,name:'Rotation worker',scopes:['applications:manage']});
 const serviceToken=await oauth.issueClientCredentials({clientId:service.serviceIdentity.id,clientSecret:service.clientSecret});
 assert.ok(await oauth.validateAsync(serviceToken.access_token));
 const rotatedService=await services.rotate(service.serviceIdentity.id,organisationId);
 assert.equal(await oauth.validateAsync(serviceToken.access_token),null);
 const newServiceToken=await oauth.issueClientCredentials({clientId:service.serviceIdentity.id,clientSecret:rotatedService.clientSecret});
 assert.ok(await oauth.validateAsync(newServiceToken.access_token));
});


test('existing OAuth tokens lose permissions removed from the current client grant',async()=>{
 const keys=new Ed25519SigningKeyStore(),app={clientId:'mdi_app_test',type:'confidential',status:'active',scopes:['applications:manage'],tokenVersion:1};
 const apps={authenticate:async()=>app,find:async()=>app,findSync:()=>app};
 const oauth=new OAuthAuthorizationServer({applicationRegistry:apps,signingKeys:keys,issuer:'https://identity.example.test'});
 const issued=await oauth.issueClientCredentials({clientId:app.clientId,clientSecret:'synthetic-secret'});
 assert.ok(await oauth.validateAsync(issued.access_token));
 app.scopes=['organisation:read'];
 assert.equal(await oauth.validateAsync(issued.access_token),null);
 assert.equal(oauth.validate(issued.access_token),null);
});


test('application scope updates invalidate prior tokens and prevent refresh of removed permissions',async()=>{
 const {apps,oauth}=setup(),created=await client(apps,['applications:manage','organisation:read']);
 const issued=await oauth.issueClientCredentials({clientId:created.application.clientId,clientSecret:created.clientSecret,scope:'applications:manage'});
 assert.ok(await oauth.validateAsync(issued.access_token));
 const updated=await apps.updateScopes(created.application.clientId,'mdi_owner',['organisation:read']);
 assert.deepEqual(updated.scopes,['organisation:read']);
 assert.equal(await oauth.validateAsync(issued.access_token),null);
 await assert.rejects(oauth.issueClientCredentials({clientId:created.application.clientId,clientSecret:created.clientSecret,scope:'applications:manage'}),{code:'INVALID_SCOPE'});
});


test('service identity permission updates invalidate previously issued service tokens',async()=>{
 const apps=new InMemoryApplicationRegistry(),services=new InMemoryServiceIdentityRegistry(),keys=new Ed25519SigningKeyStore(),organisationId='mdi_org_'+'d'.repeat(32);
 const created=await services.create({organisationId,name:'Permission worker',scopes:['applications:manage','organisation:read']});
 const oauth=new OAuthAuthorizationServer({applicationRegistry:apps,serviceIdentityRegistry:services,signingKeys:keys,issuer:'https://identity.example.test'});
 const issued=await oauth.issueClientCredentials({clientId:created.serviceIdentity.id,clientSecret:created.clientSecret,scope:'applications:manage'});
 assert.ok(await oauth.validateAsync(issued.access_token));
 await services.updateScopes(created.serviceIdentity.id,organisationId,['organisation:read']);
 assert.equal(await oauth.validateAsync(issued.access_token),null);
});
