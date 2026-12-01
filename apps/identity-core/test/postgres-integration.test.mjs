import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createPostgresPool, PostgresIdentityRepository, PostgresSessionService,
  PostgresApplicationRegistry, PostgresOrganisationRegistry,
  PostgresServiceIdentityRegistry, PostgresFederationRegistry, PostgresOAuthStateStore,
} from '../src/postgres-persistence.mjs';
import { migrate } from '../src/migrations.mjs';
import { OpenIdConnectServer } from '../src/oidc-server.mjs';
import { Ed25519SigningKeyStore } from '../src/oauth-signing-keys.mjs';
import { IdentityService } from '../src/identity-service.mjs';

const connectionString=process.env.IDENTITY_TEST_DATABASE_URL;

test('PostgreSQL migration is repeatable and durable adapters preserve identity authority invariants', {skip:!connectionString}, async () => {
  const pool=await createPostgresPool({connectionString});
  try {
    assert.deepEqual(await migrate(pool),{applied:true,version:'0001_identity_authority'});
    assert.deepEqual(await migrate(pool),{applied:false,version:'0001_identity_authority'});
    await pool.query(`TRUNCATE federation_token_revocations,federation_resources,oauth_token_revocations,
      oauth_signing_keys,oauth_consents,oauth_authorization_codes,service_identities,
      organisation_memberships,organisations,applications,identity_sessions,identity_audit_events,
      identities CASCADE`);

    const identities=new PostgresIdentityRepository(pool);
    const owner=await identities.create({email:'owner@example.test',displayName:'Owner',passwordHash:'scrypt$test'});
    const member=await identities.create({email:'member@example.test',displayName:'Member',passwordHash:'scrypt$test'});
    assert.equal((await identities.findByEmail('owner@example.test')).id,owner.id);
    await assert.rejects(identities.create({email:'owner@example.test',displayName:'Duplicate',passwordHash:'scrypt$test'}),{code:'IDENTITY_EXISTS'});
    assert.equal((await identities.updateProfile(owner.id,{displayName:'Owner Updated'})).displayName,'Owner Updated');

    const sessions=new PostgresSessionService(pool,{ttlSeconds:600});
    const session=await sessions.create(owner.id);
    assert.equal((await sessions.get(session.token)).identityId,owner.id);
    const stored=await pool.query('SELECT token_hash FROM identity_sessions WHERE identity_id=$1',[owner.id]);
    assert.notEqual(stored.rows[0].token_hash.toString('hex'),session.token);
    assert.equal(await sessions.revoke(session.token),true);
    assert.equal(await sessions.get(session.token),null);
    const second=await sessions.create(owner.id);
    assert.equal(await sessions.revokeAllForIdentity(owner.id),1);
    assert.equal(await sessions.get(second.token),null);

    const applications=new PostgresApplicationRegistry(pool);
    const created=await applications.create({ownerIdentityId:owner.id,name:'Admin API',type:'confidential',redirectUris:['https://admin.example.test/callback'],scopes:['openid']});
    assert.ok(await applications.authenticate(created.application.clientId,created.clientSecret));
    const appHash=await pool.query('SELECT secret_hash FROM applications WHERE client_id=$1',[created.application.clientId]);
    assert.notEqual(appHash.rows[0].secret_hash.toString('hex'),created.clientSecret);
    const rotated=await applications.rotate(created.application.clientId,owner.id);
    assert.equal(await applications.authenticate(created.application.clientId,created.clientSecret),null);
    assert.ok(await applications.authenticate(created.application.clientId,rotated.clientSecret));

    const organisations=new PostgresOrganisationRegistry(pool);
    const org=await organisations.create({name:'Metadusk Test Org',ownerIdentityId:owner.id});
    assert.equal((await organisations.membership(org.id,owner.id)).role,'owner');
    assert.equal((await organisations.addMember(org.id,member.id,'developer')).role,'developer');
    assert.equal((await organisations.updateRole(org.id,member.id,'admin')).role,'admin');
    await assert.rejects(organisations.updateRole(org.id,owner.id,'admin'),{code:'OWNER_ROLE_PROTECTED'});
    await assert.rejects(organisations.removeMember(org.id,owner.id),{code:'OWNER_ROLE_PROTECTED'});
    assert.equal(await organisations.removeMember(org.id,member.id),true);

    const serviceIdentities=new PostgresServiceIdentityRegistry(pool);
    const service=await serviceIdentities.create({organisationId:org.id,name:'Build Agent',scopes:['applications:manage']});
    assert.ok(await serviceIdentities.authenticate(service.serviceIdentity.id,service.clientSecret));
    const rotatedService=await serviceIdentities.rotate(service.serviceIdentity.id,org.id);
    assert.equal(await serviceIdentities.authenticate(service.serviceIdentity.id,service.clientSecret),null);
    assert.ok(await serviceIdentities.authenticate(service.serviceIdentity.id,rotatedService.clientSecret));
    assert.equal(await serviceIdentities.revoke(service.serviceIdentity.id,org.id),true);
    assert.equal(await serviceIdentities.authenticate(service.serviceIdentity.id,rotatedService.clientSecret),null);


    const stateStore=new PostgresOAuthStateStore(pool),keys=new Ed25519SigningKeyStore();
    const oidcA=new OpenIdConnectServer({applicationRegistry:applications,identityService:new IdentityService(identities),signingKeys:keys,issuer:'https://identity.example.test',stateStore});
    const verifier='v'.repeat(43),challenge=(await import('node:crypto')).createHash('sha256').update(verifier).digest('base64url');
    const request=await oidcA.beginAuthorization({identityId:owner.id,clientId:created.application.clientId,redirectUri:created.application.redirectUris[0],scope:'openid profile',state:'state-value-123456',nonce:'nonce-value-123456',codeChallenge:challenge});
    assert.equal(request.consent_required,true);
    const oidcB=new OpenIdConnectServer({applicationRegistry:applications,identityService:new IdentityService(identities),signingKeys:keys,issuer:'https://identity.example.test',stateStore});
    const approved=await oidcB.completeConsent({identityId:owner.id,consentRequestId:request.consent_request_id,decision:'approve'});
    const code=new URL(approved.redirect_url).searchParams.get('code');
    const oidcC=new OpenIdConnectServer({applicationRegistry:applications,identityService:new IdentityService(identities),signingKeys:keys,issuer:'https://identity.example.test',stateStore});
    const tokens=await oidcC.exchangeCode({code,clientId:created.application.clientId,redirectUri:created.application.redirectUris[0],codeVerifier:verifier});
    assert.equal((await oidcC.userInfo(tokens.access_token)).sub,owner.id);
    const oidcAfterRestart=new OpenIdConnectServer({applicationRegistry:applications,identityService:new IdentityService(identities),signingKeys:keys,issuer:'https://identity.example.test',stateStore});
    assert.equal((await oidcAfterRestart.userInfo(tokens.access_token)).sub,owner.id);
    assert.equal(await oidcAfterRestart.revokeConsent(owner.id,created.application.clientId),true);
    await assert.rejects(oidcAfterRestart.userInfo(tokens.access_token),{code:'INVALID_TOKEN'});
    assert.equal((await oidcAfterRestart.beginAuthorization({identityId:owner.id,clientId:created.application.clientId,redirectUri:created.application.redirectUris[0],scope:'openid profile',state:'state-value-654321',nonce:'nonce-value-654321',codeChallenge:challenge})).consent_required,true);

    const federation=new PostgresFederationRegistry(pool);
    const resource=await federation.create({ownerIdentityId:owner.id,name:'TradeMate API',audience:'https://api.trademate.example',clientIds:[created.application.clientId],scopes:['contracts:read']});
    assert.equal((await federation.findByAudience(resource.audience)).id,resource.id);
    await assert.rejects(federation.create({ownerIdentityId:owner.id,name:'Duplicate API',audience:resource.audience,clientIds:[created.application.clientId],scopes:['contracts:read']}),{code:'RESOURCE_AUDIENCE_EXISTS'});
    assert.equal(await federation.revoke(resource.id,owner.id),true);
    const replacement=await federation.create({ownerIdentityId:owner.id,name:'Replacement API',audience:resource.audience,clientIds:[created.application.clientId],scopes:['contracts:read']});
    assert.equal((await federation.findByAudience(resource.audience)).id,replacement.id);
  } finally {
    await pool.end();
  }
});
