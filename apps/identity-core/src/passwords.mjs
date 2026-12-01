import { randomBytes, scrypt as scryptCallback, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';

const scrypt = promisify(scryptCallback);
const KEY_LENGTH = 64;
const CURRENT_VERSION = 'v1';
const OPTIONS = Object.freeze({ N: 16_384, r: 8, p: 1, maxmem: 64 * 1024 * 1024 });
const LEGACY_OPTIONS = OPTIONS;

export function validatePassword(password) {
  return typeof password === 'string' && password.length >= 12 &&
    password.length <= 128 && !/[\u0000-\u001f\u007f]/.test(password);
}

export async function hashPassword(password) {
  if (!validatePassword(password)) throw new TypeError('Password must contain 12 to 128 permitted characters.');
  const salt = randomBytes(16);
  let derived;
  try {
    derived = Buffer.from(await scrypt(password, salt, KEY_LENGTH, OPTIONS));
    return ['scrypt', CURRENT_VERSION, OPTIONS.N, OPTIONS.r, OPTIONS.p, salt.toString('base64url'), derived.toString('base64url')].join('
  } finally {
    derived?.fill(0);
  }
}

export async function verifyPassword(password, encoded) {
  if (!validatePassword(password) || typeof encoded !== 'string') return false;
  const parts = encoded.split('$');
  let saltPart;
  let hashPart;
  let options;
  if (parts.length === 3 && parts[0] === 'scrypt') {
    // Backward compatibility for hashes written before parameters were versioned.
    [, saltPart, hashPart] = parts;
    options = LEGACY_OPTIONS;
  } else if (parts.length === 7 && parts[0] === 'scrypt' &&
      parts[1] === CURRENT_VERSION && parts[2] === String(OPTIONS.N) &&
      parts[3] === String(OPTIONS.r) && parts[4] === String(OPTIONS.p)) {
    [, , , , , saltPart, hashPart] = parts;
    options = OPTIONS;
  } else {
    return false;
  }

  let salt;
  let expected;
  let actual;
  try {
    salt = Buffer.from(saltPart, 'base64url');
    expected = Buffer.from(hashPart, 'base64url');
    if (salt.length !== 16 || expected.length !== KEY_LENGTH ||
        salt.toString('base64url') !== saltPart || expected.toString('base64url') !== hashPart) return false;
    actual = Buffer.from(await scrypt(password, salt, KEY_LENGTH, options));
    return timingSafeEqual(actual, expected);
  } catch {
    return false;
  } finally {
    salt?.fill(0);
    expected?.fill(0);
    actual?.fill(0);
  }
}
);
  } finally {
    derived?.fill(0);
  }
}

export async function verifyPassword(password, encoded) {
  if (!validatePassword(password) || typeof encoded !== 'string') return false;
  const parts = encoded.split('$');
  let saltPart;
  let hashPart;
  let options;
  if (parts.length === 3 && parts[0] === 'scrypt') {
    // Backward compatibility for hashes written before parameters were versioned.
    [, saltPart, hashPart] = parts;
    options = LEGACY_OPTIONS;
  } else if (parts.length === 7 && parts[0] === 'scrypt' &&
      parts[1] === CURRENT_VERSION && parts[2] === String(OPTIONS.N) &&
      parts[3] === String(OPTIONS.r) && parts[4] === String(OPTIONS.p)) {
    [, , , , , saltPart, hashPart] = parts;
    options = OPTIONS;
  } else {
    return false;
  }

  let salt;
  let expected;
  let actual;
  try {
    salt = Buffer.from(saltPart, 'base64url');
    expected = Buffer.from(hashPart, 'base64url');
    if (salt.length !== 16 || expected.length !== KEY_LENGTH ||
        salt.toString('base64url') !== saltPart || expected.toString('base64url') !== hashPart) return false;
    actual = Buffer.from(await scrypt(password, salt, KEY_LENGTH, options));
    return timingSafeEqual(actual, expected);
  } catch {
    return false;
  } finally {
    salt?.fill(0);
    expected?.fill(0);
    actual?.fill(0);
  }
}
