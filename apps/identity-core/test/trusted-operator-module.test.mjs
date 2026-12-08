import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync, symlinkSync, chmodSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { assertTrustedOperatorModulePath, loadTrustedOperatorModule } from '../src/trusted-operator-module.mjs';

test('trusted operator module loader accepts an owner-controlled absolute module', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'dii-trusted-module-'));
  const modulePath = join(directory, 'provider.mjs');
  try {
    writeFileSync(modulePath, 'export const marker = true;', { mode: 0o600 });
    assert.equal(assertTrustedOperatorModulePath(modulePath), modulePath);
    const loaded = await loadTrustedOperatorModule(modulePath, 'TEST_PROVIDER_MODULE');
    assert.equal(loaded.marker, true);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test('trusted operator module loader rejects relative paths and symbolic links', () => {
  const directory = mkdtempSync(join(tmpdir(), 'dii-trusted-module-link-'));
  const modulePath = join(directory, 'provider.mjs');
  const linkPath = join(directory, 'provider-link.mjs');
  try {
    writeFileSync(modulePath, 'export const marker = true;', { mode: 0o600 });
    symlinkSync(modulePath, linkPath);
    assert.throws(() => assertTrustedOperatorModulePath('./provider.mjs'), /absolute trusted module path/);
    assert.throws(() => assertTrustedOperatorModulePath(linkPath), /symbolic links/);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test('trusted operator module loader rejects group/world-writable modules and directories', () => {
  const directory = mkdtempSync(join(tmpdir(), 'dii-trusted-module-mode-'));
  const modulePath = join(directory, 'provider.mjs');
  try {
    writeFileSync(modulePath, 'export const marker = true;', { mode: 0o600 });
    chmodSync(modulePath, 0o666);
    assert.throws(() => assertTrustedOperatorModulePath(modulePath), /group-writable or world-writable/);
    chmodSync(modulePath, 0o600);
    chmodSync(directory, 0o777);
    assert.throws(() => assertTrustedOperatorModulePath(modulePath), /group-writable or world-writable/);
  } finally {
    chmodSync(directory, 0o700);
    rmSync(directory, { recursive: true, force: true });
  }
});
