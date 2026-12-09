import test from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadTenantCallbackRuntimeFromEnv } from './tenant-callback-runtime.js';

const tenantConfig = {
  'tenant-123': {
    callbackUrl: 'https://hooks.customer.example/events',
    callbackSecret: 'customer-webhook-secret-with-at-least-32-bytes',
    allowedHosts: ['hooks.customer.example'],
  },
};

function withFiles(run: (env: NodeJS.ProcessEnv) => void, mode = 0o600): void {
  const directory = mkdtempSync(join(tmpdir(), 'mts-tenant-callback-runtime-'));
  const path = join(directory, 'tenants.json');
  try {
    writeFileSync(path, JSON.stringify(tenantConfig), { mode });
    chmodSync(path, mode);
    run({
      METADUSK_TENANT_CALLBACKS_FILE: path,
      METADUSK_CALLBACK_BASE_URL: 'https://mts.example.com',
    });
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

test('loads tenant callback registry independently of provider credentials', () => {
  withFiles(env => {
    const runtime = loadTenantCallbackRuntimeFromEnv(env);
    assert.ok(runtime);
    assert.equal(runtime.tenantCallbackRegistry['tenant-123']?.callbackUrl, tenantConfig['tenant-123'].callbackUrl);
    assert.equal(runtime.mtsCallbackBaseUrl, 'https://mts.example.com');
    assert.deepEqual(runtime.allowedMtsCallbackHosts, ['mts.example.com']);
    assert.equal(Object.isFrozen(runtime), true);
  });
});

test('returns no runtime when no callback settings are supplied', () => {
  assert.equal(loadTenantCallbackRuntimeFromEnv({}), undefined);
});

test('requires tenant registry and callback origin as a pair', () => {
  assert.throws(() => loadTenantCallbackRuntimeFromEnv({
    METADUSK_TENANT_CALLBACKS_FILE: '/tmp/tenants.json',
  }));
  assert.throws(() => loadTenantCallbackRuntimeFromEnv({
    METADUSK_CALLBACK_BASE_URL: 'https://mts.example.com',
  }));
});

test('rejects non-HTTPS origins and insecure tenant configuration files', () => {
  withFiles(env => {
    assert.throws(() => loadTenantCallbackRuntimeFromEnv({
      ...env,
      METADUSK_CALLBACK_BASE_URL: 'http://mts.example.com',
    }));
  });
  withFiles(env => {
    chmodSync(env.METADUSK_TENANT_CALLBACKS_FILE!, 0o644);
    assert.throws(() => loadTenantCallbackRuntimeFromEnv(env));
  });
});
