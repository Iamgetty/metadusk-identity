import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { decodeJpegPixels } from './jpeg-decoder.js';
import { hasValidImageContainer } from './evidence-format-validation.js';
import { validateEvidenceInIsolatedProcess } from './evidence-validation-process.js';

function renderJpeg(progressive: boolean): Buffer {
  const args = ['-size', '32x24', 'gradient:black-white'];
  if (progressive) args.push('-interlace', 'Plane');
  args.push('-quality', '82', 'jpeg:-');
  const result = spawnSync('convert', args, {
    encoding: null,
    maxBuffer: 1024 * 1024,
    timeout: 5_000,
  });
  if (result.error || result.status !== 0 || !Buffer.isBuffer(result.stdout) || result.stdout.length === 0) {
    throw new Error('Synthetic JPEG fixture renderer must succeed.');
  }
  return Buffer.from(result.stdout);
}

test('fully decodes bounded baseline JPEG pixels', async () => {
  const jpeg = renderJpeg(false);
  try {
    assert.equal(hasValidImageContainer(jpeg, 'image/jpeg'), true);
    assert.equal(await decodeJpegPixels(jpeg), true);
  } finally {
    jpeg.fill(0);
  }
});

test('fully decodes bounded progressive JPEG pixels', async () => {
  const jpeg = renderJpeg(true);
  try {
    assert.equal(hasValidImageContainer(jpeg, 'image/jpeg'), true);
    assert.equal(await decodeJpegPixels(jpeg), true);
  } finally {
    jpeg.fill(0);
  }
});

test('rejects JPEG bytes that cannot be decoded', async () => {
  const malformed = Buffer.from([
    0xff, 0xd8, 0xff, 0xc0, 0x00, 0x0b, 0x08, 0x00, 0x01, 0x00, 0x01,
    0x01, 0x11, 0x00, 0xff, 0xda, 0x00, 0x08, 0x01, 0x01, 0x00, 0x00,
    0x3f, 0x00, 0x12, 0xff, 0xd9,
  ]);
  try {
    assert.equal(await decodeJpegPixels(malformed), false);
  } finally {
    malformed.fill(0);
  }
});

test('isolated parser accepts baseline and progressive JPEG evidence', async () => {
  for (const progressive of [false, true]) {
    const jpeg = renderJpeg(progressive);
    try {
      assert.equal(
        await validateEvidenceInIsolatedProcess([{
          type: 'selfie',
          mediaType: 'image/jpeg',
          data: jpeg.toString('base64'),
        }]),
        true,
        progressive ? 'progressive JPEG must decode in the disposable child' : 'baseline JPEG must decode in the disposable child',
      );
    } finally {
      jpeg.fill(0);
    }
  }
});

test('isolated parser rejects structurally framed JPEG with invalid Huffman tables', async () => {
  const jpeg = renderJpeg(false);
  try {
    const dhtMarker = jpeg.indexOf(Buffer.from([0xff, 0xc4]));
    assert.notEqual(dhtMarker, -1, 'fixture must contain a Huffman table');
    const segmentLength = jpeg.readUInt16BE(dhtMarker + 2);
    assert.ok(segmentLength >= 19, 'fixture Huffman segment must contain its 16 code counts');
    // Preserve marker framing and segment lengths while removing every Huffman
    // code length. Structural preflight alone cannot identify this corruption.
    jpeg.fill(0, dhtMarker + 5, dhtMarker + 21);
    assert.equal(hasValidImageContainer(jpeg, 'image/jpeg'), true);
    assert.equal(
      await validateEvidenceInIsolatedProcess([{
        type: 'selfie',
        mediaType: 'image/jpeg',
        data: jpeg.toString('base64'),
      }]),
      false,
      'the real decoder must reject the malformed entropy coding tables',
    );
  } finally {
    jpeg.fill(0);
  }
});

test('JPEG decoder boundary remains total under deterministic bounded mutations', async () => {
  const jpeg = renderJpeg(true);
  let state = 0x6d747331;
  const next = (limit: number): number => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state % limit;
  };
  try {
    for (let iteration = 0; iteration < 32; iteration += 1) {
      const candidate = Buffer.from(jpeg);
      try {
        const offset = 2 + next(candidate.length - 4);
        candidate[offset] = candidate[offset]! ^ (1 << next(8));
        const result = await decodeJpegPixels(candidate);
        assert.equal(typeof result, 'boolean');
      } finally {
        candidate.fill(0);
      }
    }
  } finally {
    jpeg.fill(0);
  }
});
