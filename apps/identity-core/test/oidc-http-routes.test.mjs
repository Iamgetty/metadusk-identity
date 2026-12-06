import test from 'node:test';
import assert from 'node:assert/strict';
import { createIdentityHttpServer } from '../src/http-server.mjs';

const sessionToken = 'A'.repeat(43);

async function withServer(server, run) {
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  try { await run('http://127.0.0.1:' + server.address().port); }
  finally { await new Promise(resolve => server.close(resolve)); }
}

test('OIDC authorize route returns provider URL without accepting user passwords', async () => {
  const calls = [];
  const server = createIdentityHttpServer({
    identityService: {}, authenticationService: {},
    oidcLoginProvider: {
      async beginLogin(input) { calls.push(input); return { authorizationUrl: 'https://issuer.example.test/authorize?state=synthetic', expiresIn: 300 }; },
      async completeLogin() { throw new Error('not used'); },
    },
    logger: () => {},
  });
  await withServer(server, async base => {
    const response = await fetch(base + '/v1/oidc/authorize', {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ scope: 'openid profile' }),
    });
    assert.equal(response.status, 200);
    assert.equal((await response.json()).authorizationUrl, 'https://issuer.example.test/authorize?state=synthetic');
    assert.deepEqual(calls, [{ scope: 'openid profile' }]);
    const passwordLogin = await fetch(base + '/v1/sessions', {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: 'user@example.test', password: 'not-forwarded' }),
    });
    assert.equal(passwordLogin.status, 409);
    assert.equal((await passwordLogin.json()).error.code, 'oidc_authorization_required');
  });
});

test('OIDC callback issues only a bounded HttpOnly secure customer session', async () => {
  const calls = [];
  const server = createIdentityHttpServer({
    identityService: {}, authenticationService: {},
    oidcLoginProvider: {
      async beginLogin() { throw new Error('not used'); },
      async completeLogin(input) {
        calls.push(input);
        return { sessionToken, expiresAt: new Date(Date.now() + 60000).toISOString(),
          identity: { id: 'mdi_ext_dGVuYW50.c3ViamVjdA', subject: 'subject', status: 'active' } };
      },
    },
    logger: () => {},
  });
  await withServer(server, async base => {
    const response = await fetch(base + '/v1/oidc/callback?code=synthetic-code&state=' + 'B'.repeat(43));
    assert.equal(response.status, 201);
    assert.deepEqual(calls, [{ code: 'synthetic-code', state: 'B'.repeat(43) }]);
    const cookie = response.headers.get('set-cookie');
    assert.match(cookie, /HttpOnly/);
    assert.match(cookie, /Secure/);
    assert.match(cookie, /SameSite=Lax/);
    assert.equal(cookie.includes(sessionToken), true);
    const body = await response.json();
    assert.equal(body.session.token, undefined);
    assert.equal(JSON.stringify(body).includes(sessionToken), false);
    assert.equal(body.identity.subject, 'subject');
  });
});
