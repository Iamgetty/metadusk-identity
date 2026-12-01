import { randomBytes, scrypt as scryptCallback, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';

const scrypt = promisify(scryptCallback);
const KEY_LENGTH = 64;
const OPTIONS = { N: 16_384, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };

export function validatePassword(password) {
  return typeof password === 'string' && password.length >= 12 &&
    password.length <= 128 && !/[\u0000-\u001f\u007f]/.test(password);
}

export async function hashPassword(password) {
  if (!validatePassword(password)) throw new TypeError('Password must contain 12 to 128 permitted characters.');
  const salt = randomBytes(16);
  const derived = await scrypt(password, salt, KEY_LENGTH, OPTIONS);
  return `scrypt$${salt.toString('base64url')}$${Buffer.from(derived).toString('base64url')}`;
}

export async function verifyPassword(password, encoded) {
  if (typeof password !== 'string' || typeof encoded !== 'string') return false;
  const parts = encoded.split('$');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  let salt;
  let expected;
  try {
    salt = Buffer.from(parts[1], 'base64url');
    expected = Buffer.from(parts[2], 'base64url');
    if (salt.length !== 16 || expected.length !== KEY_LENGTH ||
        salt.toString('base64url') !== parts[1] || expected.toString('base64url') !== parts[2]) return false;
    const actual = Buffer.from(await scrypt(password, salt, KEY_LENGTH, OPTIONS));
    return timingSafeEqual(actual, expected);
  } catch {
    return false;
  } finally {
    salt?.fill(0);
    expected?.fill(0);
  }
}
