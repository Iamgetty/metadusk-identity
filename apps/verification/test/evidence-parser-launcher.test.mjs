import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const here = fileURLToPath(new URL('.', import.meta.url));
const launcherSource = resolve(here, '../scripts/evidence-parser-launcher.c');
const probeSource = resolve(here, 'evidence-parser-launcher-probe.c');

test('native parser launcher denies network sockets but preserves local socketpair IPC', {
  skip: process.platform !== 'linux' ? 'Linux seccomp integration test' : false,
}, () => {
  const directory = mkdtempSync(join(tmpdir(), 'metadusk-parser-seccomp-'));
  try {
    const launcher = join(directory, 'evidence-parser-launcher');
    const probe = join(directory, 'probe');
    execFileSync('cc', ['-std=c11', '-O2', '-Wall', '-Wextra', '-Werror', launcherSource, '-o', launcher]);
    execFileSync('cc', ['-std=c11', '-O2', '-Wall', '-Wextra', '-Werror', probeSource, '-o', probe]);
    const result = spawnSync(launcher, [probe], {
      encoding: 'utf8',
      env: { PATH: process.env.PATH ?? '' },
      timeout: 5000,
    });
    assert.equal(result.error, undefined, result.error?.message);
    assert.equal(result.signal, null);
    assert.equal(result.status, 0, `probe failed: status=${result.status}, stderr=${result.stderr}`);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
