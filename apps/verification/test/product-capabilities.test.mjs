import test from 'node:test';
import assert from 'node:assert/strict';
import { PRODUCT_CAPABILITIES, getProductCapability } from '../dist/product-capabilities.js';
import { createVerificationServer } from '../dist/server.js';

const EXPECTED_PRODUCTS = [
  'kyc', 'kyb', 'aml', 'sanctions', 'pep', 'age-verification',
  'address-verification', 'biometric', 'fraud', 'transaction-monitoring',
  'travel-rule', 'phone-verification', 'email-verification',
];

test('capability registry covers each of the thirteen catalogue products exactly once', () => {
  assert.deepEqual(PRODUCT_CAPABILITIES.map(item => item.id).sort(), [...EXPECTED_PRODUCTS].sort());
  assert.equal(new Set(PRODUCT_CAPABILITIES.map(item => item.id)).size, 13);
});

test('only the existing partial KYC, KYB and biometric request surfaces are advertised as implemented', () => {
  for (const id of ['kyc', 'kyb', 'biometric']) {
    const capability = getProductCapability(id);
    assert.equal(capability?.implementationStatus, 'partial');
    assert.deepEqual(capability?.supportedOperations, ['verification:create']);
    assert.ok(capability?.supportedVerificationKinds.length);
    assert.equal(capability?.operationalStatus, 'disabled');
  }
  for (const id of EXPECTED_PRODUCTS.filter(id => !['kyc', 'kyb', 'biometric'].includes(id))) {
    const capability = getProductCapability(id);
    assert.equal(capability?.implementationStatus, 'not_implemented');
    assert.deepEqual(capability?.supportedOperations, []);
    assert.deepEqual(capability?.supportedVerificationKinds, []);
    assert.equal(capability?.operationalStatus, 'disabled');
  }
});

test('capability registry does not expose a product as production operational', () => {
  assert.ok(PRODUCT_CAPABILITIES.every(item => item.operationalStatus === 'disabled'));
});

test('HTTP capability endpoint returns truthful product implementation status', async () => {
  const server = createVerificationServer();
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  try {
    const response = await fetch(`http://127.0.0.1:${address.port}/v1/products/email-verification/capabilities`);
    assert.equal(response.status, 200);
    const payload = await response.json();
    assert.equal(payload.product, 'email-verification');
    assert.equal(payload.capability.implementationStatus, 'not_implemented');
    assert.equal(payload.capability.operationalStatus, 'disabled');
    assert.deepEqual(payload.capability.supportedOperations, []);
  } finally {
    await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  }
});

test('capability endpoint rejects unknown catalogue products', async () => {
  const server = createVerificationServer();
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  try {
    const response = await fetch(`http://127.0.0.1:${address.port}/v1/products/not-a-product/capabilities`);
    assert.equal(response.status, 404);
    assert.equal((await response.json()).error.code, 'product_not_found');
  } finally {
    await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  }
});
