import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtempSync, writeFileSync, rmSync, existsSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';

function runCli(scriptPath, env) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [scriptPath], { env, stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '', stderr = '';
    child.stdout.setEncoding('utf8').on('data', chunk => stdout += chunk);
    child.stderr.setEncoding('utf8').on('data', chunk => stderr += chunk);
    child.once('error', reject);
    child.once('close', status => resolve({ status, stdout, stderr }));
  });
}

test('rate-limiter conformance CLI uses separate processes against one shared authority', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'mdi-rate-limit-conformance-'));
  const modulePath = join(directory, 'provider.mjs');
  const scriptPath = fileURLToPath(new URL('../scripts/run-account-security-rate-limiter-conformance.mjs', import.meta.url));
  const markerPath = join(directory, 'provider-loaded');
  const buckets = new Map();
  const server = createServer(async (req, res) => {
    if (req.method === 'GET' && req.url === '/health') {
      res.writeHead(200, { 'content-type': 'application/json' }).end('true');
      return;
    }
    if (req.method === 'POST' && req.url === '/limit') {
      let body = '';
      for await (const chunk of req) body += chunk;
      const { action, subject, requestContext } = JSON.parse(body);
      const policy = action === 'authentication_login' ? { subject: 10, ip: 30 } :
        action === 'password_reset_request' ? { subject: 5, ip: 30 } : null;
      if (!policy) {
        res.writeHead(400).end();
        return;
      }
      let allowed = true;
      for (const [scope, value, limit] of [['subject', subject, policy.subject], ['ip', requestContext.ipAddress, policy.ip]]) {
        const key = action + ':' + scope + ':' + value;
        const count = (buckets.get(key) ?? 0) + 1;
        buckets.set(key, count);
        if (count > limit) allowed = false;
      }
      res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(allowed));
      return;
    }
    res.writeHead(404).end();
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const authorityUrl = 'http://127.0.0.1:' + server.address().port;
  writeFileSync(modulePath, `
    import { writeFileSync } from 'node:fs';
    writeFileSync(${JSON.stringify(markerPath)}, 'loaded\\n', { flag: 'a' });
    export function createAccountSecurityRateLimiter({env}) {
      const limiter = async payload => {
        const response = await fetch(env.IDENTITY_CONFORMANCE_TEST_AUTHORITY_URL + '/limit', {
          method: 'POST', headers: {'content-type':'application/json'}, body: JSON.stringify(payload)
        });
        if (!response.ok) throw new Error('authority unavailable');
        return response.json();
      };
      limiter.healthCheck = async () => {
        const response = await fetch(env.IDENTITY_CONFORMANCE_TEST_AUTHORITY_URL + '/health');
        return response.ok && await response.json() === true;
      };
      return limiter;
    }
  `);
  const env = {
    ...process.env,
    NODE_ENV: 'staging',
    IDENTITY_CONFORMANCE_RATE_LIMITER_MODULE: modulePath,
    IDENTITY_CONFORMANCE_TENANT_ID: 'mdi-conformance-cli',
    IDENTITY_CONFORMANCE_RATE_LIMIT_SUBJECT: 'synthetic-cli',
    IDENTITY_CONFORMANCE_TEST_AUTHORITY_URL: authorityUrl,
    IDENTITY_ALLOW_CONFORMANCE_RATE_LIMIT_WRITES: 'false',
  };
  try {
    const denied = await runCli(scriptPath, env);
    assert.equal(denied.status, 1);
    assert.match(denied.stderr, /conformance failed/);
    assert.equal(existsSync(markerPath), false);
    const production = await runCli(scriptPath, { ...env, NODE_ENV: 'production', IDENTITY_ALLOW_CONFORMANCE_RATE_LIMIT_WRITES: 'true' });
    assert.equal(production.status, 1);
    assert.equal(existsSync(markerPath), false);
    const invalidTenant = await runCli(scriptPath, { ...env, IDENTITY_ALLOW_CONFORMANCE_RATE_LIMIT_WRITES: 'true', IDENTITY_CONFORMANCE_TENANT_ID: 'customer-live' });
    assert.equal(invalidTenant.status, 1);
    assert.equal(existsSync(markerPath), false);
    const passed = await runCli(scriptPath, { ...env, IDENTITY_ALLOW_CONFORMANCE_RATE_LIMIT_WRITES: 'true' });
    assert.equal(passed.status, 0, passed.stderr);
    const report = JSON.parse(passed.stdout);
    assert.equal(report.passed, true, JSON.stringify(report.checks.filter(item => !item.passed)));
    assert.equal(readFileSync(markerPath, 'utf8').trim().split('\\n').length, 2);
    assert.equal(passed.stdout.includes('mdi-conformance-cli'), false);
    assert.equal(passed.stdout.includes('synthetic-cli'), false);
  } finally {
    await new Promise(resolve => server.close(resolve));
    rmSync(directory, { recursive: true, force: true });
  }
});
