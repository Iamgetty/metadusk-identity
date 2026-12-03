import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { PRODUCT_CAPABILITIES, getProductCapability, getPublicProductCapability } from '../dist/product-capabilities.js';
import { createVerificationServer } from '../dist/server.js';

const CATALOG_URL = new URL('../../../../packages/verification-cli/catalog/products.json', import.meta.url);
const expectedStatus = new Map([
  ['kyc', 'partial'],
  ['kyb', 'partial'],
  ['biometric', 'partial'],
]);

test('capability registry covers the catalogue exactly once', async () => {
  const catalogue = JSON.parse(await readFile(fileURLToPath(CATALOG_URL), 'utf8'));
  const catalogueIds = catalogue.products.map((product) => product.id).sort();
  const capabilityIds = PRODUCT_CAPABILITIES.map((item) => item.id).sort();
  assert.deepEqual(capabilityIds, catalogueIds);
  assert.equal(new Set(capabilityIds).size, capabilityIds.length);
});

test('capabilities distinguish partial implementations from request-contract-only products', () => {
  for (const item of PRODUCT_CAPABILITIES) {
    assert.equal(item.implementationStatus, expectedStatus.get(item.id) ?? 'contract_only');
    assert.equal(item.providerIntegrationStatus, 'not_configured');
    assert.equal(item.operationalStatus, 'disabled');
    assert.ok(item.supportedOperations.length > 0);
    assert.ok(item.supportedVerificationKinds.length > 0);
  }
});

test('public capability responses are defensive copies', () => {
  const copy = getPublicProductCapability('kyc');
  assert.ok(copy);
  copy.supportedVerificationKinds.push('unexpected');
  assert.equal(getProductCapability('kyc')?.supportedVerificationKinds.includes('unexpected'), false);
});

test('capability endpoint returns truthful implementation and provider status', async (t) => {
  const server = createVerificationServer();
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  t.after(() => new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve())));
  const response = await fetch(`http://127.0.0.1:${address.port}/v1/products/email-verification/capabilities`);
  assert.equal(response.status, 200);
  const payload = await response.json();
  assert.equal(payload.product, 'email-verification');
  assert.equal(payload.capability.implementationStatus, 'contract_only');
  assert.equal(payload.capability.providerIntegrationStatus, 'not_configured');
  assert.equal(payload.capability.operationalStatus, 'disabled');
  assert.deepEqual(payload.capability.supportedOperations, ['verification:email']);
});

test('capability endpoint rejects products absent from the catalogue', async (t) => {
  const server = createVerificationServer();
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  t.after(() => new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve())));
  const response = await fetch(`http://127.0.0.1:${address.port}/v1/products/not-a-product/capabilities`);
  assert.equal(response.status, 404);
  assert.equal((await response.json()).error.code, 'product_not_found');
});
