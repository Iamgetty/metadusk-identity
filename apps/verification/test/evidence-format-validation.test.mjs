import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { deflateSync } from 'node:zlib';
import { hasValidImageContainer } from '../dist/evidence-format-validation.js';
import { createSyntheticMrzPng } from './synthetic-mrz-png.mjs';

test('accepts structurally valid synthetic PNG evidence', () => {
  const png = createSyntheticMrzPng();
  assert.equal(hasValidImageContainer(png, 'image/png'), true);
  png.fill(0);
});

test('rejects truncated PNG, corrupt chunk CRC and trailing polyglot bytes', () => {
  const png = createSyntheticMrzPng();
  assert.equal(hasValidImageContainer(png.subarray(0, png.length - 1), 'image/png'), false);
  const corrupt = Buffer.from(png);
  corrupt[corrupt.length - 5] ^= 0xff;
  assert.equal(hasValidImageContainer(corrupt, 'image/png'), false);
  const polyglot = Buffer.concat([png, Buffer.from('MZ executable payload')]);
  assert.equal(hasValidImageContainer(polyglot, 'image/png'), false);
  png.fill(0);
  corrupt.fill(0);
  polyglot.fill(0);
});

test('rejects malformed, oversized-dimension and decompression-bomb PNGs', () => {
  assert.equal(hasValidImageContainer(Buffer.from('iVBORw0KGgo=', 'base64'), 'image/png'), false);
  const png = createSyntheticMrzPng();
  const oversized = Buffer.from(png);
  oversized.writeUInt32BE(0xffffffff, 16);
  assert.equal(hasValidImageContainer(oversized, 'image/png'), false);
  png.fill(0);
  oversized.fill(0);
});

test('accepts complete bounded JPEG and rejects truncated or appended data', () => {
  const rendered = spawnSync('convert', ['-size', '8x8', 'xc:white', '-quality', '80', 'jpeg:-'], {
    encoding: null, maxBuffer: 1024 * 1024,
  });
  assert.equal(rendered.status, 0, 'ImageMagick JPEG fixture renderer must succeed');
  const jpeg = rendered.stdout;
  assert.equal(hasValidImageContainer(jpeg, 'image/jpeg'), true);
  assert.equal(hasValidImageContainer(jpeg.subarray(0, jpeg.length - 2), 'image/jpeg'), false);
  assert.equal(hasValidImageContainer(Buffer.concat([jpeg, Buffer.from('trailing')]), 'image/jpeg'), false);
  jpeg.fill(0);
});

test('accepts progressive multi-scan JPEG and rejects a malformed later scan marker', () => {
  const rendered = spawnSync('convert', [
    '-size', '16x16', 'gradient:white-black', '-interlace', 'Plane', '-quality', '80', 'jpeg:-',
  ], { encoding: null, maxBuffer: 1024 * 1024 });
  assert.equal(rendered.status, 0, 'ImageMagick progressive JPEG fixture renderer must succeed');
  const progressive = rendered.stdout;
  const scanMarkers = [];
  for (let offset = 0; offset + 1 < progressive.length; offset += 1) {
    if (progressive[offset] === 0xff && progressive[offset + 1] === 0xda) scanMarkers.push(offset);
  }
  assert.ok(scanMarkers.length > 1, 'fixture must contain multiple JPEG scans');
  assert.equal(hasValidImageContainer(progressive, 'image/jpeg'), true);
  const malformed = Buffer.from(progressive);
  malformed.writeUInt16BE(1, scanMarkers[1] + 2);
  assert.equal(hasValidImageContainer(malformed, 'image/jpeg'), false);
  progressive.fill(0);
  malformed.fill(0);
});

test('does not accept image bytes under a different media type', () => {
  const png = createSyntheticMrzPng();
  assert.equal(hasValidImageContainer(png, 'image/jpeg'), false);
  assert.equal(hasValidImageContainer(png, 'application/pdf'), false);
  png.fill(0);
});


function pngCrc32(buffer) {
  let crc = 0xffffffff;
  for (const byte of buffer) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit += 1) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function pngChunk(type, payload) {
  const typeBytes = Buffer.from(type, 'ascii');
  const chunk = Buffer.alloc(12 + payload.length);
  chunk.writeUInt32BE(payload.length, 0);
  typeBytes.copy(chunk, 4);
  payload.copy(chunk, 8);
  chunk.writeUInt32BE(pngCrc32(chunk.subarray(4, 8 + payload.length)), 8 + payload.length);
  return chunk;
}

function createFilteredPng(filterTypes) {
  const width = 2;
  const height = filterTypes.length;
  const bytesPerPixel = 3;
  const rowBytes = width * bytesPerPixel;
  const raw = Buffer.alloc(height * (rowBytes + 1));
  const previous = Buffer.alloc(rowBytes);
  for (let row = 0; row < height; row += 1) {
    const pixels = Buffer.from([
      17 + row * 13, 39 + row * 7, 61 + row * 5,
      83 + row * 3, 107 + row * 11, 131 + row * 2,
    ]);
    const filter = filterTypes[row];
    const offset = row * (rowBytes + 1);
    raw[offset] = filter;
    for (let column = 0; column < rowBytes; column += 1) {
      const left = column >= bytesPerPixel ? pixels[column - bytesPerPixel] : 0;
      const above = previous[column];
      const upperLeft = column >= bytesPerPixel ? previous[column - bytesPerPixel] : 0;
      const estimate = left + above - upperLeft;
      const distances = [Math.abs(estimate - left), Math.abs(estimate - above), Math.abs(estimate - upperLeft)];
      const paeth = distances[0] <= distances[1] && distances[0] <= distances[2]
        ? left : distances[1] <= distances[2] ? above : upperLeft;
      const predictor = filter === 1 ? left : filter === 2 ? above
        : filter === 3 ? Math.floor((left + above) / 2) : filter === 4 ? paeth : 0;
      raw[offset + 1 + column] = (pixels[column] - predictor + 256) & 0xff;
    }
    pixels.copy(previous);
    pixels.fill(0);
  }
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8;
  header[9] = 2;
  const png = Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk('IHDR', header),
    pngChunk('IDAT', deflateSync(raw)),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
  raw.fill(0);
  previous.fill(0);
  header.fill(0);
  return png;
}

function createPngWithChunks(chunks, colorType = 2) {
  const signature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const header = Buffer.alloc(13);
  header.writeUInt32BE(1, 0);
  header.writeUInt32BE(1, 4);
  header[8] = 8;
  header[9] = colorType;
  const palette = Buffer.from([0, 0, 0]);
  const pixelRow = colorType === 3 || colorType === 0 ? Buffer.from([0, 0]) : Buffer.from([0, 0, 0, 0]);
  const pixels = deflateSync(pixelRow);
  pixelRow.fill(0);
  const standard = {
    IHDR: pngChunk('IHDR', header),
    PLTE: pngChunk('PLTE', palette),
    IDAT: pngChunk('IDAT', pixels),
    IEND: pngChunk('IEND', Buffer.alloc(0)),
    tEXt: pngChunk('tEXt', Buffer.from('note\\0fixture')),
  };
  const png = Buffer.concat([signature, ...chunks.map((name) => standard[name])]);
  header.fill(0);
  palette.fill(0);
  pixels.fill(0);
  return png;
}

test('rejects duplicate headers and palettes, split IDAT and illegal palette use', () => {
  const cases = [
    ['duplicate IHDR', ['IHDR', 'IHDR', 'IDAT', 'IEND']],
    ['duplicate PLTE', ['IHDR', 'PLTE', 'PLTE', 'IDAT', 'IEND']],
    ['split IDAT sequence', ['IHDR', 'IDAT', 'tEXt', 'IDAT', 'IEND']],
    ['indexed color without palette', ['IHDR', 'IDAT', 'IEND']],
    ['palette on grayscale', ['IHDR', 'PLTE', 'IDAT', 'IEND']],
  ];
  for (const [label, chunks] of cases) {
    const colorType = label === 'indexed color without palette' ? 3 : label === 'palette on grayscale' ? 0 : 2;
    const png = createPngWithChunks(chunks, colorType);
    assert.equal(hasValidImageContainer(png, 'image/png'), false, label);
    png.fill(0);
  }
});

test('accepts legal PNG ancillary chunks on either side of the IDAT sequence', () => {
  const beforeImageData = createPngWithChunks(['IHDR', 'tEXt', 'IDAT', 'IEND']);
  const afterImageData = createPngWithChunks(['IHDR', 'IDAT', 'tEXt', 'IEND']);
  assert.equal(hasValidImageContainer(beforeImageData, 'image/png'), true);
  assert.equal(hasValidImageContainer(afterImageData, 'image/png'), true);
  beforeImageData.fill(0);
  afterImageData.fill(0);
});

test('reconstructs PNG scanlines using all five filter algorithms', () => {
  const png = createFilteredPng([0, 1, 2, 3, 4]);
  assert.equal(hasValidImageContainer(png, 'image/png'), true);
  png.fill(0);
});

test('rejects PNG scanlines with an out-of-range filter byte', () => {
  const png = createFilteredPng([0, 1, 5, 3, 4]);
  assert.equal(hasValidImageContainer(png, 'image/png'), false);
  png.fill(0);
});

function createIndexedPng(pixelIndex, bitDepth = 1, paletteEntries = 1) {
  const width = 9;
  const signature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(1, 4);
  header[8] = bitDepth;
  header[9] = 3;
  const palette = Buffer.alloc(paletteEntries * 3);
  const rowBytes = Math.ceil(width * bitDepth / 8);
  const raw = Buffer.alloc(rowBytes + 1);
  const bitOffset = (width - 1) * bitDepth;
  const byteOffset = 1 + (bitOffset >> 3);
  const shift = 8 - bitDepth - (bitOffset & 7);
  raw[byteOffset] = (pixelIndex & ((1 << bitDepth) - 1)) << shift;
  const compressed = deflateSync(raw);
  const png = Buffer.concat([
    signature,
    pngChunk('IHDR', header),
    pngChunk('PLTE', palette),
    pngChunk('IDAT', compressed),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
  header.fill(0);
  palette.fill(0);
  raw.fill(0);
  compressed.fill(0);
  return png;
}

test('rejects indexed PNG pixels outside PLTE for every supported packed bit depth', () => {
  for (const bitDepth of [1, 2, 4, 8]) {
    const valid = createIndexedPng(0, bitDepth);
    const invalid = createIndexedPng(1, bitDepth);
    assert.equal(hasValidImageContainer(valid, 'image/png'), true, `valid ${bitDepth}-bit palette index`);
    assert.equal(hasValidImageContainer(invalid, 'image/png'), false, `out-of-range ${bitDepth}-bit palette index`);
    valid.fill(0);
    invalid.fill(0);
  }
});

test('enforces the indexed PNG palette-size limit for each packed bit depth', () => {
  for (const bitDepth of [1, 2, 4, 8]) {
    const maximum = 2 ** bitDepth;
    const valid = createIndexedPng(0, bitDepth, maximum);
    const oversized = createIndexedPng(0, bitDepth, maximum + 1);
    assert.equal(hasValidImageContainer(valid, 'image/png'), true, `maximum ${maximum}-entry palette at ${bitDepth} bits`);
    assert.equal(hasValidImageContainer(oversized, 'image/png'), false, `oversized palette at ${bitDepth} bits`);
    valid.fill(0);
    oversized.fill(0);
  }
});

test('image container parsers remain total under deterministic malformed-input mutations', () => {
  const png = createSyntheticMrzPng();
  const rendered = spawnSync('convert', ['-size', '8x8', 'xc:white', '-quality', '80', 'jpeg:-'], {
    encoding: null, maxBuffer: 1024 * 1024,
  });
  assert.equal(rendered.status, 0);
  const jpeg = rendered.stdout;
  let state = 0x5eed1234;
  const next = limit => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state % limit;
  };
  try {
    for (let index = 0; index < 128; index += 1) {
      const mutatedPng = Buffer.from(png);
      const mutatedJpeg = Buffer.from(jpeg);
      mutatedPng[next(mutatedPng.length)] ^= 1 << next(8);
      mutatedJpeg[next(mutatedJpeg.length)] ^= 1 << next(8);
      assert.doesNotThrow(() => {
        assert.equal(typeof hasValidImageContainer(mutatedPng, 'image/png'), 'boolean');
        assert.equal(typeof hasValidImageContainer(mutatedJpeg, 'image/jpeg'), 'boolean');
      });
      mutatedPng.fill(0);
      mutatedJpeg.fill(0);
    }
  } finally {
    png.fill(0);
    jpeg.fill(0);
  }
});
