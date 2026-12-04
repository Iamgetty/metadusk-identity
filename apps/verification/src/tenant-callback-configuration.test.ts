import test from 'node:test';
import assert from 'node:assert/strict';
import {
  assertResolvedTenantCallbackTarget,
  resolveTenantCallbackTarget,
} from './tenant-callback-configuration.js';

const secret = 'customer-webhook-secret-with-at-least-32-bytes';

test('resolves callback destinations only from an exact tenant registration', () => {
  const target = resolveTenantCallbackTarget({
    'tenant-123': {
      callbackUrl: 'https://hooks.customer.example/events',
      callbackSecret: secret,
      allowedHosts: ['hooks.customer.example'],
    },
  }, 'tenant-123');
  assert.equal(target.tenantId, 'tenant-123');
  assert.equal(target.callbackUrl, 'https://hooks.customer.example/events');
  assert.deepEqual(target.allowedHosts, ['hooks.customer.example']);
  assertResolvedTenantCallbackTarget(target);
});

test('rejects unknown tenants and prototype-property lookups', () => {
  const registry = Object.create({ inherited: {
    callbackUrl: 'https://hooks.customer.example/events',
    callbackSecret: secret,
    allowedHosts: ['hooks.customer.example'],
  } }) as Record<string, never>;
  assert.throws(() => resolveTenantCallbackTarget(registry, 'inherited'));
  assert.throws(() => resolveTenantCallbackTarget({}, 'missing'));
});

test('rejects arbitrary, unsafe or unallowlisted callback destinations', () => {
  const invalid = [
    { callbackUrl: 'http://hooks.customer.example/events', allowedHosts: ['hooks.customer.example'] },
    { callbackUrl: 'https://attacker.example/events', allowedHosts: ['hooks.customer.example'] },
    { callbackUrl: 'https://user:pass@hooks.customer.example/events', allowedHosts: ['hooks.customer.example'] },
    { callbackUrl: 'https://hooks.customer.example:8443/events', allowedHosts: ['hooks.customer.example'] },
    { callbackUrl: 'https://hooks.customer.example/events?secret=x', allowedHosts: ['hooks.customer.example'] },
    { callbackUrl: 'https://hooks.customer.example/events#fragment', allowedHosts: ['hooks.customer.example'] },
    { callbackUrl: 'https://hooks.customer.example/events', allowedHosts: [] },
  ];
  for (const item of invalid) {
    assert.throws(() => resolveTenantCallbackTarget({
      tenant: { ...item, callbackSecret: secret },
    }, 'tenant'));
  }
});

test('rejects weak secrets, malformed host allowlists and unknown config keys', () => {
  for (const registration of [
    { callbackUrl: 'https://hooks.customer.example/events', callbackSecret: 'short', allowedHosts: ['hooks.customer.example'] },
    { callbackUrl: 'https://hooks.customer.example/events', callbackSecret: secret, allowedHosts: ['*.customer.example'] },
    { callbackUrl: 'https://hooks.customer.example/events', callbackSecret: secret, allowedHosts: ['hooks.customer.example', 'hooks.customer.example'] },
    { callbackUrl: 'https://hooks.customer.example/events', callbackSecret: secret, allowedHosts: ['HOOKS.customer.example'] },
    { callbackUrl: 'https://hooks.customer.example/events', callbackSecret: secret, allowedHosts: ['hooks.customer.example'], arbitrary: true },
  ]) {
    assert.throws(() => resolveTenantCallbackTarget({ tenant: registration }, 'tenant'));
  }
});

test('does not accept a structurally forged callback target', () => {
  assert.throws(() => assertResolvedTenantCallbackTarget({
    tenantId: 'tenant', callbackUrl: 'https://attacker.example/events',
    callbackSecret: secret, allowedHosts: ['attacker.example'],
  }));
});
