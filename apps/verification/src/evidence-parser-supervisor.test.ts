import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { chmodSync, mkdtempSync, rmSync, writeFileSync, lstatSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { startEvidenceParserSupervisor } from './evidence-parser-supervisor.js';
import { validateEvidenceInIsolatedProcess } from './evidence-validation-process.js';

const launcherSource = fileURLToPath(new URL('../scripts/evidence-parser-launcher.c', import.meta.url));
const probeSource = fileURLToPath(new URL('../test/evidence-parser-launcher-probe.c', import.meta.url));

test('sidecar exposes a private AF_UNIX socket and launches a bounded one-shot parser process', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'metadusk-parser-sidecar-'));
  chmodSync(directory, 0o700);
  const socketPath = join(directory, 'parser.sock');
  const launcherPath = join(directory, 'evidence-parser-launcher');
  const childPath = join(directory, 'synthetic-parser-child.mjs');
  writeFileSync(childPath, [
    "const chunks = [];",
    "for await (const chunk of process.stdin) { chunks.push(Buffer.from(chunk)); }",
    "for (const chunk of chunks) chunk.fill(0);",
    "process.stdout.write('1');",
  ].join('\n'), { mode: 0o600 });

  try {
    execFileSync('cc', ['-std=c11', '-O2', '-Wall', '-Wextra', '-Werror', launcherSource, '-o', launcherPath]);
    const probePath = join(directory, 'evidence-parser-launcher-probe');
    execFileSync('cc', ['-std=c11', '-O2', '-Wall', '-Wextra', '-Werror', probeSource, '-o', probePath]);
    const probe = spawnSync(launcherPath, [probePath], {
      encoding: 'utf8',
      env: {},
      timeout: 5000,
    });
    assert.equal(probe.error, undefined, probe.error?.message);
    assert.equal(probe.signal, null);
    assert.equal(probe.status, 0, `seccomp probe failed: status=${probe.status}, stderr=${probe.stderr}`);
    const supervisor = await startEvidenceParserSupervisor({ socketPath, launcherPath, childPath });
    const previousSocket = process.env.METADUSK_PARSER_SOCKET;
    const previousNodeEnv = process.env.NODE_ENV;
    try {
      const socketStat = lstatSync(socketPath);
      const currentUid = typeof process.getuid === 'function' ? process.getuid() : -1;
      assert.equal(socketStat.isSocket(), true);
      assert.equal(socketStat.uid, currentUid);
      assert.equal(socketStat.mode & 0o777, 0o600);
      process.env.METADUSK_PARSER_SOCKET = socketPath;
      process.env.NODE_ENV = 'production';
      const accepted = await validateEvidenceInIsolatedProcess([
        { type: 'selfie', mediaType: 'image/png', data: 'AAAA' },
      ]);
      assert.equal(accepted, true);
      await supervisor.close();
      assert.throws(() => lstatSync(socketPath), { code: 'ENOENT' });

      const failingChildPath = join(directory, 'failing-parser-child.mjs');
      writeFileSync(failingChildPath, [
        "process.stdin.resume();",
        "process.stdin.on('end', () => process.stdout.write('1', () => process.exit(1)));",
      ].join('\\n'), { mode: 0o600 });
      const failingSupervisor = await startEvidenceParserSupervisor({
        socketPath,
        launcherPath,
        childPath: failingChildPath,
      });
      try {
        await assert.rejects(
          validateEvidenceInIsolatedProcess([{ type: 'selfie', mediaType: 'image/png', data: 'AAAA' }]),
          { name: 'EvidenceParserUnavailableError' },
        );
      } finally {
        await failingSupervisor.close();
      }
    } finally {
      if (previousSocket === undefined) delete process.env.METADUSK_PARSER_SOCKET;
      else process.env.METADUSK_PARSER_SOCKET = previousSocket;
      if (previousNodeEnv === undefined) delete process.env.NODE_ENV;
      else process.env.NODE_ENV = previousNodeEnv;
    }
    assert.throws(() => lstatSync(socketPath), { code: 'ENOENT' });
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
