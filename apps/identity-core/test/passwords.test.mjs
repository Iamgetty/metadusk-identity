import test from 'node:test';
import assert from 'node:assert/strict';
import { promisify } from 'node:util';
import { scrypt as scryptCallback } from 'node:crypto';
import { hashPassword, verifyPassword, validatePassword } from '../src/passwords.mjs';

const scrypt = promisify(scryptCallback);
const password = 'correct horse battery';

test('new password hashes record the approved scrypt parameter version', async () => {
  const encoded = await hashPassword(password);
  assert.match(encoded, /^scrypt\$v1\$16384\$8\$1\$/);
  assert.equal(await verifyPassword(password, encoded), true);
  assert.equal(await verifyPassword('incorrect horse battery', encoded), false);
});

test('legacy unversioned scrypt hashes remain verifiable during migration', async () => {
  const salt = Buffer.from('0123456789abcdef', 'utf8');
  const derived = await scrypt(password, salt, 64, { N: 16_384, r: 8, p: 1, maxmem: 64 * 1024 * 1024 });
  const legacy = `scrypt$${salt.toString('base64url')}$${Buffer.from(derived).toString('base64url')}`;
  assert.equal(await verifyPassword(password, legacy), true);
});

test('password verification rejects unsupported parameter profiles and malformed encodings', async () => {
  const encoded = await hashPassword(password);
  assert.equal(await verifyPassword(password, encoded.replace('$16384$', '$32768$')), false);
  assert.equal(await verifyPassword(password, encoded + '$extra'), false);
  assert.equal(await verifyPassword(password, 'scrypt$not-base64$not-base64'), false);
});

test('password verification rejects malformed or oversized passwords before scrypt work', async () => {
  const encoded = await hashPassword(password);
  assert.equal(validatePassword('short'), false);
  assert.equal(validatePassword('x'.repeat(129)), false);
  assert.equal(await verifyPassword('x'.repeat(10_000), encoded), false);
  await assert.rejects(hashPassword('short'), TypeError);
});
