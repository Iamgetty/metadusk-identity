import test from 'node:test';
import assert from 'node:assert/strict';
import { prepareSmileIdWebApiJob, uploadSmileIdJobArchive, SmileIdWebApiError } from './smile-id-webapi.js';

const configuration = { partnerId: 'partner-123', apiKey: 'test-api-key', environment: 'sandbox' as const };

test('prepares a Smile ID Web API job using server-side signing and opaque references', async () => {
  let sent: Record<string, unknown> | undefined;
  const result = await prepareSmileIdWebApiJob(configuration, {
    jobType: 4,
    callbackUrl: 'https://customer.example.com/mts/smile-id/callback',
    correlationId: 'opaque-correlation-123',
  }, {
    now: () => new Date('2026-12-03T12:00:00.000Z'),
    fetcher: async (_input, init) => {
      sent = JSON.parse(String(init?.body)) as Record<string, unknown>;
      return new Response(JSON.stringify({
        upload_url: 'https://smile-uploads-test.s3.us-west-2.amazonaws.com/path/archive.zip?signature=temporary',
        smile_job_id: '0000000123',
        code: '2202',
      }), { status: 200, headers: { 'content-type': 'application/json' } });
    },
  });
  assert.equal(result.provider, 'smile-id');
  assert.equal(result.smileJobId, '0000000123');
  assert.equal(sent?.source_sdk, 'rest_api');
  assert.equal(sent?.smile_client_id, 'partner-123');
  assert.equal(sent?.callback_url, 'https://customer.example.com/mts/smile-id/callback');
  const params = sent?.partner_params as Record<string, unknown>;
  assert.equal(params.job_type, 4);
  assert.equal(params.customer_correlation_id, 'opaque-correlation-123');
  assert.equal(typeof params.job_id, 'string');
  assert.equal(typeof params.user_id, 'string');
});

test('rejects non-HTTPS callbacks and untrusted upload hosts', async () => {
  await assert.rejects(() => prepareSmileIdWebApiJob(configuration, {
    jobType: 4, callbackUrl: 'http://customer.example.com/callback', correlationId: 'opaque-1',
  }), SmileIdWebApiError);
  await assert.rejects(() => prepareSmileIdWebApiJob(configuration, {
    jobType: 4, callbackUrl: 'https://customer.example.com/callback', correlationId: 'opaque-1',
  }, {
    fetcher: async () => new Response(JSON.stringify({
      upload_url: 'https://attacker.example/steal', smile_job_id: '123', code: '2202',
    }), { status: 200 }),
  }), SmileIdWebApiError);
});

test('uploads only bounded ZIP archives to trusted Smile ID upload hosts', async () => {
  let uploaded = false;
  const archive = new Uint8Array(24);
  archive[0] = 0x50;
  archive[1] = 0x4b;
  await uploadSmileIdJobArchive(
    'https://smile-uploads-test.s3.us-west-2.amazonaws.com/path/archive.zip?signature=temporary',
    archive,
    { fetcher: async (_input, init) => {
      uploaded = init?.method === 'PUT' && init.body === archive;
      return new Response(null, { status: 200 });
    } },
  );
  assert.equal(uploaded, true);
  await assert.rejects(() => uploadSmileIdJobArchive(
    'https://attacker.example/archive.zip', archive,
    { fetcher: async () => new Response(null, { status: 200 }) },
  ), SmileIdWebApiError);
  await assert.rejects(() => uploadSmileIdJobArchive(
    'https://smile-uploads-test.s3.us-west-2.amazonaws.com/path/archive.zip',
    new Uint8Array([1, 2, 3]),
  ), SmileIdWebApiError);
});
