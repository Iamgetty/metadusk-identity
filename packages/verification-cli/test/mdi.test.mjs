import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtemp, readFile, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';

const here = dirname(fileURLToPath(import.meta.url));
const cli = resolve(here, '../bin/mdi.mjs');

async function run(cwd, args, env = {}, stdin = '') {
  return await new Promise((resolveRun, reject) => {
    const child = spawn(process.execPath, [cli, ...args], { cwd, env: { ...process.env, ...env }, stdio: ['pipe', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    child.stdout.setEncoding('utf8').on('data', (v) => { stdout += v; });
    child.stderr.setEncoding('utf8').on('data', (v) => { stderr += v; });
    child.on('error', reject);
    child.on('close', (code) => resolveRun({ code, stdout, stderr }));
    child.stdin.end(stdin);
  });
}

async function withProject(fn) {
  const cwd = await mkdtemp(join(tmpdir(), 'mdi-cli-'));
  try { await fn(cwd); } finally { await rm(cwd, { recursive: true, force: true }); }
}

async function mockIdentityServer() {
  const identities = new Map();
  const sessions = new Map();
  let sequence = 0;
  const server = createServer(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const body = chunks.length ? JSON.parse(Buffer.concat(chunks).toString()) : {};
    const send = (status, value) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(JSON.stringify(value)); };
    if (req.url === '/health/live') return send(200, { status: 'ok', service: 'metadusk-identity-core' });
    if (req.url === '/health/ready') return send(200, { status: 'ready' });
    if (req.method === 'POST' && req.url === '/v1/identities') {
      const identity = { id: 'mdi_test_' + (++sequence), email: body.email, displayName: body.displayName, status: 'active' };
      identities.set(identity.id, identity);
      return send(201, { identity });
    }
    if (req.method === 'POST' && req.url === '/v1/sessions') {
      const identity = [...identities.values()].find((v) => v.email === body.email);
      if (!identity) return send(401, { error: { message: 'Email or password is incorrect.' } });
      const token = 'test-token-'.repeat(5);
      sessions.set(token, identity);
      return send(201, { identity, session: { token, expiresAt: new Date(Date.now() + 60000).toISOString() } });
    }
    if (req.url === '/v1/identities/me' && req.method === 'GET') {
      const identity = sessions.get((req.headers.authorization || '').replace(/^Bearer /, ''));
      return identity ? send(200, { identity }) : send(401, { error: { message: 'Unauthorized' } });
    }
    if (req.url === '/v1/sessions/current' && req.method === 'DELETE') {
      sessions.delete((req.headers.authorization || '').replace(/^Bearer /, ''));
      res.writeHead(204); return res.end();
    }
    return send(404, { error: { message: 'Not found' } });
  });
  await new Promise((resolveListen) => server.listen(0, '127.0.0.1', resolveListen));
  return { server, url: 'http://127.0.0.1:' + server.address().port };
}

test('CLI exposes a terminal executable and version', async () => {
  await withProject(async (cwd) => {
    const result = await run(cwd, ['--version']);
    assert.equal(result.code, 0, result.stderr);
    assert.equal(result.stdout.trim(), '0.3.0');
  });
});

test('init writes only a validated service origin with restrictive permissions', async () => {
  await withProject(async (cwd) => {
    const result = await run(cwd, ['init', '--url', 'https://identity.example.test']);
    assert.equal(result.code, 0, result.stderr);
    const config = JSON.parse(await readFile(join(cwd, '.metadusk-identity.json'), 'utf8'));
    assert.equal(config.serviceUrl, 'https://identity.example.test');
    assert.equal((await stat(join(cwd, '.metadusk-identity.json'))).mode & 0o777, 0o600);
    const duplicate = await run(cwd, ['init', '--url', 'https://other.example.test']);
    assert.notEqual(duplicate.code, 0);
    const invalid = await run(cwd, ['init', '--url', 'http://identity.example.test']);
    assert.notEqual(invalid.code, 0);
  });
});

test('doctor checks the configured headless API', async (t) => {
  await withProject(async (cwd) => {
    const mock = await mockIdentityServer();
    t.after(() => new Promise((resolveClose) => mock.server.close(resolveClose)));
    await run(cwd, ['init', '--url', mock.url]);
    const result = await run(cwd, ['doctor']);
    assert.equal(result.code, 0, result.stderr);
    assert.match(result.stdout, /API is reachable/);
  });
});

test('identity creation, login, profile lookup and logout work through the API', async (t) => {
  await withProject(async (cwd) => {
    const mock = await mockIdentityServer();
    t.after(() => new Promise((resolveClose) => mock.server.close(resolveClose)));
    await run(cwd, ['init', '--url', mock.url]);
    const created = await run(cwd, ['identity', 'create', '--email', 'dev@example.test', '--display-name', 'Developer', '--password-stdin'], {}, 'correct horse battery');
    assert.equal(created.code, 0, created.stderr);
    assert.match(created.stdout, /Identity created: mdi_test_/);
    const tokenFile = join(cwd, '.identity-session');
    const login = await run(cwd, ['auth', 'login', '--email', 'dev@example.test', '--password-stdin', '--token-file', tokenFile], {}, 'correct horse battery');
    assert.equal(login.code, 0, login.stderr);
    assert.match(login.stdout, /owner-only permissions/);
    assert.equal((await stat(tokenFile)).mode & 0o777, 0o600);
    const profile = await run(cwd, ['identity', 'me', '--token-file', tokenFile]);
    assert.equal(profile.code, 0, profile.stderr);
    assert.match(profile.stdout, /dev@example.test/);
    const logout = await run(cwd, ['auth', 'logout', '--token-file', tokenFile]);
    assert.equal(logout.code, 0, logout.stderr);
  });
});
