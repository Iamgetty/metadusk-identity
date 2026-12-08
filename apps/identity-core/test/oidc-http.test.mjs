import test from'node:test';import assert from'node:assert/strict';
import{InMemoryIdentityRepository}from'../src/identity-repository.mjs';import{IdentityService}from'../src/identity-service.mjs';import{InMemorySessionService}from'../src/session-service.mjs';import{AuthenticationService}from'../src/authentication-service.mjs';import{InMemoryApplicationRegistry}from'../src/application-registry.mjs';import{InMemoryOrganisationRegistry}from'../src/organisation-registry.mjs';import{OrganisationService}from'../src/organisation-service.mjs';import{InMemoryServiceIdentityRegistry}from'../src/service-identity-registry.mjs';import{AuthorizationService}from'../src/authorization-service.mjs';import{Ed25519SigningKeyStore}from'../src/oauth-signing-keys.mjs';import{OAuthAuthorizationServer}from'../src/oauth-server.mjs';import{OpenIdConnectServer}from'../src/oidc-server.mjs';import{createIdentityHttpServer}from'../src/http-server.mjs';

test('OIDC endpoints fail closed with a stable not-found response when OIDC is not configured',async t=>{
 const server=createIdentityHttpServer({identityService:{},authenticationService:{},logger:()=>{}});
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));t.after(()=>new Promise(resolve=>server.close(resolve)));
 const base='http://127.0.0.1:'+server.address().port;
 for(const route of ['/ .well-known/openid-configuration','/oauth2/userinfo','/oauth2/authorize','/oauth2/consents']){
  const path=route.replace('/ ','/');
  const response=await fetch(base+path);
  assert.equal(response.status,404,path);
  assert.equal((await response.json()).error.code,'not_found',path);
 }
 for(const [path,body,contentType] of [
  ['/oauth2/authorize','{}','application/json'],
  ['/oauth2/consent','{}','application/json'],
  ['/oauth2/consent/revoke','{}','application/json'],
  ['/oauth2/token','grant_type=authorization_code&client_id=missing','application/x-www-form-urlencoded'],
 ]){
  const response=await fetch(base+path,{method:'POST',headers:{'content-type':contentType},body});
  assert.equal(response.status,path==='/oauth2/token'?400:404,path);
  const payload=await response.json();
  if(path==='/oauth2/token')assert.equal(payload.error.error,'unsupported_grant_type');
  else assert.equal(payload.error.code,'not_found');
 }
});

test('HTTP OIDC flow authenticates user, obtains consent, exchanges PKCE code and returns scoped userinfo',async t=>{
 const repo=new InMemoryIdentityRepository(),ids=new IdentityService(repo),identity=await ids.register({email:'oidc-http@example.test',displayName:'HTTP OIDC User',password:'correct horse battery'}),sessions=new InMemorySessionService(),auth=new AuthenticationService({identityRepository:repo,identityService:ids,sessions}),login=await auth.login({email:'oidc-http@example.test',password:'correct horse battery'}),apps=new InMemoryApplicationRegistry(),app=await apps.create({ownerIdentityId:identity.id,name:'OIDC Browser',type:'public',redirectUris:['https://client.example.test/callback'],scopes:['openid','profile','email']}),orgs=new InMemoryOrganisationRegistry(),orgService=new OrganisationService(orgs,ids),services=new InMemoryServiceIdentityRegistry(),authz=new AuthorizationService({organisationRegistry:orgs,serviceIdentityRegistry:services}),keys=new Ed25519SigningKeyStore(),oauth=new OAuthAuthorizationServer({applicationRegistry:apps,signingKeys:keys,issuer:'http://localhost',audiences:['metadusk-platform']}),oidc=new OpenIdConnectServer({applicationRegistry:apps,identityService:ids,signingKeys:keys,issuer:'http://localhost'}),server=createIdentityHttpServer({identityService:ids,authenticationService:auth,applicationRegistry:apps,organisationRegistry:orgs,organisationService:orgService,serviceIdentityRegistry:services,authorizationService:authz,oauthServer:oauth,oidcServer:oidc});
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));t.after(()=>new Promise(resolve=>server.close(resolve)));
 const base='http://127.0.0.1:'+server.address().port,headers={authorization:'Bearer '+login.token,'content-type':'application/json'},verifier='v'.repeat(43),{createHash,randomBytes}=await import('node:crypto'),challenge=createHash('sha256').update(verifier).digest('base64url'),state=randomBytes(16).toString('base64url'),nonce=randomBytes(16).toString('base64url');
 const denied=await fetch(base+'/oauth2/authorize',{method:'POST',headers:{'content-type':'application/json'},body:'{}'});assert.equal(denied.status,401);
 const discovery=await fetch(base+'/.well-known/openid-configuration');assert.equal((await discovery.json()).code_challenge_methods_supported[0],'S256');
 const oauthDiscovery=await fetch(base+'/.well-known/oauth-authorization-server');
 assert.deepEqual((await oauthDiscovery.json()).grant_types_supported,['authorization_code','refresh_token','client_credentials'],'token exchange must not be advertised without a federation service');
 const duplicate=await fetch(base+'/oauth2/token',{method:'POST',headers:{'content-type':'application/x-www-form-urlencoded'},body:'grant_type=client_credentials&grant_type=authorization_code'});assert.equal(duplicate.status,400);
 const start=await fetch(base+'/oauth2/authorize',{method:'POST',headers,body:JSON.stringify({clientId:app.application.clientId,redirectUri:app.application.redirectUris[0],scope:'openid profile email offline_access',state,nonce,codeChallenge:challenge,codeChallengeMethod:'S256'})});assert.equal(start.status,200);const pending=await start.json();assert.equal(pending.consent_required,true);
 const consent=await fetch(base+'/oauth2/consent',{method:'POST',headers,body:JSON.stringify({consentRequestId:pending.consent_request_id,decision:'approve'})});assert.equal(consent.status,200);const inventory=await fetch(base+'/oauth2/consents',{headers});assert.equal(inventory.status,200);const inventoryBody=await inventory.json();assert.equal(inventoryBody.consents.length,1);assert.equal(inventoryBody.consents[0].clientId,app.application.clientId);const redirect=new URL((await consent.json()).redirect_url),code=redirect.searchParams.get('code');assert.equal(redirect.searchParams.get('state'),state);
 const token=await fetch(base+'/oauth2/token',{method:'POST',headers:{'content-type':'application/x-www-form-urlencoded'},body:new URLSearchParams({grant_type:'authorization_code',client_id:app.application.clientId,redirect_uri:app.application.redirectUris[0],code,code_verifier:verifier})});assert.equal(token.status,200);const tokens=await token.json();assert.ok(tokens.id_token);assert.equal(tokens.token_type,'Bearer');
 const info=await fetch(base+'/oauth2/userinfo',{headers:{authorization:'Bearer '+tokens.access_token}});assert.deepEqual(await info.json(),{sub:identity.id,name:'HTTP OIDC User',email:'oidc-http@example.test',email_verified:false});
 const refreshed=await fetch(base+'/oauth2/token',{method:'POST',headers:{'content-type':'application/x-www-form-urlencoded'},body:new URLSearchParams({grant_type:'refresh_token',client_id:app.application.clientId,refresh_token:tokens.refresh_token})});
 assert.equal(refreshed.status,200);const rotated=await refreshed.json();assert.ok(rotated.refresh_token);assert.notEqual(rotated.refresh_token,tokens.refresh_token);
 const refreshReplay=await fetch(base+'/oauth2/token',{method:'POST',headers:{'content-type':'application/x-www-form-urlencoded'},body:new URLSearchParams({grant_type:'refresh_token',client_id:app.application.clientId,refresh_token:tokens.refresh_token})});
 assert.equal(refreshReplay.status,400);
 const familyRevoked=await fetch(base+'/oauth2/userinfo',{headers:{authorization:'Bearer '+rotated.access_token}});assert.equal(familyRevoked.status,401);
 const replay=await fetch(base+'/oauth2/token',{method:'POST',headers:{'content-type':'application/x-www-form-urlencoded'},body:new URLSearchParams({grant_type:'authorization_code',client_id:app.application.clientId,redirect_uri:app.application.redirectUris[0],code,code_verifier:verifier})});assert.equal(replay.status,400);
 const revoke=await fetch(base+'/oauth2/consent/revoke',{method:'POST',headers,body:JSON.stringify({clientId:app.application.clientId})});assert.equal((await revoke.json()).revoked,true);
 const after=await fetch(base+'/oauth2/userinfo',{headers:{authorization:'Bearer '+tokens.access_token}});assert.equal(after.status,401);
});

test('browser GET authorization endpoint uses the secure identity session cookie and redirects with code and state',async t=>{
 const repo=new InMemoryIdentityRepository(),ids=new IdentityService(repo),identity=await ids.register({email:'oidc-cookie@example.test',displayName:'Cookie User',password:'correct horse battery'}),sessions=new InMemorySessionService(),auth=new AuthenticationService({identityRepository:repo,identityService:ids,sessions}),login=await auth.login({email:'oidc-cookie@example.test',password:'correct horse battery'}),apps=new InMemoryApplicationRegistry(),app=await apps.create({ownerIdentityId:identity.id,name:'Cookie client',type:'public',redirectUris:['https://cookie.example.test/cb'],scopes:['openid']}),orgs=new InMemoryOrganisationRegistry(),orgService=new OrganisationService(orgs,ids),services=new InMemoryServiceIdentityRegistry(),authz=new AuthorizationService({organisationRegistry:orgs,serviceIdentityRegistry:services}),keys=new Ed25519SigningKeyStore(),oauth=new OAuthAuthorizationServer({applicationRegistry:apps,signingKeys:keys,issuer:'http://localhost'}),oidc=new OpenIdConnectServer({applicationRegistry:apps,identityService:ids,signingKeys:keys,issuer:'http://localhost'}),server=createIdentityHttpServer({identityService:ids,authenticationService:auth,applicationRegistry:apps,organisationRegistry:orgs,organisationService:orgService,serviceIdentityRegistry:services,authorizationService:authz,oauthServer:oauth,oidcServer:oidc});
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));t.after(()=>new Promise(resolve=>server.close(resolve)));
 const base='http://127.0.0.1:'+server.address().port,loginResponse=await fetch(base+'/v1/sessions',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({email:'oidc-cookie@example.test',password:'correct horse battery'})}),cookie=loginResponse.headers.get('set-cookie');assert.match(cookie,/__Host-mdi_session=/);assert.match(cookie,/HttpOnly/);assert.match(cookie,/Secure/);assert.match(cookie,/SameSite=Lax/);assert.match(cookie,/Path=\//);assert.doesNotMatch(cookie,/Domain=/i);
 const q=new URLSearchParams({response_type:'code',client_id:app.application.clientId,redirect_uri:app.application.redirectUris[0],scope:'openid',state:'state-value-123456789',nonce:'nonce-value-123456789',code_challenge:'A'.repeat(43),code_challenge_method:'S256'});
 const legacyCookie=await fetch(base+'/oauth2/authorize?'+q,{headers:{cookie:'mdi_session='+cookie.split(';')[0].split('=')[1]},redirect:'manual'});assert.equal(legacyCookie.status,401);
 const duplicateQuery=await fetch(base+'/oauth2/authorize?'+q+'&client_id=attacker-client',{headers:{cookie:cookie.split(';')[0]},redirect:'manual'});assert.equal(duplicateQuery.status,400);assert.equal((await duplicateQuery.json()).error.error,'invalid_request');
 const response=await fetch(base+'/oauth2/authorize?'+q,{headers:{cookie:cookie.split(';')[0]},redirect:'manual'});assert.equal(response.status,200);assert.equal((await response.json()).consent_required,true);
});


test('OIDC authorization and consent ignore caller-supplied identity IDs',async t=>{
 const repo=new InMemoryIdentityRepository(),ids=new IdentityService(repo);
 const victim=await ids.register({email:'oidc-victim@example.test',displayName:'Victim',password:'correct horse battery'});
 const attacker=await ids.register({email:'oidc-attacker@example.test',displayName:'Attacker',password:'correct horse battery'});
 const sessions=new InMemorySessionService(),auth=new AuthenticationService({identityRepository:repo,identityService:ids,sessions});
 const login=await auth.login({email:'oidc-attacker@example.test',password:'correct horse battery'});
 const apps=new InMemoryApplicationRegistry(),app=await apps.create({ownerIdentityId:victim.id,name:'Victim OIDC app',type:'public',redirectUris:['https://client.example.test/callback'],scopes:['openid']});
 const orgs=new InMemoryOrganisationRegistry(),orgService=new OrganisationService(orgs,ids),services=new InMemoryServiceIdentityRegistry(),authz=new AuthorizationService({organisationRegistry:orgs,serviceIdentityRegistry:services}),keys=new Ed25519SigningKeyStore(),oauth=new OAuthAuthorizationServer({applicationRegistry:apps,signingKeys:keys,issuer:'http://localhost',audiences:['metadusk-platform']}),oidc=new OpenIdConnectServer({applicationRegistry:apps,identityService:ids,signingKeys:keys,issuer:'http://localhost'}),server=createIdentityHttpServer({identityService:ids,authenticationService:auth,applicationRegistry:apps,organisationRegistry:orgs,organisationService:orgService,serviceIdentityRegistry:services,authorizationService:authz,oauthServer:oauth,oidcServer:oidc});
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));t.after(()=>new Promise(resolve=>server.close(resolve)));
 const base='http://127.0.0.1:'+server.address().port,headers={authorization:'Bearer '+login.token,'content-type':'application/json'};
 const {createHash,randomBytes}=await import('node:crypto'),verifier=randomBytes(32).toString('base64url'),challenge=createHash('sha256').update(verifier).digest('base64url');
 const start=await fetch(base+'/oauth2/authorize',{method:'POST',headers,body:JSON.stringify({identityId:victim.id,authTime:'2000-01-01T00:00:00.000Z',clientId:app.application.clientId,redirectUri:app.application.redirectUris[0],scope:'openid',state:randomBytes(16).toString('base64url'),nonce:randomBytes(16).toString('base64url'),codeChallenge:challenge,codeChallengeMethod:'S256'})});
 assert.equal(start.status,200);const pending=await start.json();assert.equal(pending.consent_required,true);
 const consent=await fetch(base+'/oauth2/consent',{method:'POST',headers,body:JSON.stringify({identityId:victim.id,consentRequestId:pending.consent_request_id,decision:'approve'})});
 assert.equal(consent.status,200);const redirect=new URL((await consent.json()).redirect_url),code=redirect.searchParams.get('code');
 const token=await fetch(base+'/oauth2/token',{method:'POST',headers:{'content-type':'application/x-www-form-urlencoded'},body:new URLSearchParams({grant_type:'authorization_code',client_id:app.application.clientId,redirect_uri:app.application.redirectUris[0],code,code_verifier:verifier})});
 assert.equal(token.status,200);const tokens=await token.json();
 assert.equal(keys.verifyToken(tokens.id_token).sub,attacker.id);
 assert.notEqual(keys.verifyToken(tokens.id_token).sub,victim.id);
});

test('OIDC-only deployment serves JWKS and revokes public-client tokens without an OAuth server',async t=>{
 const apps=new InMemoryApplicationRegistry();
 const app=await apps.create({ownerIdentityId:'mdi_owner',name:'OIDC-only browser',type:'public',redirectUris:['https://client.example.test/callback'],scopes:['openid']});
 const keys=new Ed25519SigningKeyStore();
 const oidc=new OpenIdConnectServer({applicationRegistry:apps,identityService:{},signingKeys:keys,issuer:'http://localhost'});
 const server=createIdentityHttpServer({identityService:{},authenticationService:{},applicationRegistry:apps,oidcServer:oidc});
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));t.after(()=>new Promise(resolve=>server.close(resolve)));
 const base='http://127.0.0.1:'+server.address().port;
 const jwks=await fetch(base+'/oauth2/jwks');assert.equal(jwks.status,200);assert.equal((await jwks.json()).keys[0].alg,'EdDSA');
 const now=Math.floor(Date.now()/1000),token=await keys.signClaims({iss:'http://localhost',sub:'mdi_identity',aud:app.application.clientId,iat:now,exp:now+300,jti:'oidc-only-revocation-test',client_id:app.application.clientId,scope:'openid',token_use:'oidc_access'});
 const revoked=await fetch(base+'/oauth2/revoke',{method:'POST',headers:{'content-type':'application/x-www-form-urlencoded'},body:new URLSearchParams({token,client_id:app.application.clientId})});
 assert.equal(revoked.status,200);
 assert.equal(await oidc.validateAccessToken(token),null);
});

test('combined OAuth and OIDC JWKS publishes keys from distinct configured signing stores',async t=>{
 const apps=new InMemoryApplicationRegistry(),oauthKeys=new Ed25519SigningKeyStore(),oidcKeys=new Ed25519SigningKeyStore();
 const oauth=new OAuthAuthorizationServer({applicationRegistry:apps,signingKeys:oauthKeys,issuer:'http://localhost'});
 const oidc=new OpenIdConnectServer({applicationRegistry:apps,identityService:{},signingKeys:oidcKeys,issuer:'http://localhost'});
 const server=createIdentityHttpServer({identityService:{},authenticationService:{},applicationRegistry:apps,oauthServer:oauth,oidcServer:oidc});
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));t.after(()=>new Promise(resolve=>server.close(resolve)));
 const response=await fetch('http://127.0.0.1:'+server.address().port+'/oauth2/jwks');
 assert.equal(response.status,200);
 const {keys}=await response.json();
 assert.equal(keys.length,2);
 assert.deepEqual(new Set(keys.map(key=>key.kid)),new Set([oauthKeys.jwks().keys[0].kid,oidcKeys.jwks().keys[0].kid]));
});
