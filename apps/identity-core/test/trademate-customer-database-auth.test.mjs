import test from 'node:test';
import assert from 'node:assert/strict';
import { verifyTradeMateTotp } from '../adapters/trademate-customer-database-auth.mjs';

function base32Encode(input) {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  let bits = 0;
  let value = 0;
  let output = '';
  for (const byte of input) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      output += alphabet[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits) output += alphabet[(value << (5 - bits)) & 31];
  return output;
}

test('TradeMate TOTP verifier matches the RFC 6238 SHA-1 six-digit test vector', () => {
  const secret = base32Encode(Buffer.from('12345678901234567890'));
  assert.equal(verifyTradeMateTotp(secret, '287082', 59_000), 1);
  assert.equal(verifyTradeMateTotp(secret, '000000', 59_000), null);
});

test('TradeMate TOTP verifier rejects malformed codes and secrets', () => {
  assert.equal(verifyTradeMateTotp(base32Encode(Buffer.from('12345678901234567890')), '12345', 59_000), null);
  assert.throws(() => verifyTradeMateTotp('not-base32!', '123456', 59_000), /Invalid TOTP secret/);
});
