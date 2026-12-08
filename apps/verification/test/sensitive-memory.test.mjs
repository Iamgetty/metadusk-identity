import test from 'node:test';
import assert from 'node:assert/strict';
import { clearSensitiveMemory } from '../dist/sensitive-memory.js';

test('clears all writable nested request strings, including consent and evidence metadata', () => {
  const request = {
    kind: 'face_match', countryCode: 'NG',
    subject: { reference: 'subject-reference', type: 'individual' },
    consent: { captured: true, capturedAt: '2026-11-30T10:00:00.000Z', noticeVersion: 'notice-v4' },
    evidence: [{ type: 'government_id_front', mediaType: 'image/jpeg', data: 'base64-sensitive-evidence' }],
    nested: { providerMetadata: ['sensitive-provider-value'] },
  };
  clearSensitiveMemory(request);
  assert.deepEqual(request, {
    kind: '', countryCode: '',
    subject: { reference: '', type: '' },
    consent: { captured: true, capturedAt: '', noticeVersion: '' },
    evidence: [{ type: '', mediaType: '', data: '' }],
    nested: { providerMetadata: [''] },
  });
});

test('zeros typed-array and ArrayBuffer contents without throwing on cycles', () => {
  const bytes = new Uint8Array([1, 2, 3, 4]);
  const buffer = new ArrayBuffer(3);
  new Uint8Array(buffer).set([5, 6, 7]);
  const value = { bytes, buffer };
  value.self = value;
  clearSensitiveMemory(value);
  assert.deepEqual([...bytes], [0, 0, 0, 0]);
  assert.deepEqual([...new Uint8Array(buffer)], [0, 0, 0]);
});

test('does not throw for frozen values or traverse accessor properties', () => {
  let getterCalled = false;
  const value = Object.freeze({
    secret: 'immutable-secret',
    get dangerous() { getterCalled = true; return { secret: 'getter-secret' }; },
  });
  assert.doesNotThrow(() => clearSensitiveMemory(value));
  assert.equal(getterCalled, false);
  assert.equal(value.secret, 'immutable-secret');
});


test('clears sensitive Map and Set containers and recursively clears their object values', () => {
  const nested = { evidenceReference: 'provider-private-reference' };
  const bytes = new Uint8Array([9, 8, 7]);
  const map = new Map([['provider-token', nested], ['buffer', bytes]]);
  const set = new Set(['sensitive-screening-result', nested]);
  const request = { map, set };
  clearSensitiveMemory(request);
  assert.equal(map.size, 0);
  assert.equal(set.size, 0);
  assert.equal(nested.evidenceReference, '');
  assert.deepEqual([...bytes], [0, 0, 0]);
});

test('bounds Map and Set cleanup by counting primitive entries against the traversal budget', () => {
  class CountingMap extends Map {
    iterated = 0;
    *[Symbol.iterator]() {
      for (const entry of super[Symbol.iterator]()) {
        this.iterated += 1;
        yield entry;
      }
    }
  }
  class CountingSet extends Set {
    iterated = 0;
    *[Symbol.iterator]() {
      for (const entry of super[Symbol.iterator]()) {
        this.iterated += 1;
        yield entry;
      }
    }
  }
  const map = new CountingMap(Array.from({ length: 12_000 }, (_, index) => [index, index]));
  const set = new CountingSet(Array.from({ length: 12_000 }, (_, index) => index));
  clearSensitiveMemory({ container: map });
  clearSensitiveMemory({ container: set });
  assert.ok(map.iterated <= 9_998);
  assert.ok(set.iterated <= 9_998);
  assert.equal(map.size, 0);
  assert.equal(set.size, 0);
});
