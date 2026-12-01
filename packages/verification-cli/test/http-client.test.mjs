import test from 'node:test';
import assert from 'node:assert/strict';
import { identityRequest } from '../bin/internal/http-client.mjs';

test('identityRequest parses bounded JSON responses', async () => {
  const result = await identityRequest('/health/ready', {
    serviceUrl: 'https://identity.example.test',
    fetchImpl: async () => Response.json({ status: 'ready' }),
  });
  assert.deepEqual(result, { status: 'ready' });
});

test('identityRequest accepts an empty successful response', async () => {
  const result = await identityRequest('/v1/sessions/current', {
    method: 'DELETE',
    serviceUrl: 'https://identity.example.test',
    fetchImpl: async () => new Response(null, { status: 204 }),
  });
  assert.deepEqual(result, {});
});

test('identityRequest cancels a streamed response when it exceeds the 1 MiB limit', async () => {
  let pulls = 0;
  let cancelled = false;
  const body = new ReadableStream({
    pull(controller) {
      pulls += 1;
      if (pulls === 1) controller.enqueue(new Uint8Array(512 * 1024));
      else if (pulls === 2) controller.enqueue(new Uint8Array(512 * 1024 + 1));
      else controller.close();
    },
    cancel() { cancelled = true; },
  }, { highWaterMark: 0 });
  await assert.rejects(
    identityRequest('/large', {
      serviceUrl: 'https://identity.example.test',
      fetchImpl: async () => ({ headers: new Headers(), body, ok: true, status: 200 }),
    }),
    error => error.code === 'RESPONSE_TOO_LARGE',
  );
  assert.equal(cancelled, true);
});

test('identityRequest rejects oversized content-length before reading the body', async () => {
  let cancelled = false;
  const body = new ReadableStream({ cancel() { cancelled = true; } });
  await assert.rejects(
    identityRequest('/large', {
      serviceUrl: 'https://identity.example.test',
      fetchImpl: async () => new Response(body, {
        status: 200,
        headers: { 'content-length': String(1024 * 1024 + 1) },
      }),
    }),
    error => error.code === 'RESPONSE_TOO_LARGE',
  );
  assert.equal(cancelled, true);
});

test('identityRequest rejects malformed UTF-8 and JSON', async () => {
  await assert.rejects(
    identityRequest('/invalid', {
      serviceUrl: 'https://identity.example.test',
      fetchImpl: async () => new Response(new Uint8Array([0xff]), { status: 200 }),
    }),
    error => error.code === 'INVALID_RESPONSE',
  );
});
