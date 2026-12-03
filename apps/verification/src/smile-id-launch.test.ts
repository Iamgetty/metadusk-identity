import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import {
  MIVC_INITIAL_LAUNCH_COUNTRIES,
  MIVC_LAUNCH_COHORT_ID,
  MIVC_PRIMARY_KYC_PROVIDER,
  MivcLaunchCohortNotReadyError,
  assertMivcLaunchCohortReady,
  getMivcInitialLaunchCountries,
  type CountryProviderReadiness,
} from './launch-markets.js';
import {
  createSmileIdSignature,
  loadSmileIdConfiguration,
  smileIdApiOrigin,
  verifySmileIdSignature,
} from './smile-id-auth.js';

const readyCountry = (countryCode: CountryProviderReadiness['countryCode']): CountryProviderReadiness => ({
  countryCode,
  documentVerification: 'confirmed',
  governmentDatabaseVerification: 'not_confirmed',
  biometricFaceMatch: 'confirmed',
  liveness: 'confirmed',
  launchApprovalsComplete: true,
});

test('the agreed launch cohort contains exactly the eight selected countries', () => {
  assert.deepEqual(MIVC_INITIAL_LAUNCH_COUNTRIES.map(({ code }) => code),
    ['NG', 'KE', 'ZA', 'GH', 'EG', 'UG', 'RW', 'SN']);
  assert.ok(getMivcInitialLaunchCountries().every(({ rollout, status }) =>
    rollout === 'single-cohort' && status === 'planned'));
});

test('launch gate requires all eight markets in the same cohort', () => {
  const readiness = {
    cohortId: MIVC_LAUNCH_COHORT_ID,
    provider: MIVC_PRIMARY_KYC_PROVIDER,
    countries: MIVC_INITIAL_LAUNCH_COUNTRIES.map(({ code }) => readyCountry(code)),
  };
  assert.doesNotThrow(() => assertMivcLaunchCohortReady(readiness));
  assert.throws(() => assertMivcLaunchCohortReady({
    ...readiness,
    countries: readiness.countries.filter(({ countryCode }) => countryCode !== 'SN'),
  }), MivcLaunchCohortNotReadyError);
});

test('launch gate does not mistake document support for biometric readiness', () => {
  const countries = MIVC_INITIAL_LAUNCH_COUNTRIES.map(({ code }) => readyCountry(code));
  const senegal = countries.find(({ countryCode }) => countryCode === 'SN')!;
  senegal.liveness = 'not_confirmed';
  assert.throws(() => assertMivcLaunchCohortReady({
    cohortId: MIVC_LAUNCH_COHORT_ID,
    provider: MIVC_PRIMARY_KYC_PROVIDER,
    countries,
  }), (error: unknown) => error instanceof MivcLaunchCohortNotReadyError &&
    error.blockedCountries.includes('SN'));
});

test('Smile ID config defaults to sandbox and requires both credentials', () => {
  assert.equal(loadSmileIdConfiguration({}), undefined);
  assert.throws(() => loadSmileIdConfiguration({ SMILE_ID_PARTNER_ID: 'partner' }));
  assert.equal(loadSmileIdConfiguration({
    SMILE_ID_PARTNER_ID: 'partner',
    SMILE_ID_API_KEY: 'secret',
  })?.environment, 'sandbox');
  assert.equal(smileIdApiOrigin('sandbox'), 'https://testapi.smileidentity.com');
  assert.equal(smileIdApiOrigin('production'), 'https://api.smileidentity.com');
});

test('Smile ID signature matches the documented timestamp + partner ID HMAC input', () => {
  const configuration = { partnerId: 'partner-123', apiKey: 'test-api-key' };
  const timestamp = '2026-12-03T12:00:00.000Z';
  const expected = createHmac('sha256', configuration.apiKey)
    .update(timestamp, 'utf8')
    .update(configuration.partnerId, 'utf8')
    .update('sid_request', 'utf8')
    .digest('base64');
  const generated = createSmileIdSignature(configuration, timestamp);
  assert.deepEqual(generated, { signature: expected, timestamp });
  assert.equal(verifySmileIdSignature(configuration, timestamp, expected), true);
  assert.equal(verifySmileIdSignature(configuration, timestamp, 'invalid'), false);
});
