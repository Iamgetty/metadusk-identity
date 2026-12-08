import test from 'node:test';
import assert from 'node:assert/strict';
import { SmileIdIdTypeRegistry, loadSmileIdIdTypeRegistry } from './smile-id-id-types.js';
import { submitSmileIdBasicKyc, SmileIdRequestError } from './smile-id-client.js';

const NOW = new Date('2026-12-03T12:00:00.000Z');
const activation = (overrides: Record<string, unknown> = {}) => ({
  countryCode: 'NG',
  idTypes: ['NIN'],
  partnerActivationConfirmed: true,
  partnerEvidenceRef: 'partner-ticket:SMILE-12345',
  partnerConfirmedAt: NOW.toISOString(),
  partnerConfirmedBy: 'partner_admin',
  ...overrides,
});

test('ID-type registry is empty and fail-closed when no partner activation is configured', () => {
  const registry = loadSmileIdIdTypeRegistry({}, NOW);
  assert.equal(registry.isEnabled('NG', 'NIN'), false);
  assert.deepEqual(registry.getConfiguredCountries(), []);
});

test('loads only exact ID types with current partner-admin evidence', () => {
  const registry = loadSmileIdIdTypeRegistry({
    SMILE_ID_ENABLED_ID_TYPES_JSON: JSON.stringify([
      activation({ idTypes: ['NIN', 'BVN'] }),
      activation({ countryCode: 'KE', idTypes: ['NATIONAL_ID'], partnerEvidenceRef: 'partner-ticket:SMILE-KE-123' }),
    ]),
  }, NOW);
  assert.equal(registry.isEnabled('NG', 'NIN'), true);
  assert.equal(registry.isEnabled('NG', 'BVN'), true);
  assert.equal(registry.isEnabled('NG', 'PASSPORT'), false);
  assert.equal(registry.isEnabled('KE', 'NATIONAL_ID'), true);
  assert.equal(registry.isEnabled('ZA', 'ID'), false);
  assert.deepEqual(registry.getConfiguredCountries(), ['NG', 'KE']);
});

test('rejects missing, stale, future-dated, malformed or non-admin partner evidence', () => {
  const invalid = [
    activation({ partnerActivationConfirmed: false }),
    activation({ partnerEvidenceRef: '' }),
    activation({ partnerEvidenceRef: 'short' }),
    activation({ partnerConfirmedAt: '2026-12-03' }),
    activation({ partnerConfirmedAt: '2025-12-02T11:59:59.999Z' }),
    activation({ partnerConfirmedAt: '2026-12-03T12:00:00.001Z' }),
    activation({ partnerConfirmedBy: 'internal_operator' }),
    activation({ unexpected: 'not-allowed' }),
  ];
  for (const configuration of invalid) {
    assert.throws(() => new SmileIdIdTypeRegistry([configuration as never], NOW));
  }
});

test('rejects unknown countries, duplicate and malformed ID types and duplicate country entries', () => {
  const invalid = [
    activation({ countryCode: 'XX' }),
    activation({ idTypes: ['NIN', 'NIN'] }),
    activation({ idTypes: ['nin'] }),
    [activation(), activation({ idTypes: ['BVN'] })],
  ];
  for (const configuration of invalid) {
    assert.throws(() => new SmileIdIdTypeRegistry(configuration as never, NOW));
  }
  assert.throws(() => loadSmileIdIdTypeRegistry({ SMILE_ID_ENABLED_ID_TYPES_JSON: '{bad json' }, NOW));
});

test('configuration rejects invalid clocks and excessive country/type counts', () => {
  assert.throws(() => new SmileIdIdTypeRegistry([], new Date(Number.NaN)));
  assert.throws(() => new SmileIdIdTypeRegistry(Array.from({ length: 9 }, (_, index) =>
    activation({ countryCode: ['NG', 'KE', 'ZA', 'GH', 'EG', 'UG', 'RW', 'SN', 'NG'][index] } as never) as never), NOW));
  assert.throws(() => new SmileIdIdTypeRegistry([activation({
    idTypes: Array.from({ length: 51 }, (_, index) => 'TYPE_' + index),
  }) as never], NOW));
});

test('configured country listing follows the fixed launch cohort order', () => {
  const registry = new SmileIdIdTypeRegistry([
    activation({ countryCode: 'SN', partnerEvidenceRef: 'partner-ticket:SMILE-SN-123' }) as never,
    activation({ countryCode: 'NG' }) as never,
    activation({ countryCode: 'KE', partnerEvidenceRef: 'partner-ticket:SMILE-KE-123' }) as never,
  ], NOW);
  assert.deepEqual(registry.getConfiguredCountries(), ['NG', 'KE', 'SN']);
});

test('Basic KYC refuses an ID type before making a provider request unless evidence is qualified', async () => {
  let providerCalled = false;
  await assert.rejects(() => submitSmileIdBasicKyc({
    partnerId: 'partner-123', apiKey: 'sandbox-secret', environment: 'sandbox',
  }, {
    countryCode: 'NG', idType: 'NIN', idNumber: 'opaque-test-value',
  }, {
    idTypeRegistry: loadSmileIdIdTypeRegistry({}, NOW),
    fetcher: async () => {
      providerCalled = true;
      return new Response(null, { status: 200 });
    },
  }), SmileIdRequestError);
  assert.equal(providerCalled, false);
});
