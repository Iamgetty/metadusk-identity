import test from 'node:test';
import assert from 'node:assert/strict';
import { createSyntheticMrzPng } from './synthetic-mrz-png.mjs';

test('generates bounded deterministic MRZ fixtures across supported quality variants', () => {
  const expected = {
    baseline: [1200, 320],
    reduced_resolution: [900, 240],
    reduced_contrast: [1200, 320],
    mild_blur: [1200, 320],
  };
  for (const [variant, [width, height]] of Object.entries(expected)) {
    const image = createSyntheticMrzPng(variant);
    assert.ok(image.length > 0 && image.length <= 5 * 1024 * 1024, variant);
    assert.deepEqual([...image.subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10], variant);
    assert.equal(image.readUInt32BE(16), width, variant);
    assert.equal(image.readUInt32BE(20), height, variant);
    image.fill(0);
  }
});

test('rejects unreviewed fixture transformations', () => {
  assert.throws(() => createSyntheticMrzPng('arbitrary-transform'), /Unsupported/);
});
