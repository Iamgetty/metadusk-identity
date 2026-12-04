import test from 'node:test';
import assert from 'node:assert/strict';
import { createIdentityHttpServer } from '../src/http-server.mjs';

async function withServer(server, run) {
  await new Promise((resolve, reject) => server.listen(0, '127.0.0.1', error => error ? reject(error) : resolve()));
  try { await run('http://127.0.0.1:' + server.address().port); }
  finally { await new Promise(resolve => server.close(resolve)); }
}

test('HTTP telemetry emits request ID and redacted structured completion record', async () => {
  const records = [];
  const server = createIdentityHttpServer({
    identityService: {}, authenticationService: {}, logger: record => records.push(record),
  });
  await withServer(server, async origin => {
    const response = await fetch(origin + '/health/live', { headers: { authorization: 'Bearer sensitive-token' } });
    assert.equal(response.status, 200);
    assert.match(response.headers.get('x-request-id'), /^[0-9a-f-]{36}$/);
    await response.arrayBuffer();
  });
  assert.equal(records.length, 1);
  assert.deepEqual(Object.keys(records[0]).sort(), ['durationMs', 'event', 'method', 'requestId', 'statusCode'].sort());
  assert.equal(records[0].event, 'http_request');
  assert.equal(records[0].method, 'GET');
  assert.equal(records[0].statusCode, 200);
  assert.equal(JSON.stringify(records).includes('sensitive-token'), false);
  assert.equal(JSON.stringify(records).includes('/health/live'), false);
});


test('delegated login forwards credentials to the customer authority without recording them in HTTP telemetry', async (t) => {
  const records = [];
  const received = [];
  const token = 'customer-session-token'.padEnd(48, 'x');
  const expiresAt = new Date(Date.now() + 60_000).toISOString();
  const server = createIdentityHttpServer({
    identityService: {},
    authenticationService: {
      async login(credentials, context) {
        received.push({ credentials, context });
        return {
          token,
          expiresAt,
          identity: { id: 'mdi_ext_dGVuYW50LWE.Y3VzdG9tZXItdXNlci0x', email: 'person@example.com', displayName: 'Customer User', status: 'active' },
        };
      },
    },
    logger: record => records.push(record),
  });
  await withServer(server, async origin => {
    const response = await fetch(origin + '/v1/sessions', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'user-agent': 'delegated-login-test' },
      body: JSON.stringify({ email: 'person@example.com', password: 'do-not-log-this-password' }),
    });
    assert.equal(response.status, 201);
    assert.match(response.headers.get('set-cookie'), /__Host-mdi_session=/);
    await response.arrayBuffer();
  });
  assert.equal(received.length, 1);
  assert.equal(received[0].credentials.password, 'do-not-log-this-password');
  assert.equal(received[0].context.userAgent, 'delegated-login-test');
  assert.equal(records.length, 1);
  const telemetry = JSON.stringify(records);
  assert.equal(telemetry.includes('do-not-log-this-password'), false);
  assert.equal(telemetry.includes('person@example.com'), false);
  assert.equal(telemetry.includes(token), false);
  assert.deepEqual(Object.keys(records[0]).sort(), ['durationMs', 'event', 'method', 'requestId', 'statusCode'].sort());
});

test('HTTP telemetry logger failures do not break request responses', async () => {
  const server = createIdentityHttpServer({
    identityService: {}, authenticationService: {}, logger: () => { throw new Error('logging backend down'); },
  });
  await withServer(server, async origin => {
    const response = await fetch(origin + '/health/live');
    assert.equal(response.status, 200);
    await response.arrayBuffer();
  });
});

test('HTTP server rejects a malformed logger dependency', () => {
  assert.throws(() => createIdentityHttpServer({
    identityService: {}, authenticationService: {}, logger: true,
  }), /logger must be a function/);
});


test('readiness endpoint fails closed when an external dependency is unavailable', async () => {
  const server = createIdentityHttpServer({
    identityService: {}, authenticationService: {}, readinessCheck: async () => false, logger: () => {},
  });
  await withServer(server, async origin => {
    const response = await fetch(origin + '/health/ready');
    assert.equal(response.status, 503);
    assert.deepEqual(await response.json(), { status: 'not_ready', service: 'metadusk-identity-core' });
  });
});

test('readiness endpoint returns ready only when every dependency is healthy', async () => {
  const server = createIdentityHttpServer({
    identityService: {}, authenticationService: {}, readinessCheck: async () => true, logger: () => {},
  });
  await withServer(server, async origin => {
    const response = await fetch(origin + '/health/ready');
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { status: 'ready', service: 'metadusk-identity-core' });
  });
});
