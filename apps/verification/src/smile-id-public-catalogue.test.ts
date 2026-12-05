import test from 'node:test';
import assert from 'node:assert/strict';
import { fetchSmileIdPublicCatalogue, SmileIdPublicCatalogueError } from './smile-id-public-catalogue.js';

const idTypes = {
  id_types: [{
    country: 'NG',
    type: 'NIN',
    label: 'National Identification Number',
    regex: '^[0-9]{11}$',
    required_fields: ['id_number'],
  }],
};
const documents = {
  valid_documents: [{
    country: { code: 'NG', name: 'Nigeria', continent: 'Africa' },
    id_types: [{
      code: 'NIN_SLIP',
      name: 'NIN Slip',
      example: ['synthetic-example'],
      has_back: false,
    }],
  }],
};

test('fetches and validates the two unauthenticated Smile ID public catalogues', async () => {
  const requests: string[] = [];
  const result = await fetchSmileIdPublicCatalogue('NG', {
    now: () => new Date('2026-12-05T00:00:00.000Z'),
    fetcher: async (input, init) => {
      requests.push(String(input));
      assert.equal(init?.method, 'GET');
      assert.equal(init?.redirect, 'error');
      assert.equal(init?.cache, 'no-store');
      assert.deepEqual(init?.headers, { accept: 'application/json' });
      return String(input).includes('supported_id_types')
        ? new Response(JSON.stringify(idTypes), { status: 200, headers: { 'content-type': 'application/json' } })
        : new Response(JSON.stringify(documents), { status: 200, headers: { 'content-type': 'application/json' } });
    },
  });

  assert.deepEqual(requests.sort(), [
    'https://api.smileidentity.com/v3/services/supported_documents?country_code=NG',
    'https://api.smileidentity.com/v3/services/supported_id_types?country=NG',
  ]);
  assert.equal(result.countryCode, 'NG');
  assert.equal(result.idTypes[0]?.type, 'NIN');
  assert.equal(result.documents?.idTypes[0]?.code, 'NIN_SLIP');
  assert.equal(result.documents?.idTypes[0]?.hasBack, false);
  assert.equal(result.retrievedAt, '2026-12-05T00:00:00.000Z');
});

test('rejects countries outside the agreed eight-country launch cohort before network access', async () => {
  let calls = 0;
  await assert.rejects(fetchSmileIdPublicCatalogue('US', {
    fetcher: async () => {
      calls += 1;
      return new Response('{}', { status: 200, headers: { 'content-type': 'application/json' } });
    },
  }), SmileIdPublicCatalogueError);
  assert.equal(calls, 0);
});

test('rejects malformed, duplicate and cross-country ID type catalogue entries', async () => {
  for (const payload of [
    { id_types: [{ ...idTypes.id_types[0], type: 'nin' }] },
    { id_types: [idTypes.id_types[0], idTypes.id_types[0]] },
    { id_types: [{ ...idTypes.id_types[0], country: 'KE' }] },
    { id_types: [{ ...idTypes.id_types[0], required_fields: ['raw identity number'] }] },
  ]) {
    await assert.rejects(fetchSmileIdPublicCatalogue('NG', {
      fetcher: async input => String(input).includes('supported_id_types')
        ? new Response(JSON.stringify(payload), { status: 200, headers: { 'content-type': 'application/json' } })
        : new Response(JSON.stringify(documents), { status: 200, headers: { 'content-type': 'application/json' } }),
    }), SmileIdPublicCatalogueError);
  }
});

test('rejects non-JSON, non-success and oversized catalogue responses', async () => {
  const badResponses = [
    new Response('{}', { status: 200, headers: { 'content-type': 'text/plain' } }),
    new Response('{}', { status: 403, headers: { 'content-type': 'application/json' } }),
    new Response('{}', { status: 200, headers: { 'content-type': 'application/json', 'content-length': '9999999' } }),
  ];
  for (const bad of badResponses) {
    await assert.rejects(fetchSmileIdPublicCatalogue('NG', {
      fetcher: async input => String(input).includes('supported_id_types')
        ? bad
        : new Response(JSON.stringify(documents), { status: 200, headers: { 'content-type': 'application/json' } }),
    }), SmileIdPublicCatalogueError);
  }
});

test('keeps an absent document-catalogue country distinct from an empty ID-type list', async () => {
  const result = await fetchSmileIdPublicCatalogue('NG', {
    fetcher: async input => String(input).includes('supported_id_types')
      ? new Response(JSON.stringify({ id_types: [] }), { status: 200, headers: { 'content-type': 'application/json' } })
      : new Response(JSON.stringify({ valid_documents: [] }), { status: 200, headers: { 'content-type': 'application/json' } }),
  });
  assert.deepEqual(result.idTypes, []);
  assert.equal(result.documents, null);
});
