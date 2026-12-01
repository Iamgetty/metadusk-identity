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
