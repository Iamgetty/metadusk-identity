import test from 'node:test';
import assert from 'node:assert/strict';
import { authorizeStatelessVerification, StatelessAuthorizationError } from '../dist/stateless-authorization.js';

const identity = {
  issuer: 'https://issuer.example.test/',
  subject: 'integrator-service',
  audience: 'metadusk-identity-api',
  issuedAt: 1_800_000_000,
  expiresAt: 1_800_000_300,
  tenantId: 'tenant-acme',
  productIds: ['kyc', 'kyb'],
  scopes: ['verification:create'],
};

test('authorizes only the tenant, product and scope in validated signed claims', () => {
  const context = authorizeStatelessVerification(identity, 'kyc');
  assert.equal(context.tenantId, 'tenant-acme');
  assert.equal(context.productId, 'kyc');
  assert.deepEqual(context.scopes, ['verification:create']);
  assert.equal(context.expiresAt, identity.expiresAt);
});

test('rejects missing tenant claims and products not granted to the token', () => {
  assert.throws(() => authorizeStatelessVerification({ ...identity, tenantId: undefined }, 'kyc'), StatelessAuthorizationError);
  assert.throws(() => authorizeStatelessVerification(identity, 'aml'), StatelessAuthorizationError);
});

test('rejects tokens without the required verification scope', () => {
  assert.throws(() => authorizeStatelessVerification({ ...identity, scopes: [] }, 'kyc'), StatelessAuthorizationError);
  assert.throws(() => authorizeStatelessVerification({ ...identity, scopes: ['tenant:admin'] }, 'kyc'), StatelessAuthorizationError);
});

test('rejects malformed product requests and tenant claims', () => {
  assert.throws(() => authorizeStatelessVerification(identity, '../kyc'), StatelessAuthorizationError);
  assert.throws(() => authorizeStatelessVerification({ ...identity, tenantId: 'tenant\nattacker' }, 'kyc'), StatelessAuthorizationError);
});

test('rejects a token that expires before the authorization decision', () => {
  assert.throws(() => authorizeStatelessVerification(identity, 'kyc', 'verification:create', identity.expiresAt), StatelessAuthorizationError);
});
