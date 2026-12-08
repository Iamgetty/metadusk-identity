import test from 'node:test';
import assert from 'node:assert/strict';
import { getSmileIdV3IdStatus, SmileIdV3ServiceError } from './smile-id-v3-services.js';

const configuration = {
  partnerId: '9691',
  apiKey: 'synthetic-test-key',
  environment: 'production' as const,
};
const token = ['eyJhbGciOiJIUzI1NiJ9', 'eyJzdWIiOiI5NjkxIn0', 'c2lnbmF0dXJl'].join('.');
const payload = {
  last_checked: '2026-12-05T10:00:00.000Z',
  last_check_status: 'success',
  last_hour_success_rate: '95%',
  last_known_status: 'online',
  last_check_success_rate: '90%',
};

test('queries the authenticated production ID-status endpoint with only the JWT header', async () => {
  let requestedUrl = '';
  let request: RequestInit | undefined;
  const result = await getSmileIdV3IdStatus(configuration, token, 'NG', 'NIN', {
    fetcher: async (input, init) => {
      requestedUrl = String(input);
      request = init;
      return new Response(JSON.stringify(payload), {
        status: 200, headers: { 'content-type': 'application/json' },
      });
    },
  });
  const url = new URL(requestedUrl);
  assert.equal(url.origin, 'https://api.smileidentity.com');
  assert.equal(url.pathname, '/v3/services/id_status');
  assert.equal(url.searchParams.get('country'), 'NG');
  assert.equal(url.searchParams.get('id_type'), 'NIN');
  assert.equal(request?.method, 'GET');
  assert.equal(request?.redirect, 'error');
  assert.equal(request?.cache, 'no-store');
  const headers = request?.headers as Record<string, string>;
  assert.equal(headers['SmileID-Token'], token);
  assert.equal(headers['SmileID-Partner-ID'], undefined);
  assert.deepEqual(result, {
    lastChecked: payload.last_checked,
    lastHourSuccessRate: '95%',
    lastKnownStatus: 'online',
    lastCheckSuccessRate: '90%',
    lastCheckStatus: 'success',
  });
});

test('accepts the documented optional removal of deprecated last_check_status', async () => {
  const { last_check_status: _deprecated, ...current } = payload;
  const result = await getSmileIdV3IdStatus(configuration, token, 'KE', 'NATIONAL_ID', {
    fetcher: async () => new Response(JSON.stringify(current), {
      status: 200, headers: { 'content-type': 'application/json' },
    }),
  });
  assert.equal(result.lastCheckStatus, undefined);
});

test('rejects malformed country and ID-type identifiers before network access', async () => {
  let calls = 0;
  const fetcher = async () => {
    calls += 1;
    return new Response(JSON.stringify(payload), {
      status: 200, headers: { 'content-type': 'application/json' },
    });
  };
  await assert.rejects(getSmileIdV3IdStatus(configuration, token, 'ng', 'NIN', { fetcher }),
    e => e instanceof SmileIdV3ServiceError && e.statusCode === 400);
  await assert.rejects(getSmileIdV3IdStatus(configuration, token, 'NG', 'nin', { fetcher }),
    e => e instanceof SmileIdV3ServiceError && e.statusCode === 400);
  assert.equal(calls, 0);
});

test('preserves provider HTTP status without exposing response bodies', async () => {
  for (const status of [400, 401, 403]) {
    await assert.rejects(getSmileIdV3IdStatus(configuration, token, 'NG', 'NIN', {
      fetcher: async () => new Response('private provider detail', {
        status, headers: { 'content-type': 'application/json' },
      }),
    }), e => e instanceof SmileIdV3ServiceError &&
      e.statusCode === status &&
      !e.message.includes('private provider detail'));
  }
});

test('rejects malformed status payloads and oversized responses', async () => {
  await assert.rejects(getSmileIdV3IdStatus(configuration, token, 'NG', 'NIN', {
    fetcher: async () => new Response(JSON.stringify({ ...payload, last_known_status: 'unknown' }), {
      status: 200, headers: { 'content-type': 'application/json' },
    }),
  }), SmileIdV3ServiceError);

  await assert.rejects(getSmileIdV3IdStatus(configuration, token, 'NG', 'NIN', {
    fetcher: async () => new Response('x'.repeat(17 * 1024), {
      status: 200, headers: { 'content-type': 'application/json' },
    }),
  }), SmileIdV3ServiceError);
});
