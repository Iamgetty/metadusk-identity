import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorker } from 'tesseract.js';
import {
  createIsolatedLocalTesseractMrzExtractor,
  createLocalTesseractMrzExtractor,
  verifyLocalTesseractRuntimeAssets,
} from '../dist/local-tesseract-mrz-ocr.js';
import { createSyntheticMrzPng } from './synthetic-mrz-png.mjs';

const enabled = process.env.METADUSK_TESSERACT_QUALIFICATION === '1';
const expected = [
  'A'.repeat(44),
  '1'.repeat(44),
].join('\n');
const variants = ['baseline', 'reduced_resolution', 'reduced_contrast', 'mild_blur'];

test('real local Tesseract engine exactly recognizes a matrix of non-personal synthetic MRZ fixtures offline', { skip: !enabled }, async () => {
  const manifestPath = process.env.METADUSK_TESSERACT_ASSET_MANIFEST_PATH;
  const manifestSha256 = process.env.METADUSK_TESSERACT_ASSET_MANIFEST_SHA256;
  assert.ok(typeof manifestPath === 'string' && manifestPath.startsWith('/'), 'an absolute local asset manifest path is required');
  assert.match(manifestSha256 ?? '', /^[a-f0-9]{64}$/i);

  const runtimeAssets = { manifestPath, manifestSha256 };
  await verifyLocalTesseractRuntimeAssets(runtimeAssets);
  const extractor = createIsolatedLocalTesseractMrzExtractor(runtimeAssets);
  const results = [];

  for (const variant of variants) {
    const image = createSyntheticMrzPng(variant);
    assert.ok(image.length > 0 && image.length <= 5 * 1024 * 1024, `${variant} fixture must remain bounded`);
    const recognized = await extractor({
      kind: 'government_id',
      countryCode: 'ZZ',
      subject: { reference: 'synthetic-qualification-fixture', type: 'individual' },
      consent: { captured: true, capturedAt: '2026-01-01T00:00:00.000Z', noticeVersion: 'synthetic-test' },
      evidence: [{
        type: 'government_id_front',
        mediaType: 'image/png',
        data: image.toString('base64'),
      }],
    });
    results.push({ variant, exactMatch: recognized === expected });
    image.fill(0);
  }

  assert.deepEqual(results, variants.map(variant => ({ variant, exactMatch: true })),
    'Tesseract must exactly recognize every deterministic synthetic fixture variant');
  assert.equal(results.filter(item => item.exactMatch).length, variants.length);
});

test('direct Tesseract worker configuration uses pinned local assets and no remote cache', { skip: !enabled }, async () => {
  const manifestPath = process.env.METADUSK_TESSERACT_ASSET_MANIFEST_PATH;
  const manifestSha256 = process.env.METADUSK_TESSERACT_ASSET_MANIFEST_SHA256;
  assert.ok(typeof manifestPath === 'string' && manifestPath.startsWith('/'));
  assert.match(manifestSha256 ?? '', /^[a-f0-9]{64}$/i);
  const paths = await verifyLocalTesseractRuntimeAssets({ manifestPath, manifestSha256 });
  const worker = await createWorker('eng', 1, {
    ...paths,
    cacheMethod: 'none',
    logger: () => undefined,
    errorHandler: () => undefined,
  });
  try {
    await worker.setParameters({ tessedit_char_whitelist: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789<' });
    const image = createSyntheticMrzPng('baseline');
    try {
      const result = await worker.recognize(image, {
        rectangle: { left: 0, top: 192, width: 1200, height: 128 },
      }, { text: true });
      const normalized = (result.data.text ?? '').replace(/\r/g, '').split('\n')
        .map(line => line.replace(/\s/g, '').toUpperCase()).filter(Boolean).join('\n');
      assert.equal(normalized, expected, `Synthetic-only OCR diagnostic: ${JSON.stringify(normalized)}`);
    } finally {
      image.fill(0);
    }
  } finally {
    await worker.terminate();
  }
});
