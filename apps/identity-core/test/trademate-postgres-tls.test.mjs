import test from 'node:test';
import assert from 'node:assert/strict';
import { createTradeMatePostgresTlsOptions } from '../src/trademate-postgres-tls.mjs';

test('validates the RDS certificate hostname while connecting through the private proxy alias', () => {
  const options = createTradeMatePostgresTlsOptions({
    ca: 'synthetic-ca',
    servername: 'trademate-db.example.test',
  });

  assert.equal(options.rejectUnauthorized, true);
  assert.equal(options.ca, 'synthetic-ca');
  assert.equal(options.servername, 'trademate-db.example.test');
  assert.equal(
    options.checkServerIdentity('dii-db-egress', {
      subjectaltname: 'DNS:trademate-db.example.test',
    }),
    undefined,
  );
});

test('rejects a certificate whose SAN does not match the configured RDS hostname', () => {
  const options = createTradeMatePostgresTlsOptions({
    ca: 'synthetic-ca',
    servername: 'trademate-db.example.test',
  });

  const error = options.checkServerIdentity('dii-db-egress', {
    subjectaltname: 'DNS:attacker.example.test',
  });
  assert.ok(error instanceof Error);
  assert.equal(error.code, 'ERR_TLS_CERT_ALTNAME_INVALID');
});

test('keeps normal hostname verification when no proxy server name is configured', () => {
  const options = createTradeMatePostgresTlsOptions({ ca: 'synthetic-ca' });
  assert.equal(options.rejectUnauthorized, true);
  assert.equal(options.checkServerIdentity, undefined);
});
