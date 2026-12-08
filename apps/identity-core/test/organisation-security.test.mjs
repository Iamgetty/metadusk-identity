import test from 'node:test';
import assert from 'node:assert/strict';
import { InMemoryIdentityRepository } from '../src/identity-repository.mjs';
import { IdentityService } from '../src/identity-service.mjs';
import { InMemorySessionService } from '../src/session-service.mjs';
import { AuthenticationService } from '../src/authentication-service.mjs';
import { InMemoryOrganisationRegistry } from '../src/organisation-registry.mjs';
import { OrganisationService } from '../src/organisation-service.mjs';
import { InMemoryServiceIdentityRegistry } from '../src/service-identity-registry.mjs';
import { AuthorizationService } from '../src/authorization-service.mjs';
import { createIdentityHttpServer } from '../src/http-server.mjs';

test('organisation security APIs allow self-service and restrict cross-member session administration', async (t) => {
  const identities = new IdentityService(new InMemoryIdentityRepository());
  const owner = await identities.register({ email: 'security-owner@example.test', displayName: 'Owner', password: 'correct horse battery' });
  const member = await identities.register({ email: 'security-member@example.test', displayName: 'Member', password: 'correct horse battery' });
  const sessions = new InMemorySessionService();
  const authentication = new AuthenticationService({ identityRepository: identities.repository, identityService: identities, sessions });
  const ownerSession = sessions.create(owner.id);
  const memberSession = sessions.create(member.id);

  const organisations = new InMemoryOrganisationRegistry();
  const organisationService = new OrganisationService(organisations, identities);
  const organisation = await organisationService.create({ name: 'Security Org', ownerIdentityId: owner.id });
  await organisationService.addMember(organisation.id, member.id, 'member');
  const serviceIdentities = new InMemoryServiceIdentityRegistry();
  const authorization = new AuthorizationService({ organisationRegistry: organisations, serviceIdentityRegistry: serviceIdentities });

  const calls = [];
  const accountSecurityService = {
    async listSessions(identityId) {
      calls.push({ action: 'list', identityId });
      return [{ id: 'session_123', createdAt: '2026-12-02T00:00:00.000Z' }];
    },
    async revokeSession(identityId, sessionId) {
      calls.push({ action: 'revoke', identityId, sessionId });
      return { revoked: true };
    },
  };
  const server = createIdentityHttpServer({
    identityService: identities,
    authenticationService: authentication,
    accountSecurityService,
    organisationRegistry: organisations,
    organisationService,
    serviceIdentityRegistry: serviceIdentities,
    authorizationService: authorization,
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise((resolve) => server.close(resolve)));

  const base = 'http://127.0.0.1:' + server.address().port;
  const path = '/v1/organisations/' + organisation.id + '/security/members/';
  const request = (suffix, token, method = 'GET') => fetch(base + path + suffix, {
    method,
    headers: { authorization: 'Bearer ' + token },
  });

  const ownerCanListMemberSessions = await request(member.id + '/sessions', ownerSession.token);
  assert.equal(ownerCanListMemberSessions.status, 200);
  assert.deepEqual(calls.at(-1), { action: 'list', identityId: member.id });

  const memberCannotListOwnerSessions = await request(owner.id + '/sessions', memberSession.token);
  assert.equal(memberCannotListOwnerSessions.status, 403);

  const memberCanListOwnSessions = await request(member.id + '/sessions', memberSession.token);
  assert.equal(memberCanListOwnSessions.status, 200);

  const ownerCanRevokeMemberSession = await request(member.id + '/sessions/session_123', ownerSession.token, 'DELETE');
  assert.equal(ownerCanRevokeMemberSession.status, 200);
  assert.deepEqual(calls.at(-1), { action: 'revoke', identityId: member.id, sessionId: 'session_123' });

  const outsider = await identities.register({ email: 'security-outsider@example.test', displayName: 'Outsider', password: 'correct horse battery' });
  const outsiderSession = sessions.create(outsider.id);
  await organisationService.create({ name: 'Unrelated Org', ownerIdentityId: outsider.id });
  const callCountBeforeCrossOrgAttempt = calls.length;
  const outsiderCannotListMemberSessions = await request(member.id + '/sessions', outsiderSession.token);
  assert.equal(outsiderCannotListMemberSessions.status, 403);
  assert.equal(calls.length, callCountBeforeCrossOrgAttempt,
    'cross-organisation denial must happen before account-security provider access');
});
