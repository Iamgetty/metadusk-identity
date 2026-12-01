import test from 'node:test';
import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import { readPassword } from '../bin/internal/credentials.mjs';

test('password stdin reads a bounded password and trims trailing line endings', async () => {
  const password = await readPassword(['--password-stdin'], {}, Readable.from([Buffer.from('correct horse battery\r\n')]));
  assert.equal(password, 'correct horse battery');
});

test('password stdin rejects empty and oversized input', async () => {
  await assert.rejects(
    readPassword(['--password-stdin'], {}, Readable.from([])),
    error => error.code === 'INVALID_PASSWORD_INPUT',
  );
  await assert.rejects(
    readPassword(['--password-stdin'], {}, Readable.from([Buffer.alloc(513, 0x61)])),
    error => error.code === 'INVALID_PASSWORD_INPUT',
  );
});
