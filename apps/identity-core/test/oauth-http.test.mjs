import test from'node:test';import assert from'node:assert/strict';
import{InMemoryIdentityRepository}from'../src/identity-repository.mjs';import{IdentityService}from'../src/identity-service.mjs';import{InMemorySessionService}from'../src/session-service.mjs';import{AuthenticationService}from'../src/authentication-service.mjs';import{InMemoryApplicationRegistry}from'../src/application-registry.mjs';import{InMemoryOrganisationRegistry}from'../src/organisation-registry.mjs';import{OrganisationService}from'../src/organisation-service.mjs';import{InMemoryServiceIdentityRegistry}from'../src/service-identity-registry.mjs';import{AuthorizationService}from'../src/authorization-service.mjs';import{createIdentityHttpServer}from'../src/http-server.mjs';import{Ed25519SigningKeyStore}from'../src/oauth-signing-keys.mjs';import{OAuthAuthorizationServer}from'../src/oauth-server.mjs';
test('OAuth HTTP endpoints expose metadata and JWKS and issue, introspect and revoke tokens',async t=>{
 const apps=new InMemoryApplicationRegistry(),app=await apps.create({ownerIdentityId:'mdi_owner',name:'OAuth backend',type:'confidential',redirectUris:['https://backend.example.test/cb'],scopes:['organisation:read']});
 const keys=new Ed25519SigningKeyStore(),oauth=new OAuthAuthorizationServer({applicationRegistry:apps,signingKeys:keys,issuer:'http://localhost',audiences:['metadusk-platform']});
 const ids=new IdentityService(new InMemoryIdentityRepository()),sessions=new InMemorySessionService(),authentication=new AuthenticationService({identityRepository:ids.repository,identityService:ids,sessions}),orgs=new InMemoryOrganisationRegistry(),orgService=new OrganisationService(orgs,ids),services=new InMemoryServiceIdentityRegistry(),authz=new AuthorizationService({organisationRegistry:orgs,serviceIdentityRegistry:services});
 const server=createIdentityHttpServer({identityService:ids,authenticationService:authentication,applicationRegistry:apps,organisationRegistry:orgs,organisationService:orgService,serviceIdentityRegistry:services,authorizationService:authz,oauthServer:oauth});
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));t.after(()=>new Promise(resolve=>server.close(resolve)));
 const base='http://127.0.0.1:'+server.address().port,auth='Basic '+Buffer.from(app.application.clientId+':'+app.clientSecret).toString('base64');
 const malformedCredentials=[
  auth+'!',
  'Basic '+Buffer.from([0xff,0x3a,0x61]).toString('base64'),
  'Basic '+Buffer.from(app.application.clientId+':%ZZ').toString('base64'),
 ];
 for(const authorization of malformedCredentials){
  const rejected=await fetch(base+'/oauth2/token',{method:'POST',headers:{authorization,'content-type':'application/x-www-form-urlencoded'},body:new URLSearchParams({grant_type:'client_credentials'})});
  assert.equal(rejected.status,401,'malformed Basic credentials must not be accepted');
 }
 const duplicateGrant=await fetch(base+'/oauth2/token',{method:'POST',headers:{authorization:auth,'content-type':'application/x-www-form-urlencoded'},body:'grant_type=client_credentials&grant_type=authorization_code'});
 assert.equal(duplicateGrant.status,400,'duplicate OAuth form parameters must be rejected before grant processing');
 const wrongContentType=await fetch(base+'/oauth2/token',{method:'POST',headers:{authorization:auth,'content-type':'application/json'},body:JSON.stringify({grant_type:'client_credentials'})});
 assert.equal(wrongContentType.status,415,'OAuth token endpoints must reject non-form request bodies');
 const meta=await fetch(base+'/.well-known/oauth-authorization-server');assert.deepEqual((await meta.json()).grant_types_supported,['client_credentials'],'discovery must not advertise OIDC or token-exchange grants when those services are absent');
 const jwks=await fetch(base+'/oauth2/jwks');assert.equal((await jwks.json()).keys[0].alg,'EdDSA');
 const tokenResponse=await fetch(base+'/oauth2/token',{method:'POST',headers:{authorization:auth,'content-type':'application/x-www-form-urlencoded'},body:new URLSearchParams({grant_type:'client_credentials',scope:'organisation:read'})});assert.equal(tokenResponse.status,200);const token=(await tokenResponse.json()).access_token;
 const introspect=async()=>fetch(base+'/oauth2/introspect',{method:'POST',headers:{authorization:auth,'content-type':'application/x-www-form-urlencoded'},body:new URLSearchParams({token})});
 assert.equal((await(await introspect()).json()).active,true);
 const revoke=await fetch(base+'/oauth2/revoke',{method:'POST',headers:{authorization:auth,'content-type':'application/x-www-form-urlencoded'},body:new URLSearchParams({token})});assert.equal(revoke.status,200);
 assert.equal((await(await introspect()).json()).active,false);
 const wrongGrant=await fetch(base+'/oauth2/token',{method:'POST',headers:{authorization:auth,'content-type':'application/x-www-form-urlencoded'},body:new URLSearchParams({grant_type:'password'})});assert.equal(wrongGrant.status,400);
});


test('OAuth federation endpoint maps unsupported token type and untrusted target to client errors',async t=>{
 const federationService={async exchange({subjectTokenType}){const code=subjectTokenType==='unsupported'?'INVALID_TOKEN_TYPE':'INVALID_TARGET';throw Object.assign(new Error('Rejected federation request.'),{code});}};
 const server=createIdentityHttpServer({identityService:{},authenticationService:{},federationService});
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));t.after(()=>new Promise(resolve=>server.close(resolve)));
 const base='http://127.0.0.1:'+server.address().port,authorization='Basic '+Buffer.from('mdi_client:client-secret').toString('base64');
 for(const [subjectTokenType,expected] of [['unsupported',400],['urn:ietf:params:oauth:token-type:access_token',400]]){
  const response=await fetch(base+'/oauth2/token',{method:'POST',headers:{authorization,'content-type':'application/x-www-form-urlencoded'},body:new URLSearchParams({grant_type:'urn:ietf:params:oauth:grant-type:token-exchange',subject_token_type:subjectTokenType})});
  assert.equal(response.status,expected);
 }
});


test('service identities obtain scoped OAuth tokens and authorize organisation-bound API decisions',async t=>{
 const ids=new IdentityService(new InMemoryIdentityRepository()),owner=await ids.register({email:'service-owner@example.test',displayName:'Service Owner',password:'correct horse battery'});
 const orgs=new InMemoryOrganisationRegistry(),orgService=new OrganisationService(orgs,ids),organisation=await orgService.create({name:'Service Token Org',ownerIdentityId:owner.id});
 const services=new InMemoryServiceIdentityRegistry(),service=await services.create({organisationId:organisation.id,name:'Contract worker',scopes:['applications:manage']});
 const apps=new InMemoryApplicationRegistry(),keys=new Ed25519SigningKeyStore();
 const oauth=new OAuthAuthorizationServer({applicationRegistry:apps,serviceIdentityRegistry:services,signingKeys:keys,issuer:'http://localhost',audiences:['metadusk-platform']});
 const authentication=new AuthenticationService({identityRepository:ids.repository,identityService:ids,sessions:new InMemorySessionService()});
 const authz=new AuthorizationService({organisationRegistry:orgs,serviceIdentityRegistry:services});
 const server=createIdentityHttpServer({identityService:ids,authenticationService:authentication,applicationRegistry:apps,organisationRegistry:orgs,organisationService:orgService,serviceIdentityRegistry:services,authorizationService:authz,oauthServer:oauth});
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));t.after(()=>new Promise(resolve=>server.close(resolve)));
 const base='http://127.0.0.1:'+server.address().port,authorization='Basic '+Buffer.from(service.serviceIdentity.id+':'+service.clientSecret).toString('base64');
 const tokenResponse=await fetch(base+'/oauth2/token',{method:'POST',headers:{authorization,'content-type':'application/x-www-form-urlencoded'},body:new URLSearchParams({grant_type:'client_credentials',scope:'applications:manage'})});
 assert.equal(tokenResponse.status,200);const token=(await tokenResponse.json()).access_token;
 const decision=async permission=>fetch(base+'/v1/authorization/decisions',{method:'POST',headers:{authorization:'Bearer '+token,'content-type':'application/json'},body:JSON.stringify({organisationId:organisation.id,permission})});
 assert.equal((await(await decision('applications:manage')).json()).decision.allowed,true);
 assert.equal((await(await decision('members:manage')).json()).decision.allowed,false);
 const wrongOrg=await fetch(base+'/v1/authorization/decisions',{method:'POST',headers:{authorization:'Bearer '+token,'content-type':'application/json'},body:JSON.stringify({organisationId:'mdi_org_'+'f'.repeat(32),permission:'applications:manage'})});
 assert.equal(wrongOrg.status,403);
 const introspect=async()=>fetch(base+'/oauth2/introspect',{method:'POST',headers:{authorization,'content-type':'application/x-www-form-urlencoded'},body:new URLSearchParams({token})});
 assert.equal((await(await introspect()).json()).active,true);
 const revoke=await fetch(base+'/oauth2/revoke',{method:'POST',headers:{authorization,'content-type':'application/x-www-form-urlencoded'},body:new URLSearchParams({token})});
 assert.equal(revoke.status,200);
 assert.equal((await(await introspect()).json()).active,false);
});


test('application owners can update OAuth scopes and invalidate existing client tokens over HTTP',async t=>{
 const identities=new IdentityService(new InMemoryIdentityRepository()),owner=await identities.register({email:'app-owner@example.test',displayName:'Application Owner',password:'correct horse battery'});
 const sessions=new InMemorySessionService(),session=sessions.create(owner.id),authentication=new AuthenticationService({identityRepository:identities.repository,identityService:identities,sessions});
 const apps=new InMemoryApplicationRegistry(),app=await apps.create({ownerIdentityId:owner.id,name:'Scoped application',type:'confidential',redirectUris:['https://client.example.test/callback'],scopes:['applications:manage','organisation:read']});
 const keys=new Ed25519SigningKeyStore(),oauth=new OAuthAuthorizationServer({applicationRegistry:apps,signingKeys:keys,issuer:'http://localhost',audiences:['metadusk-platform']});
 const organisations=new InMemoryOrganisationRegistry(),organisationService=new OrganisationService(organisations,identities),services=new InMemoryServiceIdentityRegistry(),authorizationService=new AuthorizationService({organisationRegistry:organisations,serviceIdentityRegistry:services});
 const server=createIdentityHttpServer({identityService:identities,authenticationService:authentication,applicationRegistry:apps,organisationRegistry:organisations,organisationService,serviceIdentityRegistry:services,authorizationService,oauthServer:oauth});
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));t.after(()=>new Promise(resolve=>server.close(resolve)));
 const base='http://127.0.0.1:'+server.address().port,headers={authorization:'Bearer '+session.token,'content-type':'application/json'};
 const token=await oauth.issueClientCredentials({clientId:app.application.clientId,clientSecret:app.clientSecret,scope:'applications:manage'});
 assert.ok(await oauth.validateAsync(token.access_token));
 const updated=await fetch(base+'/v1/applications/'+app.application.clientId+'/scopes',{method:'PATCH',headers,body:JSON.stringify({scopes:['organisation:read']})});
 assert.equal(updated.status,200);assert.deepEqual((await updated.json()).application.scopes,['organisation:read']);
 assert.equal(await oauth.validateAsync(token.access_token),null);
 const other=await identities.register({email:'other-owner@example.test',displayName:'Other Owner',password:'correct horse battery'}),otherSession=sessions.create(other.id);
 const forbidden=await fetch(base+'/v1/applications/'+app.application.clientId+'/scopes',{method:'PATCH',headers:{authorization:'Bearer '+otherSession.token,'content-type':'application/json'},body:JSON.stringify({scopes:['applications:manage']})});
 assert.equal(forbidden.status,404);
});


test('organisation owners can narrow service identity scopes and invalidate prior service tokens',async t=>{
 const identities=new IdentityService(new InMemoryIdentityRepository()),owner=await identities.register({email:'service-admin@example.test',displayName:'Service Admin',password:'correct horse battery'});
 const sessions=new InMemorySessionService(),session=sessions.create(owner.id),authentication=new AuthenticationService({identityRepository:identities.repository,identityService:identities,sessions});
 const organisations=new InMemoryOrganisationRegistry(),organisationService=new OrganisationService(organisations,identities),organisation=await organisationService.create({name:'Service Admin Org',ownerIdentityId:owner.id});
 const services=new InMemoryServiceIdentityRegistry(),service=await services.create({organisationId:organisation.id,name:'Limited worker',scopes:['applications:manage','organisation:read']});
 const apps=new InMemoryApplicationRegistry(),keys=new Ed25519SigningKeyStore(),oauth=new OAuthAuthorizationServer({applicationRegistry:apps,serviceIdentityRegistry:services,signingKeys:keys,issuer:'http://localhost',audiences:['metadusk-platform']});
 const authorizationService=new AuthorizationService({organisationRegistry:organisations,serviceIdentityRegistry:services});
 const server=createIdentityHttpServer({identityService:identities,authenticationService:authentication,applicationRegistry:apps,organisationRegistry:organisations,organisationService,serviceIdentityRegistry:services,authorizationService,oauthServer:oauth});
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));t.after(()=>new Promise(resolve=>server.close(resolve)));
 const token=await oauth.issueClientCredentials({clientId:service.serviceIdentity.id,clientSecret:service.clientSecret,scope:'applications:manage'});
 assert.ok(await oauth.validateAsync(token.access_token));
 const listed=await fetch('http://127.0.0.1:'+server.address().port+'/v1/organisations/'+organisation.id+'/service-identities',{headers:{authorization:'Bearer '+session.token}});
 assert.equal(listed.status,200);const listedBody=await listed.json();assert.equal(listedBody.serviceIdentities.length,1);assert.equal('clientSecret' in listedBody.serviceIdentities[0],false);
 const response=await fetch('http://127.0.0.1:'+server.address().port+'/v1/organisations/'+organisation.id+'/service-identities/'+service.serviceIdentity.id+'/scopes',{method:'PATCH',headers:{authorization:'Bearer '+session.token,'content-type':'application/json'},body:JSON.stringify({scopes:['organisation:read']})});
 assert.equal(response.status,200);assert.deepEqual((await response.json()).serviceIdentity.scopes,['organisation:read']);
 assert.equal(await oauth.validateAsync(token.access_token),null);
});
