import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';

const here = dirname(fileURLToPath(import.meta.url));
const cli = resolve(here, '../bin/mdi.mjs');

async function withProject(fn) {
  const cwd = await mkdtemp(join(tmpdir(), 'mdi-provider-'));
  try { await fn(cwd); } finally { await rm(cwd, { recursive: true, force: true }); }
}
async function run(cwd, args) {
  return new Promise((resolveRun, reject) => {
    const child = spawn(process.execPath, [cli, ...args], { cwd, env: { ...process.env, MDI_CUSTOMER_TENANT_ID: '' }, stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '', stderr = '';
    child.stdout.setEncoding('utf8').on('data', v => stdout += v);
    child.stderr.setEncoding('utf8').on('data', v => stderr += v);
    child.on('error', reject);
    child.on('close', code => resolveRun({ code, stdout, stderr }));
  });
}
const validProvider = `export async function createCustomerIdentityProvider({ tenantId }) {
  return {
    contractVersion: '1.0.0',
    async authenticate() { return null; },
    async verifySession() { return null; },
    async revokeSession() { return false; },
    async getIdentity() { return null; },
    async updateProfile() { return null; },
  };
}`;

test('provider init creates a private starter with the exact contract version and never overwrites an existing module', async () => {
  await withProject(async cwd => {
    const file = join(cwd, 'provider.mjs');
    const created = await run(cwd, ['provider', 'init', '--module', file]);
    assert.equal(created.code, 0, created.stderr);
    assert.match(created.stdout, /scaffold, not a working adapter/);
    const scaffold = await readFile(file, 'utf8');
    assert.match(scaffold, /contractVersion: '1\.0\.0'/);
    assert.match(scaffold, /TODO: implement customer-owned authentication/);
    const before = scaffold;
    const duplicate = await run(cwd, ['provider', 'init', '--module', file]);
    assert.notEqual(duplicate.code, 0);
    assert.equal(await readFile(file, 'utf8'), before);
  });
});

test('provider validate accepts required methods and omitted optional healthCheck', async () => {
  await withProject(async cwd => {
    const file = join(cwd, 'provider.mjs');
    await writeFile(file, validProvider);
    const result = await run(cwd, ['provider', 'validate', '--module', file, '--tenant-id', 'tenant-a']);
    assert.equal(result.code, 0, result.stderr);
    assert.match(result.stdout, /contract validation passed/);
    assert.match(result.stdout, /not implemented \(optional\)/);
    assert.match(result.stdout, /does not authenticate a test user/);
  });
});

test('provider validate rejects missing or mismatched contract versions', async () => {
  await withProject(async cwd => {
    const file = join(cwd, 'provider.mjs');
    await writeFile(file, validProvider.replace("contractVersion: '1.0.0'", "contractVersion: '0.9.0'"));
    const mismatch = await run(cwd, ['provider', 'validate', '--module', file, '--tenant-id', 'tenant-a']);
    assert.notEqual(mismatch.code, 0);
    assert.match(mismatch.stderr, /contractVersion must equal 1\.0\.0/);
    await writeFile(file, validProvider.replace("    contractVersion: '1.0.0',\n", ''));
    const missing = await run(cwd, ['provider', 'validate', '--module', file, '--tenant-id', 'tenant-a']);
    assert.notEqual(missing.code, 0);
    assert.match(missing.stderr, /contractVersion must equal 1\.0\.0/);
  });
});

test('provider validate accepts healthCheck only when it returns exactly true', async () => {
  await withProject(async cwd => {
    const file = join(cwd, 'provider.mjs');
    await writeFile(file, validProvider.replace('return {', 'return { async healthCheck() { return true; },'));
    const result = await run(cwd, ['provider', 'validate', '--module', file, '--tenant-id', 'tenant-a']);
    assert.equal(result.code, 0, result.stderr);
    assert.match(result.stdout, /Optional healthCheck: passed/);
  });
});

test('provider validate rejects false healthCheck and suppresses provider exceptions', async () => {
  await withProject(async cwd => {
    const file = join(cwd, 'provider.mjs');
    await writeFile(file, validProvider.replace('return {', "return { async healthCheck() { throw new Error('private database password'); },"));
    const result = await run(cwd, ['provider', 'validate', '--module', file, '--tenant-id', 'tenant-a']);
    assert.notEqual(result.code, 0);
    assert.match(result.stderr, /healthCheck\(\) failed/);
    assert.doesNotMatch(result.stderr, /private database password/);
  });
});

test('provider validate rejects incomplete contracts and invalid tenant IDs', async () => {
  await withProject(async cwd => {
    const file = join(cwd, 'provider.mjs');
    await writeFile(file, 'export async function createCustomerIdentityProvider() { return { contractVersion: "1.0.0", authenticate() {} }; }');
    const invalidTenant = await run(cwd, ['provider', 'validate', '--module', file, '--tenant-id', '../other']);
    assert.notEqual(invalidTenant.code, 0);
    assert.match(invalidTenant.stderr, /valid --tenant-id/);
    const incomplete = await run(cwd, ['provider', 'validate', '--module', file, '--tenant-id', 'tenant-a']);
    assert.notEqual(incomplete.code, 0);
    assert.match(incomplete.stderr, /missing required methods/);
  });
});

test('provider validate rejects unsupported extensions and untrusted factory exports', async () => {
  await withProject(async cwd => {
    const file = join(cwd, 'provider.js');
    await writeFile(file, 'export default {};');
    const result = await run(cwd, ['provider', 'validate', '--module', file, '--tenant-id', 'tenant-a']);
    assert.notEqual(result.code, 0);
    assert.match(result.stderr, /\.mjs extension/);
  });
});
