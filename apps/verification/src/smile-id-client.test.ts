import test from 'node:test';
import assert from 'node:assert/strict';
import { createSmileIdSignature } from './smile-id-auth.js';
import { submitSmileIdBasicKyc, SmileIdRequestError } from './smile-id-client.js';
import { SmileIdIdTypeRegistry } from './smile-id-id-types.js';

const now = new Date('2026-12-05T12:00:00.000Z');
const timestamp = '2026-12-05T11:59:00.000Z';
const configuration = {
  partnerId: 'synthetic-partner',
  apiKey: 'synthetic-api-key-for-tests-only',
  environment: 'sandbox' as const,
};
const registry = new SmileIdIdTypeRegistry([{
  countryCode: 'NG',
  idTypes: ['NIN'],
  partnerActivationConfirmed: true,
  partnerEvidenceRef: 'ticket:synthetic-12345',
  partnerConfirmedAt: '2026-12-05T00:00:00.000Z',
  partnerConfirmedBy: 'partner_admin',
}], now);
const input = {
  countryCode: 'NG',
  idType: 'NIN',
  idNumber: '12345678901',
};
const options = {
  idTypeRegistry: registry,
  now: () => now,
};

function signedProviderResponse(
  request: Record<string, unknown>,
  resultCode: string,
  verifyIdNumber: string,
  responseTimestamp = timestamp,
  signature = createSmileIdSignature(configuration, responseTimestamp).signature,
): Response {
  const partnerParams = request.partner_params as Record<string, unknown>;
  return new Response(JSON.stringify({
    timestamp: responseTimestamp,
    signature,
    PartnerParams: {
      job_id: partnerParams.job_id,
      user_id: partnerParams.user_id,
    },
    ResultCode: resultCode,
    Actions: { Verify_ID_Number: verifyIdNumber },
    private_provider_detail: 'must-not-escape-the-adapter',
  }), {
    status: 200,
    headers: { 'content-type': 'application/json' },
  });
}

test('submits Basic KYC with a signed request and returns only the normalized MTS-safe result', async () => {
  let endpoint = '';
  let submitted: Record<string, unknown> | undefined;
  const result = await submitSmileIdBasicKyc(configuration, input, {
    ...options,
    fetcher: async (url, init) => {
      endpoint = String(url);
      assert.equal(init?.method, 'POST');
      assert.equal(init?.redirect, 'error');
      assert.equal(init?.cache, 'no-store');
      submitted = JSON.parse(String(init?.body)) as Record<string, unknown>;
      return signedProviderResponse(submitted, '1012', 'Verified');
    },
  });

  assert.equal(endpoint, 'https://testapi.smileidentity.com/v1/id_verification');
  assert.ok(submitted);
  assert.equal(submitted.country, 'NG');
  assert.equal(submitted.id_type, 'NIN');
  assert.equal(submitted.id_number, '12345678901');
  assert.equal((submitted.partner_params as Record<string, unknown>).job_type, 5);
  assert.equal(result.provider, 'smile-id');
  assert.equal(result.outcome, 'verified');
  assert.equal(result.resultCode, '1012');
  assert.equal(result.checkedAt, timestamp);
  assert.deepEqual(Object.keys(result).sort(), ['checkedAt', 'jobId', 'outcome', 'provider', 'resultCode', 'userId'].sort());
  assert.equal(JSON.stringify(result).includes(input.idNumber), false);
  assert.equal(JSON.stringify(result).includes('private_provider_detail'), false);
});

test('maps explicit negative and unknown provider outcomes without treating unknown as verified', async () => {
  for (const [code, action, expected] of [
    ['1013', 'Not Verified', 'not_verified'],
    ['1014', 'Not Verified', 'not_verified'],
    ['9999', 'Verified', 'inconclusive'],
    ['1012', 'Not Verified', 'inconclusive'],
  ] as const) {
    const result = await submitSmileIdBasicKyc(configuration, input, {
      ...options,
      fetcher: async (_url, init) => {
        const request = JSON.parse(String(init?.body)) as Record<string, unknown>;
        return signedProviderResponse(request, code, action);
      },
    });
    assert.equal(result.outcome, expected, `unexpected mapping for ${code}/${action}`);
  }
});

test('fails closed before network access when the country or ID type is not enabled', async () => {
  let calls = 0;
  await assert.rejects(submitSmileIdBasicKyc(configuration, input, {
    ...options,
    idTypeRegistry: new SmileIdIdTypeRegistry([], now),
    fetcher: async () => {
      calls += 1;
      return new Response('{}', { status: 200, headers: { 'content-type': 'application/json' } });
    },
  }), SmileIdRequestError);
  await assert.rejects(submitSmileIdBasicKyc(configuration, {
    ...input,
    countryCode: 'KE',
  }, {
    ...options,
    fetcher: async () => {
      calls += 1;
      return new Response('{}', { status: 200, headers: { 'content-type': 'application/json' } });
    },
  }), SmileIdRequestError);
  assert.equal(calls, 0);
});

test('rejects mismatched job correlation and invalid response signatures', async () => {
  await assert.rejects(submitSmileIdBasicKyc(configuration, input, {
    ...options,
    fetcher: async (_url, init) => {
      const request = JSON.parse(String(init?.body)) as Record<string, unknown>;
      const response = JSON.parse(await signedProviderResponse(request, '1012', 'Verified').text()) as Record<string, unknown>;
      response.PartnerParams = { job_id: 'different-job', user_id: (request.partner_params as Record<string, unknown>).user_id };
      return new Response(JSON.stringify(response), { status: 200, headers: { 'content-type': 'application/json' } });
    },
  }), SmileIdRequestError);

  await assert.rejects(submitSmileIdBasicKyc(configuration, input, {
    ...options,
    fetcher: async (_url, init) => {
      const request = JSON.parse(String(init?.body)) as Record<string, unknown>;
      return signedProviderResponse(request, '1012', 'Verified', timestamp, 'AAAA');
    },
  }), SmileIdRequestError);
});

test('rejects unsuccessful, non-JSON, oversized and malformed provider responses', async () => {
  const responses = [
    new Response('{}', { status: 503, headers: { 'content-type': 'application/json' } }),
    new Response('{}', { status: 200, headers: { 'content-type': 'text/plain' } }),
    new Response('{}', { status: 200, headers: { 'content-type': 'application/json', 'content-length': '999999' } }),
    new Response('{', { status: 200, headers: { 'content-type': 'application/json' } }),
  ];
  for (const response of responses) {
    await assert.rejects(submitSmileIdBasicKyc(configuration, input, {
      ...options,
      fetcher: async () => response,
    }), SmileIdRequestError);
  }
});

test('rejects invalid input without contacting Smile ID', async () => {
  let calls = 0;
  await assert.rejects(submitSmileIdBasicKyc(configuration, {
    ...input,
    dateOfBirth: '2026-02-30',
  }, {
    ...options,
    fetcher: async () => {
      calls += 1;
      return new Response('{}', { status: 200, headers: { 'content-type': 'application/json' } });
    },
  }), SmileIdRequestError);
  assert.equal(calls, 0);
});
