import test from 'node:test';
import assert from 'node:assert/strict';
import { buildSmileIdEvidenceArchive, prepareSmileIdWebApiJob, submitSmileIdWebApiJob, submitSmileIdWebApiJobWithCustomerCallback, uploadSmileIdJobArchive, SmileIdWebApiError } from './smile-id-webapi.js';
import { resolveTenantCallbackTarget } from './tenant-callback-configuration.js';

const configuration = { partnerId: 'partner-123', apiKey: 'test-api-key', environment: 'sandbox' as const };
const validPngBase64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGP4z8AAAAMBAQDJ/pLvAAAAAElFTkSuQmCC';

test('prepares a Smile ID Web API job using server-side signing and opaque references', async () => {
  let sent: Record<string, unknown> | undefined;
  const result = await prepareSmileIdWebApiJob(configuration, {
    jobType: 4,
    mtsCallbackUrl: 'https://mts.example.com/internal/provider-callback',
    allowedMtsCallbackHosts: ['mts.example.com'],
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
  assert.equal(sent?.callback_url, 'https://mts.example.com/internal/provider-callback');
  const params = sent?.partner_params as Record<string, unknown>;
  assert.equal(params.job_type, 4);
  assert.equal(params.customer_correlation_id, 'opaque-correlation-123');
  assert.equal(typeof params.job_id, 'string');
  assert.equal(typeof params.user_id, 'string');
});

test('submits upstream jobs with an encrypted MTS callback URL, never the customer destination', async () => {
  const callbackKey = Buffer.alloc(32, 3);
  const now = new Date('2026-12-04T10:00:00.000Z');
  let submittedCallbackUrl = '';
  let calls = 0;
  await submitSmileIdWebApiJobWithCustomerCallback(configuration, callbackKey, {
    jobType: 4,
    mtsCallbackBaseUrl: 'https://mts.example.com',
    allowedMtsCallbackHosts: ['mts.example.com'],
    tenantId: 'tenant-789',
    tenantCallback: resolveTenantCallbackTarget({
      'tenant-789': {
        callbackUrl: 'https://customer.example.com/identity/events',
        callbackSecret: 'customer-webhook-secret-with-at-least-32-bytes',
        allowedHosts: ['customer.example.com'],
      },
    }, 'tenant-789'),
    correlationId: 'opaque-correlation-789',
    callbackExpiresAt: now.getTime() + 60_000,
  }, [{ imageTypeId: 2, imageBase64: validPngBase64 }], {
    now: () => now,
    fetcher: async (_input, init) => {
      calls += 1;
      if (calls === 1) {
        const payload = JSON.parse(String(init?.body)) as { callback_url: string };
        submittedCallbackUrl = payload.callback_url;
        return new Response(JSON.stringify({
          upload_url: 'https://smile-uploads-test.s3.us-west-2.amazonaws.com/path/archive.zip?signature=temporary',
          smile_job_id: '0000000789',
          code: '2202',
        }), { status: 200, headers: { 'content-type': 'application/json' } });
      }
      return new Response(null, { status: 200 });
    },
  });
  assert.equal(calls, 2);
  assert.match(submittedCallbackUrl, /^https:\/\/mts\.example\.com\/internal\/callbacks\//);
  assert.equal(submittedCallbackUrl.includes('customer.example.com'), false);
  assert.equal(submittedCallbackUrl.includes('customer-webhook-secret'), false);
});

test('rejects non-HTTPS callbacks and untrusted upload hosts', async () => {
  await assert.rejects(() => prepareSmileIdWebApiJob(configuration, {
    jobType: 2, mtsCallbackUrl: 'https://mts.example.com/internal/provider-callback', allowedMtsCallbackHosts: ['mts.example.com'], correlationId: 'opaque-1',
  }), SmileIdWebApiError);
  await assert.rejects(() => prepareSmileIdWebApiJob(configuration, {
    jobType: 5, mtsCallbackUrl: 'https://mts.example.com/internal/provider-callback', allowedMtsCallbackHosts: ['mts.example.com'], correlationId: 'opaque-1',
  }), SmileIdWebApiError);
  await assert.rejects(() => prepareSmileIdWebApiJob(configuration, {
    jobType: 4, mtsCallbackUrl: 'http://mts.example.com/internal/provider-callback', allowedMtsCallbackHosts: ['mts.example.com'], correlationId: 'opaque-1',
  }), SmileIdWebApiError);
  await assert.rejects(() => prepareSmileIdWebApiJob(configuration, {
    jobType: 4, mtsCallbackUrl: 'https://mts.example.com/internal/provider-callback', allowedMtsCallbackHosts: ['other.example.com'], correlationId: 'opaque-1',
  }), SmileIdWebApiError);
  await assert.rejects(() => prepareSmileIdWebApiJob(configuration, {
    jobType: 4, mtsCallbackUrl: 'https://mts.example.com/callback', allowedMtsCallbackHosts: ['mts.example.com'], correlationId: 'opaque-1',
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


test('builds a bounded root-level Smile ID info.json ZIP package', () => {
  const archive = buildSmileIdEvidenceArchive([{ imageTypeId: 2, imageBase64: validPngBase64 }]);
  assert.equal(archive[0], 0x50);
  assert.equal(archive[1], 0x4b);
  const bytes = Buffer.from(archive);
  assert.ok(bytes.includes(Buffer.from('info.json')));
  assert.ok(bytes.includes(Buffer.from('image-0.png')));
  assert.ok(bytes.includes(Buffer.from('"image_type_id":2')));
  assert.ok(bytes.includes(Buffer.from('"file_name":"image-0.png"')));
  assert.throws(() => buildSmileIdEvidenceArchive([
    { imageTypeId: 2, imageBase64: Buffer.from('not an image').toString('base64') },
  ]), SmileIdWebApiError);
  assert.throws(() => buildSmileIdEvidenceArchive([]), SmileIdWebApiError);
});


test('submits a Smile ID job and clears the in-memory archive after upload', async () => {
  let calls = 0;
  let uploadedArchive: Uint8Array | undefined;
  const result = await submitSmileIdWebApiJob(configuration, {
    jobType: 4,
    mtsCallbackUrl: 'https://mts.example.com/callback',
    allowedMtsCallbackHosts: ['mts.example.com'],
    correlationId: 'opaque-correlation-456',
  }, [{
    imageTypeId: 2,
    imageBase64: validPngBase64,
  }], {
    fetcher: async (input, init) => {
      calls += 1;
      if (calls === 1) {
        return new Response(JSON.stringify({
          upload_url: 'https://smile-uploads-test.s3.us-west-2.amazonaws.com/path/archive.zip?signature=temporary',
          smile_job_id: '0000000456',
          code: '2202',
        }), { status: 200, headers: { 'content-type': 'application/json' } });
      }
      uploadedArchive = init?.body as Uint8Array;
      assert.equal(init?.method, 'PUT');
      return new Response(null, { status: 200 });
    },
  });
  assert.equal(calls, 2);
  assert.equal(result.smileJobId, '0000000456');
  assert.ok(uploadedArchive);
  assert.ok(uploadedArchive.every(byte => byte === 0));
});


test('rejects truncated, corrupt and oversized PNG structures before packaging', () => {
  const valid = Buffer.from(validPngBase64, 'base64');
  const corruptCrc = Buffer.from(valid);
  corruptCrc[29] = corruptCrc[29]! ^ 0xff;
  const truncated = valid.subarray(0, valid.length - 8);
  const oversized = Buffer.from(valid);
  oversized.writeUInt32BE(0xffffffff, 16);
  for (const candidate of [corruptCrc, truncated, oversized]) {
    assert.throws(() => buildSmileIdEvidenceArchive([
      { imageTypeId: 2, imageBase64: candidate.toString('base64') },
    ]), SmileIdWebApiError);
  }
  const fakeJpeg = Buffer.from([0xff, 0xd8, 0xff, 0xd9]);
  assert.throws(() => buildSmileIdEvidenceArchive([
    { imageTypeId: 2, imageBase64: fakeJpeg.toString('base64') },
  ]), SmileIdWebApiError);
});


test('rejects PNG palette chunks forbidden for grayscale images', () => {
  const valid = Buffer.from(validPngBase64, 'base64');
  const crc32ForTest = (bytes: Uint8Array): number => {
    let crc = 0xffffffff;
    for (const byte of bytes) {
      crc ^= byte;
      for (let bit = 0; bit < 8; bit += 1) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0);
    }
    return (crc ^ 0xffffffff) >>> 0;
  };
  const makeChunk = (name: string, data: Buffer): Buffer => {
    const chunk = Buffer.alloc(12 + data.length);
    chunk.writeUInt32BE(data.length, 0);
    chunk.write(name, 4, 'ascii');
    data.copy(chunk, 8);
    chunk.writeUInt32BE(crc32ForTest(chunk.subarray(4, 8 + data.length)), 8 + data.length);
    return chunk;
  };
  const ihdrData = Buffer.from(valid.subarray(16, 29));
  ihdrData[9] = 0; // Grayscale PNGs must not contain PLTE.
  const ihdr = makeChunk('IHDR', ihdrData);
  const palette = makeChunk('PLTE', Buffer.from([0, 0, 0]));
  const malformed = Buffer.concat([
    valid.subarray(0, 8),
    ihdr,
    palette,
    valid.subarray(33),
  ]);
  assert.throws(() => buildSmileIdEvidenceArchive([
    { imageTypeId: 2, imageBase64: malformed.toString('base64') },
  ]), SmileIdWebApiError);
});

test('bounds Smile ID JSON responses and rejects missing JSON content type', async () => {
  const input = {
    jobType: 4 as const,
    mtsCallbackUrl: 'https://mts.example.com/callback',
    allowedMtsCallbackHosts: ['mts.example.com'],
    correlationId: 'opaque-correlation-bounded',
  };
  await assert.rejects(() => prepareSmileIdWebApiJob(configuration, input, {
    fetcher: async () => new Response('{"upload_url":"https://smile-uploads-test.s3.us-west-2.amazonaws.com/a","smile_job_id":"123"}', {
      status: 200,
      headers: { 'content-type': 'text/html' },
    }),
  }), SmileIdWebApiError);

  await assert.rejects(() => prepareSmileIdWebApiJob(configuration, input, {
    fetcher: async () => new Response('x'.repeat(64 * 1024 + 1), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    }),
  }), SmileIdWebApiError);

  await assert.rejects(() => prepareSmileIdWebApiJob(configuration, input, {
    fetcher: async () => new Response(new ReadableStream({
      start(controller) {
        controller.enqueue(new Uint8Array(40 * 1024));
        controller.enqueue(new Uint8Array(40 * 1024));
        controller.close();
      },
    }), { status: 200, headers: { 'content-type': 'application/json' } }),
  }), SmileIdWebApiError);
});

test('cancels Smile ID response bodies when headers or HTTP status are rejected', async () => {
  const input = {
    jobType: 4 as const,
    mtsCallbackUrl: 'https://mts.example.com/callback',
    allowedMtsCallbackHosts: ['mts.example.com'],
    correlationId: 'opaque-correlation-cancel',
  };
  let invalidTypeCancelled = false;
  await assert.rejects(() => prepareSmileIdWebApiJob(configuration, input, {
    fetcher: async () => new Response(new ReadableStream({
      cancel() { invalidTypeCancelled = true; },
    }), { status: 200, headers: { 'content-type': 'text/plain' } }),
  }), SmileIdWebApiError);
  assert.equal(invalidTypeCancelled, true);

  let errorBodyCancelled = false;
  await assert.rejects(() => prepareSmileIdWebApiJob(configuration, input, {
    fetcher: async () => new Response(new ReadableStream({
      cancel() { errorBodyCancelled = true; },
    }), { status: 503, headers: { 'content-type': 'application/json' } }),
  }), SmileIdWebApiError);
  assert.equal(errorBodyCancelled, true);
});
