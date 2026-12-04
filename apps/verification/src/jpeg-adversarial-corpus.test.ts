import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { decodeJpegPixels } from './jpeg-decoder.js';
import { validateEvidenceInIsolatedProcess } from './evidence-validation-process.js';

function renderJpeg(progressive: boolean): Buffer {
  const args = ['-size', '48x32', 'gradient:black-white'];
  if (progressive) args.push('-interlace', 'Plane');
  args.push('-quality', '82', 'jpeg:-');
  const result = spawnSync('convert', args, { encoding: null, maxBuffer: 1024 * 1024, timeout: 5_000 });
  if (result.error || result.status !== 0 || !Buffer.isBuffer(result.stdout) || result.stdout.length === 0) {
    throw new Error('Synthetic JPEG fixture renderer must succeed.');
  }
  return Buffer.from(result.stdout);
}

function deterministicRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => { state = (Math.imul(state, 1664525) + 1013904223) >>> 0; return state; };
}

test('JPEG decoder remains total across a deterministic 256-case adversarial mutation corpus', async () => {
  const original = renderJpeg(true);
  const random = deterministicRandom(0x4d545338);
  try {
    for (let iteration = 0; iteration < 256; iteration += 1) {
      const candidate = Buffer.from(original);
      try {
        const mode = iteration % 4;
        if (mode === 0) {
          const changes = 1 + (random() % 4);
          for (let n = 0; n < changes; n += 1) {
            const offset = random() % candidate.length;
            candidate[offset] = candidate[offset]! ^ (1 << (random() % 8));
          }
        } else if (mode === 1) {
          const cut = 2 + (random() % (candidate.length - 2));
          const result = await decodeJpegPixels(candidate.subarray(0, cut));
          assert.equal(result, false, `truncated mutation ${iteration} must be rejected`);
          continue;
        } else if (mode === 2) {
          candidate[candidate.length - 2] = 0;
          candidate[candidate.length - 1] = 0;
        } else {
          const start = random() % candidate.length;
          const end = Math.min(candidate.length, start + 1 + (random() % 16));
          candidate.fill(0, start, end);
        }
        const result = await decodeJpegPixels(candidate);
        assert.equal(typeof result, 'boolean', `mutation ${iteration} must not throw`);
      } finally { candidate.fill(0); }
    }
  } finally { original.fill(0); }
});

test('isolated parser rejects representative malformed JPEG corpus cases', async () => {
  const original = renderJpeg(false);
  const candidates = [
    Buffer.from([0xff, 0xd8, 0xff, 0xd9]),
    Buffer.from(original.subarray(0, Math.max(2, Math.floor(original.length / 2)))),
    Buffer.concat([original, Buffer.from([0x00, 0x01, 0x02, 0x03])]),
    Buffer.from(original),
  ];
  candidates[3]!.fill(0, 0, 2);
  try {
    for (const candidate of candidates) {
      try {
        assert.equal(await validateEvidenceInIsolatedProcess([{
          type: 'selfie', mediaType: 'image/jpeg', data: candidate.toString('base64'),
        }]), false);
      } finally { candidate.fill(0); }
    }
  } finally { original.fill(0); }
});

test('JPEG decoder rejects over-limit and wrong-container input before WASM decoding', async () => {
  const oversized = Buffer.alloc(5 * 1024 * 1024 + 1, 0);
  const wrongContainer = Buffer.from('%PDF-1.7\n%%EOF');
  try {
    assert.equal(await decodeJpegPixels(oversized), false);
    assert.equal(await decodeJpegPixels(wrongContainer), false);
  } finally { oversized.fill(0); wrongContainer.fill(0); }
});