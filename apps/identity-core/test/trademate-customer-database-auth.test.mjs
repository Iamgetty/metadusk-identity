import test from 'node:test';
import assert from 'node:assert/strict';
import { verifyTradeMateTotp } from '../adapters/trademate-customer-database-auth.mjs';

test('TradeMate TOTP verifier matches the RFC 6238 SHA-1 six-digit test vector', () => {
  const secret = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ';
  assert.equal(verifyTradeMateTotp(secret, '287082', 59_000), 1);
  assert.equal(verifyTradeMateTotp(secret, '000000', 59_000), null);
});

test('TradeMate TOTP verifier rejects malformed codes and secrets', () => {
  assert.equal(verifyTradeMateTotp('GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ', '12345', 59_000), null);
  assert.throws(() => verifyTradeMateTotp('not-base32!', '123456', 59_000), /Invalid TOTP secret/);
});
