import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { PRODUCT_CAPABILITIES, getProductCapability, getPublicProductCapability, validateProductCapabilityRegistry } from '../dist/product-capabilities.js';
import { createVerificationServer } from '../dist/server.js';
import { isVerificationKindSupportedByProduct } from '../dist/request-validation.js';

const CATALOG_URL = new URL('../../../packages/verification-cli/catalog/products.json', import.meta.url);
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
    assert.ok(item.supportedSubjectTypes.length > 0);
    assert.equal(item.supportedOperations.length, 1);
    assert.equal(item.supportedOperations[0], item.requiredScope);
    assert.equal(item.consentRequired, true);
    assert.equal(item.countryApprovalRequired, true);
    assert.equal(item.providerApprovalRequired, true);
    assert.equal(item.customerDataRetention, 'none');
  }
});

test('public capability responses are defensive copies', () => {
  const copy = getPublicProductCapability('kyc');
  assert.ok(copy);
  copy.supportedVerificationKinds.push('unexpected');
  copy.supportedSubjectTypes.push('transaction');
  assert.equal(getProductCapability('kyc')?.supportedVerificationKinds.includes('unexpected'), false);
  assert.equal(getProductCapability('kyc')?.supportedSubjectTypes.includes('transaction'), false);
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
  assert.equal(payload.capability.requiredScope, 'verification:email');
  assert.deepEqual(payload.capability.supportedSubjectTypes, ['individual']);
  assert.equal(payload.capability.evidencePolicy, 'reference_only');
  assert.equal(payload.capability.customerDataRetention, 'none');
  assert.equal(payload.capability.providerApprovalRequired, true);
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


test('capability registry rejects scope drift and unsafe activation claims', () => {
  assert.doesNotThrow(() => validateProductCapabilityRegistry());
  const original = getPublicProductCapability('email-verification');
  assert.ok(original);
  assert.throws(() => validateProductCapabilityRegistry([{
    ...original,
    requiredScope: 'verification:create',
    supportedOperations: ['verification:create'],
  }]), /invalid or unsafe entry/);
  assert.throws(() => validateProductCapabilityRegistry([{
    ...original,
    operationalStatus: 'enabled',
  }]), /invalid or unsafe entry/);
});

test('capability policies distinguish evidence, reference-only and transaction products', () => {
  assert.equal(getProductCapability('kyc')?.evidencePolicy, 'required');
  assert.equal(getProductCapability('age-verification')?.evidencePolicy, 'reference_only');
  assert.equal(getProductCapability('transaction-monitoring')?.evidencePolicy, 'transaction_context');
  assert.deepEqual(getProductCapability('kyb')?.supportedSubjectTypes, ['business']);
  assert.deepEqual(getProductCapability('travel-rule')?.supportedSubjectTypes, ['transaction']);
});


test('capability registry rejects duplicate, unknown and malformed verification metadata',()=>{
 const original=getPublicProductCapability('kyc');assert.ok(original);
 assert.throws(()=>validateProductCapabilityRegistry([{...original,supportedVerificationKinds:['individual_identity','individual_identity']}]),/invalid or unsafe entry/);
 assert.throws(()=>validateProductCapabilityRegistry([{...original,supportedVerificationKinds:['unknown_kind']}]),/invalid or unsafe entry/);
 assert.throws(()=>validateProductCapabilityRegistry([{...original,supportedSubjectTypes:['individual','invalid']}]),/invalid or unsafe entry/);
 assert.throws(()=>validateProductCapabilityRegistry([{...original,notes:'x'.repeat(1001)}]),/invalid or unsafe entry/);
});


test('request validation derives supported product kinds from the public capability registry',()=>{
 for(const item of PRODUCT_CAPABILITIES){
  for(const kind of item.supportedVerificationKinds)assert.equal(isVerificationKindSupportedByProduct(item.id,kind),true);
  assert.equal(isVerificationKindSupportedByProduct(item.id,'unknown_kind'),false);
 }
 assert.equal(isVerificationKindSupportedByProduct('unknown-product','individual_identity'),false);
});
