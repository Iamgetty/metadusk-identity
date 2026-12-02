import test from'node:test';import assert from'node:assert/strict';
import{InMemoryIdentityRepository}from'../src/identity-repository.mjs';import{IdentityService}from'../src/identity-service.mjs';
import{InMemoryApplicationRegistry}from'../src/application-registry.mjs';import{InMemoryOrganisationRegistry}from'../src/organisation-registry.mjs';import{OrganisationService}from'../src/organisation-service.mjs';import{InMemoryServiceIdentityRegistry}from'../src/service-identity-registry.mjs';import{AuthorizationService}from'../src/authorization-service.mjs';
async function fixture(){const ids=new IdentityService(new InMemoryIdentityRepository()),owner=await ids.register({email:'owner@example.test',displayName:'Owner',password:'correct horse battery'}),member=await ids.register({email:'member@example.test',displayName:'Member',password:'correct horse battery'}),orgs=new InMemoryOrganisationRegistry(),orgService=new OrganisationService(orgs,ids),org=await orgService.create({name:'Example Org',ownerIdentityId:owner.id}),svcs=new InMemoryServiceIdentityRegistry(),authz=new AuthorizationService({organisationRegistry:orgs,serviceIdentityRegistry:svcs});return{ids,owner,member,orgs,orgService,org,svcs,authz}}
test('client registry validates redirect URIs and returns confidential secret only at creation',async()=>{const r=new InMemoryApplicationRegistry();await assert.rejects(r.create({ownerIdentityId:'x',name:'App',type:'public',redirectUris:['http://evil.test/cb']}),{code:'INVALID_REDIRECT_URIS'});const x=await r.create({ownerIdentityId:'x',name:'Backend',type:'confidential',redirectUris:['https://app.test/cb']});assert.ok(x.clientSecret);assert.equal((await r.find(x.application.clientId)).clientSecret,undefined);assert.ok(await r.authenticate(x.application.clientId,x.clientSecret));assert.equal(await r.authenticate(x.application.clientId,'bad'),null)});
test('public client does not receive a secret and duplicate callbacks are rejected',async()=>{const r=new InMemoryApplicationRegistry(),x=await r.create({ownerIdentityId:'x',name:'Browser App',type:'public',redirectUris:['https://app.test/cb']});assert.equal(x.clientSecret,null);await assert.rejects(r.create({ownerIdentityId:'x',name:'Duplicate',type:'public',redirectUris:['https://a.test/cb','https://a.test/cb']}),{code:'INVALID_REDIRECT_URIS'})});
test('organisation owner membership is established at creation',async()=>{const{orgs,owner,org}=await fixture();assert.equal((await orgs.membership(org.id,owner.id)).role,'owner')});
test('organisation membership roles are constrained and owner cannot be demoted or removed',async()=>{const{orgs,orgService,org,owner,member}=await fixture();assert.equal((await orgService.addMember(org.id,member.id,'developer')).role,'developer');await assert.rejects(orgService.addMember(org.id,owner.id,'admin'),{code:'MEMBERSHIP_EXISTS'});await assert.rejects(orgs.updateRole(org.id,owner.id,'admin'),{code:'OWNER_ROLE_PROTECTED'});await assert.rejects(orgs.removeMember(org.id,owner.id),{code:'OWNER_ROLE_PROTECTED'})});
test('RBAC policy grants only role-authorized permissions',async()=>{const{authz,orgService,org,member}=await fixture();await orgService.addMember(org.id,member.id,'member');assert.equal((await authz.decide({identityId:member.id,organisationId:org.id,permission:'organisation:read'})).allowed,true);assert.equal((await authz.decide({identityId:member.id,organisationId:org.id,permission:'members:manage'})).allowed,false);assert.equal((await authz.decide({identityId:member.id,organisationId:org.id,permission:'nope'})).reason,'unknown_permission')});
test('service identity credentials are scoped, hashed, rotated and revocable',async()=>{const{svcs,authz,org}=await fixture(),x=await svcs.create({organisationId:org.id,name:'CI Agent',scopes:['applications:manage']});assert.ok(await svcs.authenticate(x.serviceIdentity.id,x.clientSecret));assert.equal((await authz.decide({serviceIdentityId:x.serviceIdentity.id,organisationId:org.id,permission:'applications:manage'})).allowed,true);assert.equal((await authz.decide({serviceIdentityId:x.serviceIdentity.id,organisationId:org.id,permission:'members:manage'})).allowed,false);const y=await svcs.rotate(x.serviceIdentity.id,org.id);assert.notEqual(x.clientSecret,y.clientSecret);assert.equal(await svcs.authenticate(x.serviceIdentity.id,x.clientSecret),null);assert.ok(await svcs.authenticate(x.serviceIdentity.id,y.clientSecret));assert.equal(await svcs.revoke(x.serviceIdentity.id,org.id),true);assert.equal(await svcs.authenticate(x.serviceIdentity.id,y.clientSecret),null)});
test('application client secret rotation and revocation invalidate previous secret',async()=>{const r=new InMemoryApplicationRegistry(),x=await r.create({ownerIdentityId:'x',name:'App',type:'confidential',redirectUris:['https://app.test/cb']}),y=await r.rotate(x.application.clientId,'x');assert.notEqual(x.clientSecret,y.clientSecret);assert.equal(await r.authenticate(x.application.clientId,x.clientSecret),null);assert.ok(await r.authenticate(x.application.clientId,y.clientSecret));await r.revoke(x.application.clientId,'x');assert.equal(await r.authenticate(x.application.clientId,y.clientSecret),null)});
test('organisation creation requires an active existing identity',async()=>{const ids=new IdentityService(new InMemoryIdentityRepository()),s=new OrganisationService(new InMemoryOrganisationRegistry(),ids);await assert.rejects(s.create({name:'No Owner',ownerIdentityId:'mdi_missing'}),{code:'IDENTITY_NOT_FOUND'})});

import { createIdentityHttpServer } from '../src/http-server.mjs';
import { InMemorySessionService } from '../src/session-service.mjs';
import { AuthenticationService } from '../src/authentication-service.mjs';

test('HTTP API exposes application, organisation, membership and central policy operations', async (t) => {
  const identities = new IdentityService(new InMemoryIdentityRepository());
  const owner = await identities.register({ email: 'api-owner@example.test', displayName: 'API Owner', password: 'correct horse battery' });
  const member = await identities.register({ email: 'api-member@example.test', displayName: 'API Member', password: 'correct horse battery' });
  const repository = identities.repository;
  const sessions = new InMemorySessionService();
  const authentication = new AuthenticationService({ identityRepository: repository, identityService: identities, sessions });
  const apps = new InMemoryApplicationRegistry();
  const orgs = new InMemoryOrganisationRegistry();
  const orgService = new OrganisationService(orgs, identities);
  const services = new InMemoryServiceIdentityRegistry();
  const authz = new AuthorizationService({ organisationRegistry: orgs, serviceIdentityRegistry: services });
  const server = createIdentityHttpServer({ identityService: identities, authenticationService: authentication, applicationRegistry: apps, organisationRegistry: orgs, organisationService: orgService, serviceIdentityRegistry: services, authorizationService: authz });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  const base = 'http://127.0.0.1:' + server.address().port;
  const ownerSession = sessions.create(owner.id);
  const memberSession = sessions.create(member.id);
  const request = (path, token, method = 'GET', body) => fetch(base + path, { method, headers: { authorization: 'Bearer ' + token, ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const createdOrg = await request('/v1/organisations', ownerSession.token, 'POST', { name: 'API Organisation' });
  assert.equal(createdOrg.status, 201);
  const org = (await createdOrg.json()).organisation;
  const createdApp = await request('/v1/applications', ownerSession.token, 'POST', { name: 'Admin Console', type: 'confidential', redirectUris: ['https://admin.example.test/callback'] });
  assert.equal(createdApp.status, 201);
  const appPayload = await createdApp.json();
  assert.ok(appPayload.clientSecret);
  assert.equal((await request('/v1/applications', ownerSession.token)).status, 200);
  const added = await request('/v1/organisations/' + org.id + '/members', ownerSession.token, 'POST', { identityId: member.id, role: 'member' });
  assert.equal(added.status, 201);
  const decision = await request('/v1/authorization/decisions', memberSession.token, 'POST', { organisationId: org.id, permission: 'members:manage' });
  assert.equal((await decision.json()).decision.allowed, false);
  const service = await request('/v1/organisations/' + org.id + '/service-identities', ownerSession.token, 'POST', { name: 'CI Bot', scopes: ['applications:manage'] });
  assert.equal(service.status, 201);
  assert.ok((await service.json()).clientSecret);
  const denied = await request('/v1/organisations/' + org.id + '/members', memberSession.token);
  assert.equal(denied.status, 403);
});

test('confidential application secret rotation and revocation invalidate credentials', async () => {
  const apps = new InMemoryApplicationRegistry();
  const created = await apps.create({ ownerIdentityId: 'mdi_owner', name: 'Backend API', type: 'confidential', redirectUris: ['https://backend.example.test/callback'] });
  const rotated = await apps.rotate(created.application.clientId, 'mdi_owner');
  assert.notEqual(rotated.clientSecret, created.clientSecret);
  assert.equal(await apps.authenticate(created.application.clientId, created.clientSecret), null);
  assert.ok(await apps.authenticate(created.application.clientId, rotated.clientSecret));
  assert.equal(await apps.revoke(created.application.clientId, 'mdi_owner'), true);
  assert.equal(await apps.authenticate(created.application.clientId, rotated.clientSecret), null);
});


test('RBAC denies human and service permissions when the organisation is inactive',async()=>{
 const organisationId='mdi_org_0123456789abcdef0123456789abcdef';
 const organisations={
  async find(){return{id:organisationId,status:'suspended'}},
  async membership(){return{identityId:'mdi_identity',role:'owner',status:'active'}},
 };
 const services={
  async find(){return{id:'mdi_svc_0123456789abcdef0123456789abcdef',organisationId,scopes:['organisation:read'],status:'active'}},
 };
 const authz=new AuthorizationService({organisationRegistry:organisations,serviceIdentityRegistry:services});
 const human=await authz.decide({identityId:'mdi_identity',organisationId,permission:'organisation:read'});
 const service=await authz.decide({serviceIdentityId:'mdi_svc_0123456789abcdef0123456789abcdef',organisationId,permission:'organisation:read'});
 assert.equal(human.allowed,false);
 assert.equal(service.allowed,false);
 assert.equal(human.reason,'organisation_inactive');
 assert.equal(service.reason,'organisation_inactive');
});


test('DII security permissions follow least-privilege organisation roles', async () => {
  const { authz, orgService, org, owner, member } = await fixture();
  await orgService.addMember(org.id, member.id, 'member');
  const memberSecurityRead = await authz.decide({ identityId: member.id, organisationId: org.id, permission: 'security:read' });
  const memberSessionRead = await authz.decide({ identityId: member.id, organisationId: org.id, permission: 'sessions:read' });
  const memberSessionRevoke = await authz.decide({ identityId: member.id, organisationId: org.id, permission: 'sessions:revoke' });
  assert.equal(memberSecurityRead.allowed, true);
  assert.equal(memberSessionRead.allowed, true);
  assert.equal(memberSessionRevoke.allowed, false);

  const ownerCredentialManagement = await authz.decide({ identityId: owner.id, organisationId: org.id, permission: 'credentials:manage' });
  const ownerAuditRead = await authz.decide({ identityId: owner.id, organisationId: org.id, permission: 'audit:read' });
  assert.equal(ownerCredentialManagement.allowed, true);
  assert.equal(ownerAuditRead.allowed, true);
});


test('DII administrators and developers receive the intended security capabilities', async () => {
  const { authz, orgService, org, owner, member } = await fixture();
  const admin = await (async () => {
    const identities = new IdentityService(new InMemoryIdentityRepository());
    return identities.register({ email: 'admin@example.test', displayName: 'Admin', password: 'correct horse battery' });
  })();
  const developer = await (async () => {
    const identities = new IdentityService(new InMemoryIdentityRepository());
    return identities.register({ email: 'developer@example.test', displayName: 'Developer', password: 'correct horse battery' });
  })();
  await orgService.addMember(org.id, admin.id, 'admin');
  await orgService.addMember(org.id, developer.id, 'developer');

  for (const identityId of [owner.id, admin.id]) {
    assert.equal((await authz.decide({ identityId, organisationId: org.id, permission: 'sessions:revoke' })).allowed, true);
    assert.equal((await authz.decide({ identityId, organisationId: org.id, permission: 'credentials:manage' })).allowed, true);
  }
  assert.equal((await authz.decide({ identityId: developer.id, organisationId: org.id, permission: 'security:read' })).allowed, true);
  assert.equal((await authz.decide({ identityId: developer.id, organisationId: org.id, permission: 'security:manage' })).allowed, false);
  assert.equal((await authz.decide({ identityId: member.id, organisationId: org.id, permission: 'security:manage' })).allowed, false);
});
