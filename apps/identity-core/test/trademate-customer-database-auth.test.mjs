import test from 'node:test';
import assert from 'node:assert/strict';
import { createCipheriv, randomBytes } from 'node:crypto';
import { createCustomerDatabaseAuthenticationProvider, decryptTradeMateTotpSecret, verifyTradeMateTotp } from '../adapters/trademate-customer-database-auth.mjs';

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

test('TradeMate AES-256-GCM TOTP secret format decrypts and rejects tampering', () => {
  const key = randomBytes(32);
  const iv = randomBytes(12);
  const secret = base32Encode(Buffer.from('customer-owned-totp-secret'));
  const cipher = createCipheriv('aes-256-gcm', key, iv, { authTagLength: 16 });
  const encrypted = Buffer.concat([cipher.update(secret, 'utf8'), cipher.final()]);
  const payload = [iv.toString('hex'), cipher.getAuthTag().toString('hex'), encrypted.toString('hex')].join(':');
  const plaintext = decryptTradeMateTotpSecret(payload, key);
  assert.equal(plaintext.toString('utf8'), secret);
  plaintext.fill(0);
  const tampered = payload.slice(0, -2) + (payload.endsWith('00') ? '01' : '00');
  assert.throws(() => decryptTradeMateTotpSecret(tampered, key));
  key.fill(0);
});

test('TradeMate TOTP verifier matches the RFC 6238 SHA-1 six-digit test vector', () => {
  const secret = base32Encode(Buffer.from('12345678901234567890'));
  assert.equal(verifyTradeMateTotp(secret, '287082', 59_000), 1);
  assert.equal(verifyTradeMateTotp(secret, '000000', 59_000), null);
});

test('TradeMate TOTP verifier rejects malformed codes and secrets', () => {
  assert.equal(verifyTradeMateTotp(base32Encode(Buffer.from('12345678901234567890')), '12345', 59_000), null);
  assert.throws(() => verifyTradeMateTotp('not-base32!', '123456', 59_000), /Invalid TOTP secret/);
});


test('TradeMate auth adapter requires the shared database URL instead of a separate legacy URL', async () => {
  await assert.rejects(
    createCustomerDatabaseAuthenticationProvider({
      tenantId: 'tenant-a',
      env: {
        IDENTITY_CUSTOMER_DATABASE_URL: 'postgresql://legacy',
        IDENTITY_CUSTOMER_TOTP_ENCRYPTION_KEY: 'a'.repeat(64),
        TRADEMATE_IDENTITY_PGSSLMODE: 'verify-full',
        TRADEMATE_IDENTITY_PGSSLROOTCERT: '/tmp/customer-ca.pem',
      },
    }),
    /TRADEMATE_IDENTITY_DATABASE_URL/,
  );
});

test('TradeMate auth adapter requires verified TLS and a customer CA path', async () => {
  await assert.rejects(
    createCustomerDatabaseAuthenticationProvider({
      tenantId: 'tenant-a',
      env: {
        TRADEMATE_IDENTITY_DATABASE_URL: 'postgresql://customer',
        IDENTITY_CUSTOMER_TOTP_ENCRYPTION_KEY: 'a'.repeat(64),
        TRADEMATE_IDENTITY_PGSSLMODE: 'require',
        TRADEMATE_IDENTITY_PGSSLROOTCERT: '/tmp/customer-ca.pem',
      },
    }),
    /TLS verify-full/,
  );
});

test('TradeMate auth adapter requires the customer-owned TOTP key', async () => {
  await assert.rejects(
    createCustomerDatabaseAuthenticationProvider({
      tenantId: 'tenant-a',
      env: {
        TRADEMATE_IDENTITY_DATABASE_URL: 'postgresql://customer',
        TRADEMATE_IDENTITY_PGSSLMODE: 'verify-full',
        TRADEMATE_IDENTITY_PGSSLROOTCERT: '/tmp/customer-ca.pem',
      },
    }),
    /IDENTITY_CUSTOMER_TOTP_ENCRYPTION_KEY/,
  );
});
