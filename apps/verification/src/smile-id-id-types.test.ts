import test from 'node:test';
import assert from 'node:assert/strict';
import { SmileIdIdTypeRegistry, loadSmileIdIdTypeRegistry } from './smile-id-id-types.js';
import { submitSmileIdBasicKyc, SmileIdRequestError } from './smile-id-client.js';

test('ID-type registry is empty and fail-closed when no partner activation is configured', () => {
  const registry = loadSmileIdIdTypeRegistry({});
  assert.equal(registry.isEnabled('NG', 'NIN'), false);
  assert.deepEqual(registry.getConfiguredCountries(), []);
});

test('loads only explicitly confirmed country and ID-type activations', () => {
  const registry = loadSmileIdIdTypeRegistry({
    SMILE_ID_ENABLED_ID_TYPES_JSON: JSON.stringify([
      { countryCode: 'NG', idTypes: ['NIN', 'BVN'], partnerActivationConfirmed: true },
      { countryCode: 'KE', idTypes: ['NATIONAL_ID'], partnerActivationConfirmed: true },
    ]),
  });
  assert.equal(registry.isEnabled('NG', 'NIN'), true);
  assert.equal(registry.isEnabled('NG', 'BVN'), true);
  assert.equal(registry.isEnabled('NG', 'PASSPORT'), false);
  assert.equal(registry.isEnabled('KE', 'NATIONAL_ID'), true);
  assert.equal(registry.isEnabled('ZA', 'ID'), false);
  assert.deepEqual(registry.getConfiguredCountries(), ['NG', 'KE']);
});

test('rejects unconfirmed, unknown, duplicate and malformed ID-type activations', () => {
  const invalid = [
    [{ countryCode: 'NG', idTypes: ['NIN'], partnerActivationConfirmed: false }],
    [{ countryCode: 'XX', idTypes: ['ID'], partnerActivationConfirmed: true }],
    [{ countryCode: 'NG', idTypes: ['NIN', 'NIN'], partnerActivationConfirmed: true }],
    [{ countryCode: 'NG', idTypes: ['nin'], partnerActivationConfirmed: true }],
    [{ countryCode: 'NG', idTypes: ['NIN'], partnerActivationConfirmed: true },
      { countryCode: 'NG', idTypes: ['BVN'], partnerActivationConfirmed: true }],
  ];
  for (const configuration of invalid) {
    assert.throws(() => new SmileIdIdTypeRegistry(configuration as never));
  }
  assert.throws(() => loadSmileIdIdTypeRegistry({ SMILE_ID_ENABLED_ID_TYPES_JSON: '{bad json' }));
});


test('Basic KYC refuses an ID type before making a provider request unless partner activation is confirmed', async () => {
  let providerCalled = false;
  await assert.rejects(() => submitSmileIdBasicKyc({
    partnerId: 'partner-123', apiKey: 'sandbox-secret', environment: 'sandbox',
  }, {
    countryCode: 'NG', idType: 'NIN', idNumber: 'opaque-test-value',
  }, {
    idTypeRegistry: loadSmileIdIdTypeRegistry({}),
    fetcher: async () => {
      providerCalled = true;
      return new Response(null, { status: 200 });
    },
  }), SmileIdRequestError);
  assert.equal(providerCalled, false);
});
