import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { once } from 'node:events';

async function unusedPort() {
  const server = createServer();
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('Could not allocate a test port.');
  const port = address.port;
  await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  return port;
}

test('DII starts and serves identity operations without any database configuration', async t => {
  const port = await unusedPort();
  const child = spawn(process.execPath, ['src/index.mjs'], {
    cwd: new URL('..', import.meta.url),
    env: {
      ...process.env,
      NODE_ENV: 'test',
      HOST: '127.0.0.1',
      PORT: String(port),
      IDENTITY_PERSISTENCE: 'memory',
      IDENTITY_SELF_HOSTED_REQUIRE_HEALTHCHECK: 'false',
      IDENTITY_CUSTOMER_PROVIDER_MODULE: '',
      IDENTITY_CUSTOMER_DATABASE_AUTH_MODULE: '',
      IDENTITY_CUSTOMER_METADATA_STORE_MODULE: '',
      IDENTITY_SIGNING_KEY_PROVIDER_MODULE: '',
      IDENTITY_ACCOUNT_SECURITY_RATE_LIMITER_MODULE: '',
      DATABASE_URL: '',
      IDENTITY_DATABASE_URL: '',
      TRADEMATE_IDENTITY_DATABASE_URL: '',
      IDENTITY_CUSTOMER_DATABASE_URL: '',
    },
    stdio: ['ignore', 'ignore', 'pipe'],
  });
  let stderr = '';
  child.stderr.setEncoding('utf8');
  child.stderr.on('data', chunk => { stderr += chunk; });
  t.after(async () => {
    if (child.exitCode === null && child.signalCode === null) child.kill('SIGTERM');
    if (child.exitCode === null && child.signalCode === null) {
      await Promise.race([once(child, 'exit'), new Promise(resolve => setTimeout(resolve, 3000))]);
    }
  });

  const base = 'http://127.0.0.1:' + port;
  let ready = false;
  for (let attempt = 0; attempt < 80; attempt += 1) {
    if (child.exitCode !== null) break;
    try {
      const response = await fetch(base + '/health/ready');
      if (response.status === 200) { ready = true; break; }
    } catch {}
    await new Promise(resolve => setTimeout(resolve, 50));
  }
  assert.equal(ready, true, 'database-free DII failed to become ready: ' + stderr);

  const response = await fetch(base + '/v1/identities', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      email: 'synthetic-db-free@example.test',
      displayName: 'Synthetic DB-Free User',
      password: 'Synthetic-Only-Password-123!',
    }),
  });
  assert.equal(response.status, 201, 'database-free identity registration failed: ' + stderr);
  const payload = await response.json();
  assert.equal(payload.identity.email, 'synthetic-db-free@example.test');
});


test('Metadusk first-party authority fails closed when database-free persistence is requested', async () => {
  const child = spawn(process.execPath, ['src/index.mjs'], {
    cwd: new URL('..', import.meta.url),
    env: {
      ...process.env,
      NODE_ENV: 'test',
      IDENTITY_AUTHORITY: 'metadusk',
      IDENTITY_PERSISTENCE: 'memory',
      IDENTITY_AUTO_MIGRATE: 'false',
      IDENTITY_SELF_HOSTED_REQUIRE_HEALTHCHECK: 'false',
      IDENTITY_CUSTOMER_PROVIDER_MODULE: '',
      IDENTITY_CUSTOMER_DATABASE_AUTH_MODULE: '',
      IDENTITY_CUSTOMER_METADATA_STORE_MODULE: '',
      IDENTITY_SIGNING_KEY_PROVIDER_MODULE: '',
      IDENTITY_ACCOUNT_SECURITY_RATE_LIMITER_MODULE: '',
      DATABASE_URL: '',
      IDENTITY_DATABASE_URL: '',
      TRADEMATE_IDENTITY_DATABASE_URL: '',
      IDENTITY_CUSTOMER_DATABASE_URL: '',
    },
    stdio: ['ignore', 'ignore', 'pipe'],
  });
  let stderr = '';
  child.stderr.setEncoding('utf8');
  child.stderr.on('data', chunk => { stderr += chunk; });
  const [code] = await once(child, 'exit');
  assert.notEqual(code, 0, 'Metadusk authority must not silently start with incomplete in-memory security state.');
  assert.match(stderr, /Metadusk Identity startup failed \(STARTUP_FAILED\)/);
});

test('Metadusk first-party customer-owned PostgreSQL mode requires its explicit customer URL and never falls back', async () => {
  const child = spawn(process.execPath, ['src/index.mjs'], {
    cwd: new URL('..', import.meta.url),
    env: {
      ...process.env,
      NODE_ENV: 'test',
      IDENTITY_AUTHORITY: 'metadusk',
      IDENTITY_PERSISTENCE: 'postgres',
      IDENTITY_DATABASE_OWNER: 'customer',
      IDENTITY_AUTO_MIGRATE: 'false',
      IDENTITY_CUSTOMER_DATABASE_URL: '',
      DATABASE_URL: '',
      IDENTITY_DATABASE_URL: '',
      IDENTITY_SIGNING_KEY_PROVIDER_MODULE: '',
      IDENTITY_ACCOUNT_SECURITY_RATE_LIMITER_MODULE: '',
      IDENTITY_SELF_HOSTED_REQUIRE_HEALTHCHECK: 'false',
    },
    stdio: ['ignore', 'ignore', 'pipe'],
  });
  let stderr = '';
  child.stderr.setEncoding('utf8');
  child.stderr.on('data', chunk => { stderr += chunk; });
  const [code] = await once(child, 'exit');
  assert.notEqual(code, 0);
  assert.match(stderr, /Metadusk Identity startup failed \(STARTUP_FAILED\)/);
});

test('Metadusk first-party customer-owned PostgreSQL mode forbids runtime schema writes', async () => {
  const child = spawn(process.execPath, ['src/index.mjs'], {
    cwd: new URL('..', import.meta.url),
    env: {
      ...process.env,
      NODE_ENV: 'test',
      IDENTITY_AUTHORITY: 'metadusk',
      IDENTITY_PERSISTENCE: 'postgres',
      IDENTITY_DATABASE_OWNER: 'customer',
      IDENTITY_AUTO_MIGRATE: 'true',
      IDENTITY_CUSTOMER_DATABASE_URL: 'postgresql://synthetic.invalid/unused_test_db',
      IDENTITY_SIGNING_KEY_PROVIDER_MODULE: '',
      IDENTITY_ACCOUNT_SECURITY_RATE_LIMITER_MODULE: '',
      IDENTITY_SELF_HOSTED_REQUIRE_HEALTHCHECK: 'false',
    },
    stdio: ['ignore', 'ignore', 'pipe'],
  });
  let stderr = '';
  child.stderr.setEncoding('utf8');
  child.stderr.on('data', chunk => { stderr += chunk; });
  const [code] = await once(child, 'exit');
  assert.notEqual(code, 0);
  assert.match(stderr, /Metadusk Identity startup failed \(STARTUP_FAILED\)/);
});

