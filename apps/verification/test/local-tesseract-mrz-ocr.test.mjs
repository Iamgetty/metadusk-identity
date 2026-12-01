import test from 'node:test';
import assert from 'node:assert/strict';
import { createIsolatedLocalTesseractMrzExtractor, createLocalTesseractMrzExtractor, createLocalTesseractTd3PassportStages, verifyLocalTesseractRuntimeAssets } from '../dist/local-tesseract-mrz-ocr.js';
import { createHash } from 'node:crypto';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createSyntheticMrzPng } from './synthetic-mrz-png.mjs';

const mrz = [
  'P<UTOERIKSSON<<ANNA<MARIA<<<<<<<<<<<<<<<<<<<',
  'L898902C36UTO7408122F1204159ZE184226B<<<<<10',
].join('\n');
const jpeg = (width = 256, height = 256) => Buffer.from([
  0xff, 0xd8, 0xff, 0xc0, 0x00, 0x11, 0x08,
  (height >> 8) & 0xff, height & 0xff,
  (width >> 8) & 0xff, width & 0xff,
  0x03, 0x01, 0x11, 0x00, 0x02, 0x11, 0x00, 0x03, 0x11, 0x00,
  0xff, 0xda, 0x00, 0x08, 0x01, 0x01, 0x00, 0x00, 0x3f, 0x00, 0x00,
  0xff, 0xd9,
]);
const coreFiles = [
  'tesseract-core.wasm.js', 'tesseract-core-simd.wasm.js',
  'tesseract-core-lstm.wasm.js', 'tesseract-core-simd-lstm.wasm.js',
];
const digest = value => createHash('sha256').update(value).digest('hex');
const runtimeAssets = {
  manifestPath: '/opt/metadusk/tesseract/runtime-assets.json',
  manifestSha256: 'a'.repeat(64),
};
const request = (mediaType = 'image/jpeg', image = jpeg()) => ({
  kind: 'government_id', countryCode: 'NG',
  subject: { reference: 'synthetic', type: 'individual' },
  consent: { captured: true, capturedAt: '2026-11-29T00:00:00Z', noticeVersion: 'test' },
  evidence: [{ type: 'government_id_front', mediaType, data: image.toString('base64') }],
});

test('local OCR returns only bounded two-line TD3-shaped text and always terminates its worker', async () => {
  let terminated = false;
  let receivedBuffer;
  let parameters;
  let recognitionOptions;
  const extractor = createLocalTesseractMrzExtractor(async () => ({
    setParameters: async value => { parameters = value; },
    recognize: async (image, options) => {
      receivedBuffer = image;
      recognitionOptions = options;
      return { data: { text: mrz } };
    },
    terminate: async () => { terminated = true; },
  }));
  assert.equal(await extractor(request()), mrz);
  assert.equal(parameters.tessedit_char_whitelist, 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789<');
  assert.deepEqual(recognitionOptions.rectangle, { left: 0, top: 153, width: 256, height: 103 });
  assert.equal(terminated, true);
  assert.ok(receivedBuffer.every(byte => byte === 0));
});

test('rejects PDF input before creating an OCR worker', async () => {
  let created = false;
  const extractor = createLocalTesseractMrzExtractor(async () => {
    created = true;
    throw new Error('must not create worker');
  });
  assert.equal(await extractor(request('application/pdf')), null);
  assert.equal(created, false);
});

test('accepts structurally valid PNG ancillary chunks and rejects damaged chunk CRC before OCR', async () => {
  const validPng = createSyntheticMrzPng('baseline');
  let created = 0;
  const mrzOutput = [
    'P<UTOERIKSSON<<ANNA<MARIA<<<<<<<<<<<<<<<<<<<',
    'L898902C36UTO7408122F1204159ZE184226B<<<<<10',
  ].join('\n');
  const extractor = createLocalTesseractMrzExtractor(async () => {
    created += 1;
    return {
      recognize: async () => ({ data: { text: mrzOutput } }),
      terminate: async () => undefined,
    };
  });
  assert.equal(await extractor(request('image/png', validPng)), mrzOutput);
  assert.equal(created, 1);

  const corruptPng = Buffer.from(validPng);
  const idatType = corruptPng.indexOf(Buffer.from('IDAT'));
  assert.ok(idatType >= 4);
  const chunkLength = corruptPng.readUInt32BE(idatType - 4);
  const crcOffset = idatType + 4 + chunkLength;
  corruptPng[crcOffset] ^= 0xff;
  let corruptCreated = false;
  const rejectingExtractor = createLocalTesseractMrzExtractor(async () => {
    corruptCreated = true;
    throw new Error('CRC-invalid PNG must not reach OCR');
  });
  assert.equal(await rejectingExtractor(request('image/png', corruptPng)), null);
  assert.equal(corruptCreated, false);
  validPng.fill(0);
  corruptPng.fill(0);
});

test('rejects JPEGs without a complete scan and PNGs without chunk termination before OCR', async () => {
  let created = 0;
  const extractor = createLocalTesseractMrzExtractor(async () => {
    created += 1;
    throw new Error('worker should not be created');
  });
  const incompleteJpeg = Buffer.from([0xff, 0xd8, 0xff, 0xc0, 0x00, 0x11, 0x08, 0x00, 0x10, 0x00, 0x10, 0x03, 0x01, 0x11, 0x00, 0x02, 0x11, 0x00, 0x03, 0x11, 0x00, 0xff, 0xd9]);
  const incompletePng = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52, 0x00, 0x00, 0x00, 0x10, 0x00, 0x00, 0x00, 0x10]);
  assert.equal(await extractor(request('image/jpeg', incompleteJpeg)), null);
  assert.equal(await extractor(request('image/png', incompletePng)), null);
  assert.equal(created, 0);
});

test('rejects malformed or oversized image dimensions before creating a worker', async () => {
  let created = false;
  const extractor = createLocalTesseractMrzExtractor(async () => {
    created = true;
    throw new Error('must not create worker');
  });
  assert.equal(await extractor(request('image/jpeg', jpeg(5000, 256))), null);
  assert.equal(await extractor(request('image/jpeg', jpeg(0, 256))), null);
  const invalidFrameComponents = jpeg();
  invalidFrameComponents[11] = 4;
  assert.equal(await extractor(request('image/jpeg', invalidFrameComponents)), null);
  assert.equal(await extractor(request('image/jpeg', Buffer.from([0xff, 0xd8, 0xff, 0x00]))), null);
  assert.equal(created, false);
});

test('rejects oversized and non-MRZ OCR output and terminates worker', async () => {
  let terminated = 0;
  const extractor = createLocalTesseractMrzExtractor(async () => ({
    recognize: async () => ({ data: { text: 'X'.repeat(257) } }),
    terminate: async () => { terminated += 1; },
  }));
  assert.equal(await extractor(request()), null);
  assert.equal(terminated, 1);
});


test('composes the local MRZ stage only with all three distinct remaining engines', () => {
  const stage = key => ({ key, run: async () => ({ outcome: 'inconclusive', reasonCodes: ['SOURCE_UNAVAILABLE'] }) });
  const stages = createLocalTesseractTd3PassportStages([
    stage('document_authenticity'), stage('face_match'), stage('liveness'),
  ], runtimeAssets);
  assert.equal(stages[0].engineId, 'tesseract.js');
  assert.equal(stages[0].engineVersion, '7.0.0');
  assert.deepEqual(stages.map(item => item.key), [
    'document_detection', 'document_authenticity', 'face_match', 'liveness',
  ]);
  assert.throws(() => createLocalTesseractTd3PassportStages([
    stage('document_authenticity'), stage('face_match'),
  ], runtimeAssets), /Three distinct/);
  assert.throws(() => createLocalTesseractTd3PassportStages([
    stage('document_authenticity'), stage('face_match'), stage('face_match'),
  ], runtimeAssets), /Three distinct/);
});


test('deadline covers worker startup and terminates a worker that arrives late', async () => {
  let terminated = false;
  const extractor = createLocalTesseractMrzExtractor(async () => {
    await new Promise(resolve => setTimeout(resolve, 25));
    return {
      recognize: async () => ({ data: { text: mrz } }),
      terminate: async () => { terminated = true; },
    };
  }, { timeoutMs: 5 });
  assert.equal(await extractor(request()), null);
  await new Promise(resolve => setTimeout(resolve, 35));
  assert.equal(terminated, true);
});

test('deadline terminates a worker while recognition is still running', async () => {
  let terminated = false;
  const extractor = createLocalTesseractMrzExtractor(async () => ({
    recognize: async () => new Promise(() => {}),
    terminate: async () => { terminated = true; },
  }), { timeoutMs: 5 });
  assert.equal(await extractor(request()), null);
  assert.equal(terminated, true);
});

test('rejects timeout settings that exceed the production ceiling', () => {
  assert.throws(() => createLocalTesseractMrzExtractor(async () => {
    throw new Error('not called');
  }, { timeoutMs: 10_001 }), /between 1 and 10000/);
});


test('does not start recognition after the deadline expires during worker configuration', async () => {
  let terminated = false;
  let recognitionStarted = false;
  const extractor = createLocalTesseractMrzExtractor(async () => ({
    setParameters: async () => new Promise(resolve => setTimeout(resolve, 25)),
    recognize: async () => {
      recognitionStarted = true;
      return { data: { text: mrz } };
    },
    terminate: async () => {
      await new Promise(resolve => setTimeout(resolve, 10));
      terminated = true;
    },
  }), { timeoutMs: 5 });
  assert.equal(await extractor(request()), null);
  assert.equal(recognitionStarted, false);
  assert.equal(terminated, true);
});


test('rejects oversized base64 input before decoding or creating a worker', async () => {
  let created = false;
  const extractor = createLocalTesseractMrzExtractor(async () => {
    created = true;
    throw new Error('worker must not be created');
  });
  const oversized = request();
  oversized.evidence[0].data = 'A'.repeat(4 * Math.ceil((5 * 1024 * 1024) / 3) + 4);
  assert.equal(await extractor(oversized), null);
  assert.equal(created, false);
});


test('built-in OCR factory requires a local manifest path and pinned digest', () => {
  assert.throws(() => createLocalTesseractMrzExtractor(), /manifest path/);
  assert.throws(() => createLocalTesseractMrzExtractor(undefined, {
    runtimeAssets: { manifestPath: 'https://example.invalid/runtime-assets.json', manifestSha256: 'a'.repeat(64) },
  }), /manifest path/);
  assert.throws(() => createLocalTesseractMrzExtractor(undefined, {
    runtimeAssets: { manifestPath: '/opt/runtime-assets.json', manifestSha256: 'not-a-digest' },
  }), /manifest path/);
});

test('verifies the pinned manifest and every file in the full local core bundle', async () => {
  const root = await mkdtemp(join(tmpdir(), 'metadusk-ocr-assets-'));
  const corePath = join(root, 'core');
  const langPath = join(root, 'lang');
  const nodeWorkerPath = join(root, 'node-worker.js');
  const manifestPath = join(root, 'runtime-assets.json');
  await Promise.all([mkdir(corePath), mkdir(langPath)]);
  const contents = new Map([
    [nodeWorkerPath, 'synthetic-node-worker'],
    [join(langPath, 'eng.traineddata.gz'), 'synthetic-language-data'],
    ...coreFiles.map((name, index) => [join(corePath, name), `synthetic-core-${index}`]),
  ]);
  try {
    for (const [file, value] of contents) await writeFile(file, value);
    const files = {
      'lang/eng.traineddata.gz': digest(contents.get(join(langPath, 'eng.traineddata.gz'))),
      ...Object.fromEntries(coreFiles.map(name => [
        `core/${name}`, digest(contents.get(join(corePath, name))),
      ])),
    };
    const manifestBytes = Buffer.from(JSON.stringify({ version: 1, corePath, langPath, nodeWorkerPath, nodeWorkerSha256: digest(contents.get(nodeWorkerPath)), files }));
    await writeFile(manifestPath, manifestBytes);
    const assets = { manifestPath, manifestSha256: digest(manifestBytes) };
    assert.deepEqual(await verifyLocalTesseractRuntimeAssets(assets), { corePath, langPath, nodeWorkerPath });

    await writeFile(join(corePath, coreFiles[0]), 'tampered-core');
    await assert.rejects(() => verifyLocalTesseractRuntimeAssets(assets), /integrity verification/);
    await writeFile(manifestPath, Buffer.from(JSON.stringify({ version: 1, corePath, langPath, nodeWorkerPath, nodeWorkerSha256: digest(contents.get(nodeWorkerPath)), files })));
    await assert.rejects(
      () => verifyLocalTesseractRuntimeAssets({ ...assets, manifestSha256: '0'.repeat(64) }),
      /integrity verification/,
    );
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('caller cancellation terminates the in-process OCR worker immediately', async () => {
  let terminated = false;
  const controller = new AbortController();
  const extractor = createLocalTesseractMrzExtractor(async () => ({
    recognize: async () => new Promise(() => {}),
    terminate: async () => { terminated = true; },
  }));
  const pending = extractor(request(), controller.signal);
  await new Promise(resolve => setImmediate(resolve));
  controller.abort();
  await assert.rejects(pending, error => error.name === 'OperationAbortedError');
  assert.equal(terminated, true);
});

test('pre-aborted isolated OCR requests never spawn a child process', async () => {
  const controller = new AbortController();
  controller.abort();
  const extractor = createIsolatedLocalTesseractMrzExtractor({
    manifestPath: '/tmp/not-used-runtime-assets.json',
    manifestSha256: 'a'.repeat(64),
  });
  await assert.rejects(() => extractor(request(), controller.signal), error => error.name === 'OperationAbortedError');
});
