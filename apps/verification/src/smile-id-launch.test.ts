import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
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

import { normalizeSmileIdCallback, SmileIdCallbackValidationError } from './smile-id-callback.js';

test('Smile ID callback verifies signature and returns only allowlisted non-PII fields', () => {
  const configuration = { partnerId: 'partner-123', apiKey: 'test-api-key' };
  const timestamp = '2026-12-03T12:00:00.000Z';
  const signature = createSmileIdSignature(configuration, timestamp).signature;
  const normalized = normalizeSmileIdCallback(configuration, {
    PartnerParams: { job_id: 'job-123', job_type: 4, user_id: 'user-456' },
    ResultCode: '1012',
    IsFinalResult: 'true',
    timestamp,
    signature,
    Actions: {
      Verify_ID_Number: 'Verified',
      Return_Personal_Info: 'Returned',
      Unrecognized_Action: 'Sensitive value',
    },
    FullName: 'Must never be returned',
    IDNumber: 'Must never be returned',
  });
  assert.deepEqual(normalized, {
    provider: 'smile-id',
    jobId: 'job-123',
    userId: 'user-456',
    jobType: 4,
    resultCode: '1012',
    final: true,
    timestamp,
    actions: {
      Verify_ID_Number: 'Verified',
      Return_Personal_Info: 'Returned',
    },
    unrecognizedActionCount: 1,
  });
  assert.equal(JSON.stringify(normalized).includes('Must never be returned'), false);
});

test('Smile ID callback rejects invalid signatures and malformed identifiers', () => {
  const configuration = { partnerId: 'partner-123', apiKey: 'test-api-key' };
  const timestamp = '2026-12-03T12:00:00.000Z';
  const signature = createSmileIdSignature(configuration, timestamp).signature;
  const payload = {
    PartnerParams: { job_id: 'job-123', job_type: 4, user_id: 'user-456' },
    ResultCode: '1012',
    IsFinalResult: 'true',
    timestamp,
    signature,
    Actions: {},
  };
  assert.throws(() => normalizeSmileIdCallback(configuration, { ...payload, signature: 'invalid' }),
    SmileIdCallbackValidationError);
  assert.throws(() => normalizeSmileIdCallback(configuration, {
    ...payload, PartnerParams: { job_id: 'bad\njob', job_type: 4, user_id: 'user-456' },
  }), SmileIdCallbackValidationError);
});

test('Smile ID signatures normalize numeric timestamps to ISO 8601', () => {
  const configuration = { partnerId: 'partner-123', apiKey: 'test-api-key' };
  const milliseconds = Date.parse('2026-12-03T12:00:00.000Z');
  const generated = createSmileIdSignature(configuration, milliseconds);
  assert.equal(generated.timestamp, new Date(milliseconds).toISOString());
  assert.equal(verifySmileIdSignature(configuration, milliseconds, generated.signature), true);
});


import { submitSmileIdBasicKyc, SmileIdRequestError } from './smile-id-client.js';
import { SmileIdIdTypeRegistry } from './smile-id-id-types.js';

test('Smile ID Basic KYC never returns nested provider identity fields', async () => {
  const configuration = { partnerId: 'partner-123', apiKey: 'test-api-key', environment: 'sandbox' as const };
  const timestamp = '2026-12-03T12:00:00.000Z';
  const signature = createSmileIdSignature(configuration, timestamp).signature;
  const providerPayload: Record<string, unknown> = {
    timestamp,
    signature,
    PartnerParams: { job_id: '', user_id: '' },
    ResultCode: '1012',
    Actions: { Verify_ID_Number: 'Verified' },
    nested: [{ name: 'private-name', identifiers: ['private-id'] }],
  };
  const fetcher = async () => {
    providerPayload.PartnerParams = { job_id: expectedJobId, user_id: expectedUserId };
    return new Response(JSON.stringify(providerPayload), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    });
  };
  let expectedJobId = '';
  let expectedUserId = '';
  const result = await submitSmileIdBasicKyc(configuration, {
    countryCode: 'NG', idType: 'NIN', idNumber: '12345678901',
  }, {
    idTypeRegistry: new SmileIdIdTypeRegistry([{ countryCode: 'NG', idTypes: ['NIN'], partnerActivationConfirmed: true, partnerEvidenceRef: 'partner-ticket:SMILE-12345', partnerConfirmedAt: timestamp, partnerConfirmedBy: 'partner_admin' }], new Date(timestamp)),
    now: () => new Date(timestamp),
    fetcher: async (input, init) => {
      const body = JSON.parse(String(init?.body)) as { partner_params: { job_id: string; user_id: string } };
      expectedJobId = body.partner_params.job_id;
      expectedUserId = body.partner_params.user_id;
      return fetcher();
    },
  });
  assert.equal(result.outcome, 'verified');
  assert.deepEqual(Object.keys(result).sort(), ['checkedAt', 'jobId', 'outcome', 'provider', 'resultCode', 'userId'].sort());
  assert.equal(JSON.stringify(result).includes('private-name'), false);
  assert.equal(JSON.stringify(result).includes('private-id'), false);
  assert.equal(JSON.stringify(result).includes('12345678901'), false);
});


test('Smile ID progressive callbacks retain opaque correlation but are not marked final', () => {
  const configuration = { partnerId: 'partner-123', apiKey: 'test-api-key' };
  const timestamp = '2026-12-03T12:00:00.000Z';
  const normalized = normalizeSmileIdCallback(configuration, {
    PartnerParams: {
      job_id: 'job-progressive',
      user_id: 'user-opaque',
      job_type: '4',
      customer_correlation_id: 'customer-correlation-01',
    },
    SmileJobID: 'smile-job-01',
    ResultCode: '1020',
    IsFinalResult: 'false',
    timestamp,
    signature: createSmileIdSignature(configuration, timestamp).signature,
    Actions: { Selfie_Check: 'Under Review' },
    FullName: 'Sensitive name must not survive normalization',
  });
  assert.equal(normalized.final, false);
  assert.equal(normalized.correlationId, 'customer-correlation-01');
  assert.equal(normalized.smileJobId, 'smile-job-01');
  assert.deepEqual(normalized.actions, { Selfie_Check: 'Under Review' });
  assert.equal(JSON.stringify(normalized).includes('Sensitive name'), false);
});


test('launch gate rejects duplicate country entries even when all eight codes are present', () => {
  const countries = MIVC_INITIAL_LAUNCH_COUNTRIES.map(({ code }) => readyCountry(code));
  assert.throws(() => assertMivcLaunchCohortReady({
    cohortId: MIVC_LAUNCH_COHORT_ID,
    provider: MIVC_PRIMARY_KYC_PROVIDER,
    countries: [...countries, readyCountry('NG')],
  }), MivcLaunchCohortNotReadyError);
});


test('launch gate rejects malformed readiness records instead of throwing runtime errors', () => {
  const countries = MIVC_INITIAL_LAUNCH_COUNTRIES.map(({ code }) => readyCountry(code));
  const readiness = {
    cohortId: MIVC_LAUNCH_COHORT_ID,
    provider: MIVC_PRIMARY_KYC_PROVIDER,
    countries,
  };
  assert.throws(() => assertMivcLaunchCohortReady({
    ...readiness,
    countries: [...countries.slice(0, -1), null as unknown as CountryProviderReadiness],
  }), MivcLaunchCohortNotReadyError);
  assert.throws(() => assertMivcLaunchCohortReady({
    ...readiness,
    countries: countries.map((country, index) => index === 0
      ? { ...country, governmentDatabaseVerification: 'maybe' as CountryProviderReadiness['governmentDatabaseVerification'] }
      : country),
  }), MivcLaunchCohortNotReadyError);
});


test('Smile ID Basic KYC rejects oversized streamed provider responses', async () => {
  const configuration = { partnerId: 'partner-123', apiKey: 'test-api-key', environment: 'sandbox' as const };
  const timestamp = '2026-12-03T12:00:00.000Z';
  const serviceOptions = {
    idTypeRegistry: new SmileIdIdTypeRegistry([{ countryCode: 'NG', idTypes: ['NIN'], partnerActivationConfirmed: true, partnerEvidenceRef: 'partner-ticket:SMILE-12345', partnerConfirmedAt: timestamp, partnerConfirmedBy: 'partner_admin' }], new Date(timestamp)),
    now: () => new Date(timestamp),
  };
  const input = { countryCode: 'NG', idType: 'NIN', idNumber: '12345678901' };
  const oversized = new Response(new ReadableStream({
    start(controller) {
      controller.enqueue(new Uint8Array(48 * 1024));
      controller.enqueue(new Uint8Array(24 * 1024));
      controller.close();
    },
  }), { status: 200, headers: { 'content-type': 'application/json' } });
  await assert.rejects(
    submitSmileIdBasicKyc(configuration, input, {
      ...serviceOptions,
      fetcher: async () => oversized,
    }),
    SmileIdRequestError,
  );
});

test('Smile ID Basic KYC rejects non-JSON and oversized declared response bodies', async () => {
  const configuration = { partnerId: 'partner-123', apiKey: 'test-api-key', environment: 'sandbox' as const };
  const timestamp = '2026-12-03T12:00:00.000Z';
  const serviceOptions = {
    idTypeRegistry: new SmileIdIdTypeRegistry([{ countryCode: 'NG', idTypes: ['NIN'], partnerActivationConfirmed: true, partnerEvidenceRef: 'partner-ticket:SMILE-12345', partnerConfirmedAt: timestamp, partnerConfirmedBy: 'partner_admin' }], new Date(timestamp)),
    now: () => new Date(timestamp),
  };
  const input = { countryCode: 'NG', idType: 'NIN', idNumber: '12345678901' };
  for (const response of [
    new Response('{}', { status: 200, headers: { 'content-type': 'text/plain' } }),
    new Response('{}', { status: 200, headers: { 'content-type': 'application/json', 'content-length': '999999' } }),
  ]) {
    await assert.rejects(
      submitSmileIdBasicKyc(configuration, input, {
        ...serviceOptions,
        fetcher: async () => response,
      }),
      SmileIdRequestError,
    );
  }
});


test('Smile ID Basic KYC rejects impossible, future and out-of-policy birth dates before network calls', async () => {
  const timestamp = '2026-12-03T12:00:00.000Z';
  const configuration = { partnerId: 'partner-123', apiKey: 'test-api-key', environment: 'sandbox' as const };
  const idTypeRegistry = new SmileIdIdTypeRegistry([{ countryCode: 'NG', idTypes: ['NIN'], partnerActivationConfirmed: true, partnerEvidenceRef: 'partner-ticket:SMILE-12345', partnerConfirmedAt: timestamp, partnerConfirmedBy: 'partner_admin' }], new Date(timestamp));
  let calls = 0;
  const fetcher = async () => { calls += 1; return new Response('{}', { status: 200, headers: { 'content-type': 'application/json' } }); };
  for (const dateOfBirth of ['2026-02-30', '2027-01-01', '1899-12-31', '2026-13-01']) {
    await assert.rejects(submitSmileIdBasicKyc(configuration, {
      countryCode: 'NG', idType: 'NIN', idNumber: '12345678901', dateOfBirth,
    }, { idTypeRegistry, now: () => new Date('2026-12-03T12:00:00.000Z'), fetcher }), SmileIdRequestError);
  }
  assert.equal(calls, 0);
});


test('Smile ID provider response scrubbing handles deeply nested JSON without recursive stack growth', async () => {
  const configuration = { partnerId: 'partner-123', apiKey: 'test-api-key', environment: 'sandbox' as const };
  const timestamp = '2026-12-03T12:00:00.000Z';
  const signature = createSmileIdSignature(configuration, timestamp).signature;
  const nested = '['.repeat(12_000) + '"sensitive-provider-field"' + ']'.repeat(12_000);
  const fetcher = async (_input: RequestInfo | URL, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body)) as { partner_params: { job_id: string; user_id: string } };
    const payload = '{"timestamp":' + JSON.stringify(timestamp) +
      ',"signature":' + JSON.stringify(signature) +
      ',"PartnerParams":' + JSON.stringify(body.partner_params) +
      ',"ResultCode":"1012","Actions":{"Verify_ID_Number":"Verified"},"nested":' + nested + '}';
    return new Response(payload, { status: 200, headers: { 'content-type': 'application/json' } });
  };
  const result = await submitSmileIdBasicKyc(configuration, {
    countryCode: 'NG', idType: 'NIN', idNumber: '12345678901',
  }, {
    idTypeRegistry: new SmileIdIdTypeRegistry([{ countryCode: 'NG', idTypes: ['NIN'], partnerActivationConfirmed: true, partnerEvidenceRef: 'partner-ticket:SMILE-12345', partnerConfirmedAt: timestamp, partnerConfirmedBy: 'partner_admin' }], new Date(timestamp)),
    now: () => new Date(timestamp), fetcher,
  });
  assert.equal(result.outcome, 'verified');
});


test('Smile ID credentials load from a private, owner-only runtime file', () => {
  const directory = mkdtempSync(join(tmpdir(), 'smile-id-credentials-'));
  const path = join(directory, 'credentials.json');
  try {
    writeFileSync(path, JSON.stringify({ partner_id: 'partner-file', api_key: 'file-api-key' }), { mode: 0o400 });
    chmodSync(path, 0o400);
    assert.deepEqual(loadSmileIdConfiguration({
      SMILE_ID_CREDENTIALS_FILE: path,
      SMILE_ID_ENVIRONMENT: 'sandbox',
    }), {
      partnerId: 'partner-file',
      apiKey: 'file-api-key',
      environment: 'sandbox',
    });
    assert.throws(() => loadSmileIdConfiguration({
      SMILE_ID_CREDENTIALS_FILE: path,
      SMILE_ID_PARTNER_ID: 'duplicate-source',
    }));
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test('Smile ID credential file rejects permissive permissions and unexpected fields', () => {
  const directory = mkdtempSync(join(tmpdir(), 'smile-id-credentials-'));
  const path = join(directory, 'credentials.json');
  try {
    writeFileSync(path, JSON.stringify({ partner_id: 'partner-file', api_key: 'file-api-key' }), { mode: 0o600 });
    chmodSync(path, 0o644);
    assert.throws(() => loadSmileIdConfiguration({ SMILE_ID_CREDENTIALS_FILE: path }));
    writeFileSync(path, JSON.stringify({ partner_id: 'partner-file', api_key: 'file-api-key', extra: true }), { mode: 0o400 });
    chmodSync(path, 0o400);
    assert.throws(() => loadSmileIdConfiguration({ SMILE_ID_CREDENTIALS_FILE: path }));
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
