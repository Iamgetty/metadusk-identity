import test from 'node:test';
import { createServer } from 'node:net';
import { chmodSync, mkdtempSync, readFileSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import assert from 'node:assert/strict';
import {
  validateEvidenceInIsolatedProcess,
  EvidenceParserUnavailableError,
} from '../dist/evidence-validation-process.js';
import { OperationAbortedError } from '../dist/operation-timeout.js';
import { createSyntheticMrzPng } from './synthetic-mrz-png.mjs';
import { createSyntheticPdf } from './synthetic-pdf.mjs';

const validPng = createSyntheticMrzPng().toString('base64');
const validPdf = createSyntheticPdf().toString('base64');
function makeNonCanonicalBase64(value) {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  const padding = value.endsWith('==') ? 2 : value.endsWith('=') ? 1 : 0;
  if (!padding) return null;
  const position = value.length - padding - 1;
  const original = alphabet.indexOf(value[position]);
  const lowBits = padding === 2 ? 0x0f : 0x03;
  const replacement = (original & ~lowBits) | ((original + 1) & lowBits);
  return value.slice(0, position) + alphabet[replacement] + value.slice(position + 1);
}



test('uses the isolated Unix-socket parser when configured', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'metadusk-parser-'));
  const socketPath = join(directory, 'parser.sock');
  const server = createServer(socket => {
    const chunks = [];
    socket.on('data', chunk => chunks.push(Buffer.from(chunk)));
    socket.once('end', () => {
      const payload = Buffer.concat(chunks);
      try {
        const parsed = JSON.parse(payload.toString('utf8'));
        const validEnvelope = Array.isArray(parsed) && parsed.length === 1 &&
          Object.keys(parsed[0]).sort().join(',') === 'data,mediaType' &&
          parsed[0].mediaType === 'image/png' && typeof parsed[0].data === 'string';
        socket.end(validEnvelope ? '1' : '0');
      } finally {
        payload.fill(0);
        for (const chunk of chunks) chunk.fill(0);
      }
    });
  });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(socketPath, () => { chmodSync(socketPath, 0o600); resolve(); });
  });

  const previousSocket = process.env.METADUSK_PARSER_SOCKET;
  const previousNodeEnv = process.env.NODE_ENV;
  const previousInline = process.env.METADUSK_PARSER_ALLOW_INLINE_CHILD;
  process.env.METADUSK_PARSER_SOCKET = socketPath;
  process.env.NODE_ENV = 'production';
  delete process.env.METADUSK_PARSER_ALLOW_INLINE_CHILD;
  try {
    assert.equal(await validateEvidenceInIsolatedProcess([
      { type: 'selfie', mediaType: 'image/png', data: validPng },
    ]), true);
  } finally {
    if (previousSocket === undefined) delete process.env.METADUSK_PARSER_SOCKET;
    else process.env.METADUSK_PARSER_SOCKET = previousSocket;
    if (previousNodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = previousNodeEnv;
    if (previousInline === undefined) delete process.env.METADUSK_PARSER_ALLOW_INLINE_CHILD;
    else process.env.METADUSK_PARSER_ALLOW_INLINE_CHILD = previousInline;
    await new Promise(resolve => server.close(resolve));
    rmSync(directory, { recursive: true, force: true });
  }
});


test('reconnects successfully after the parser Unix socket is rotated', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'metadusk-parser-socket-rotation-'));
  const socketPath = join(directory, 'parser.sock');
  const previousSocket = process.env.METADUSK_PARSER_SOCKET;
  const previousNodeEnv = process.env.NODE_ENV;
  const previousInline = process.env.METADUSK_PARSER_ALLOW_INLINE_CHILD;
  let server;
  const startServer = async () => {
    const nextServer = createServer(socket => {
      socket.on('data', () => socket.end('1'));
    });
    await new Promise((resolve, reject) => {
      nextServer.once('error', reject);
      nextServer.listen(socketPath, () => {
        chmodSync(socketPath, 0o600);
        resolve();
      });
    });
    return nextServer;
  };
  const stopServer = async current => {
    if (current?.listening) await new Promise(resolve => current.close(resolve));
  };
  try {
    process.env.METADUSK_PARSER_SOCKET = socketPath;
    process.env.NODE_ENV = 'production';
    delete process.env.METADUSK_PARSER_ALLOW_INLINE_CHILD;
    server = await startServer();
    assert.equal(await validateEvidenceInIsolatedProcess([
      { type: 'selfie', mediaType: 'image/png', data: validPng },
    ]), true, 'first parser socket should accept evidence');
    await stopServer(server);
    server = undefined;
    rmSync(socketPath, { force: true });
    server = await startServer();
    assert.equal(await validateEvidenceInIsolatedProcess([
      { type: 'selfie', mediaType: 'image/png', data: validPng },
    ]), true, 'new parser socket at the rotated path should accept evidence');
  } finally {
    await stopServer(server);
    if (previousSocket === undefined) delete process.env.METADUSK_PARSER_SOCKET;
    else process.env.METADUSK_PARSER_SOCKET = previousSocket;
    if (previousNodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = previousNodeEnv;
    if (previousInline === undefined) delete process.env.METADUSK_PARSER_ALLOW_INLINE_CHILD;
    else process.env.METADUSK_PARSER_ALLOW_INLINE_CHILD = previousInline;
    rmSync(directory, { recursive: true, force: true });
  }
});

test('enforces the parser socket deadline and releases local capacity', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'metadusk-parser-timeout-'));
  const socketPath = join(directory, 'parser.sock');
  const server = createServer(socket => {
    socket.on('data', () => {});
  });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(socketPath, () => { chmodSync(socketPath, 0o600); resolve(); });
  });
  const previousSocket = process.env.METADUSK_PARSER_SOCKET;
  const previousNodeEnv = process.env.NODE_ENV;
  const previousInline = process.env.METADUSK_PARSER_ALLOW_INLINE_CHILD;
  process.env.METADUSK_PARSER_SOCKET = socketPath;
  process.env.NODE_ENV = 'production';
  delete process.env.METADUSK_PARSER_ALLOW_INLINE_CHILD;
  try {
    await assert.rejects(
      validateEvidenceInIsolatedProcess([
        { type: 'selfie', mediaType: 'image/png', data: validPng },
      ], undefined, 20),
      EvidenceParserUnavailableError,
    );
  } finally {
    if (previousSocket === undefined) delete process.env.METADUSK_PARSER_SOCKET;
    else process.env.METADUSK_PARSER_SOCKET = previousSocket;
    if (previousNodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = previousNodeEnv;
    if (previousInline === undefined) delete process.env.METADUSK_PARSER_ALLOW_INLINE_CHILD;
    else process.env.METADUSK_PARSER_ALLOW_INLINE_CHILD = previousInline;
    await new Promise(resolve => server.close(resolve));
    rmSync(directory, { recursive: true, force: true });
  }
});

test('rejects oversized parser socket responses', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'metadusk-parser-output-limit-'));
  const socketPath = join(directory, 'parser.sock');
  const server = createServer(socket => {
    socket.on('data', () => socket.end('123456789'));
  });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(socketPath, () => { chmodSync(socketPath, 0o600); resolve(); });
  });
  const previousSocket = process.env.METADUSK_PARSER_SOCKET;
  const previousNodeEnv = process.env.NODE_ENV;
  try {
    process.env.METADUSK_PARSER_SOCKET = socketPath;
    process.env.NODE_ENV = 'production';
    await assert.rejects(
      validateEvidenceInIsolatedProcess([
        { type: 'selfie', mediaType: 'image/png', data: validPng },
      ]),
      EvidenceParserUnavailableError,
    );
  } finally {
    if (previousSocket === undefined) delete process.env.METADUSK_PARSER_SOCKET;
    else process.env.METADUSK_PARSER_SOCKET = previousSocket;
    if (previousNodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = previousNodeEnv;
    await new Promise(resolve => server.close(resolve));
    rmSync(directory, { recursive: true, force: true });
  }
});

test('rejects malformed parser socket responses', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'metadusk-parser-output-invalid-'));
  const socketPath = join(directory, 'parser.sock');
  const server = createServer(socket => {
    socket.on('data', () => socket.end('x'));
  });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(socketPath, () => { chmodSync(socketPath, 0o600); resolve(); });
  });
  const previousSocket = process.env.METADUSK_PARSER_SOCKET;
  const previousNodeEnv = process.env.NODE_ENV;
  try {
    process.env.METADUSK_PARSER_SOCKET = socketPath;
    process.env.NODE_ENV = 'production';
    await assert.rejects(
      validateEvidenceInIsolatedProcess([
        { type: 'selfie', mediaType: 'image/png', data: validPng },
      ]),
      EvidenceParserUnavailableError,
    );
  } finally {
    if (previousSocket === undefined) delete process.env.METADUSK_PARSER_SOCKET;
    else process.env.METADUSK_PARSER_SOCKET = previousSocket;
    if (previousNodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = previousNodeEnv;
    await new Promise(resolve => server.close(resolve));
    rmSync(directory, { recursive: true, force: true });
  }
});

test('fails closed in production when the isolated parser socket is not configured', async () => {
  const previousSocket = process.env.METADUSK_PARSER_SOCKET;
  const previousNodeEnv = process.env.NODE_ENV;
  const previousInline = process.env.METADUSK_PARSER_ALLOW_INLINE_CHILD;
  delete process.env.METADUSK_PARSER_SOCKET;
  process.env.NODE_ENV = 'production';
  delete process.env.METADUSK_PARSER_ALLOW_INLINE_CHILD;
  try {
    await assert.rejects(
      validateEvidenceInIsolatedProcess([
        { type: 'selfie', mediaType: 'image/png', data: validPng },
      ]),
      EvidenceParserUnavailableError,
    );
  } finally {
    if (previousSocket === undefined) delete process.env.METADUSK_PARSER_SOCKET;
    else process.env.METADUSK_PARSER_SOCKET = previousSocket;
    if (previousNodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = previousNodeEnv;
    if (previousInline === undefined) delete process.env.METADUSK_PARSER_ALLOW_INLINE_CHILD;
    else process.env.METADUSK_PARSER_ALLOW_INLINE_CHILD = previousInline;
  }
});

test('does not allow the inline-child override to bypass the production parser socket requirement', async () => {
  const previousSocket = process.env.METADUSK_PARSER_SOCKET;
  const previousNodeEnv = process.env.NODE_ENV;
  const previousInline = process.env.METADUSK_PARSER_ALLOW_INLINE_CHILD;
  delete process.env.METADUSK_PARSER_SOCKET;
  process.env.NODE_ENV = 'production';
  process.env.METADUSK_PARSER_ALLOW_INLINE_CHILD = 'true';
  try {
    await assert.rejects(
      validateEvidenceInIsolatedProcess([
        { type: 'selfie', mediaType: 'image/png', data: validPng },
      ]),
      EvidenceParserUnavailableError,
    );
  } finally {
    if (previousSocket === undefined) delete process.env.METADUSK_PARSER_SOCKET;
    else process.env.METADUSK_PARSER_SOCKET = previousSocket;
    if (previousNodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = previousNodeEnv;
    if (previousInline === undefined) delete process.env.METADUSK_PARSER_ALLOW_INLINE_CHILD;
    else process.env.METADUSK_PARSER_ALLOW_INLINE_CHILD = previousInline;
  }
});


test('validates PNG containers in a disposable child process', async () => {
  const valid = await validateEvidenceInIsolatedProcess([
    { type: 'selfie', mediaType: 'image/png', data: validPng },
  ]);
  assert.equal(valid, true);

  const truncated = await validateEvidenceInIsolatedProcess([
    { type: 'selfie', mediaType: 'image/png', data: validPng.slice(0, -8) },
  ]);
  assert.equal(truncated, false);
});

test('rejects non-canonical Base64 evidence even when it decodes to the same bytes', async () => {
  const canonical = Buffer.from('x').toString('base64');
  const nonCanonical = makeNonCanonicalBase64(canonical);
  assert.ok(nonCanonical, 'the one-byte fixture must exercise Base64 padding bits');
  assert.notEqual(Buffer.from(nonCanonical, 'base64').toString('base64'), nonCanonical);
  assert.equal(await validateEvidenceInIsolatedProcess([
    { type: 'selfie', mediaType: 'image/png', data: nonCanonical },
  ]), false);
});

test('rejects oversized parser IPC before spawning and preserves parser capacity', async () => {
  const oversized = Array.from({ length: 4 }, () => ({
    mediaType: 'image/png',
    data: 'A'.repeat(4 * 1024 * 1024),
  }));
  assert.equal(await validateEvidenceInIsolatedProcess(oversized), false);
  assert.equal(await validateEvidenceInIsolatedProcess([
    { type: 'selfie', mediaType: 'image/png', data: validPng },
  ]), true);
});

test('rejects pre-aborted parser requests without starting work', async () => {
  const controller = new AbortController();
  controller.abort();
  await assert.rejects(
    validateEvidenceInIsolatedProcess([
      { type: 'selfie', mediaType: 'image/png', data: validPng },
    ], controller.signal),
    OperationAbortedError,
  );
});

test('kills a parser child that exceeds its hard deadline', async () => {
  await assert.rejects(
    validateEvidenceInIsolatedProcess([
      { type: 'selfie', mediaType: 'image/png', data: validPng },
    ], undefined, 1),
    EvidenceParserUnavailableError,
  );
});

test('bounds simultaneous parser child processes instead of queuing unbounded work', async () => {
  const request = [{ type: 'selfie', mediaType: 'image/png', data: validPng }];
  const results = await Promise.allSettled([
    validateEvidenceInIsolatedProcess(request),
    validateEvidenceInIsolatedProcess(request),
    validateEvidenceInIsolatedProcess(request),
  ]);
  assert.equal(results.filter(result => result.status === 'fulfilled').length, 2);
  const rejected = results.find(result => result.status === 'rejected');
  assert.equal(rejected.reason instanceof EvidenceParserUnavailableError, true);
});


test('does not release parser capacity until aborted child processes have exited', async () => {
  const request = [{ type: 'selfie', mediaType: 'image/png', data: validPng }];
  const firstController = new AbortController();
  const secondController = new AbortController();
  const first = validateEvidenceInIsolatedProcess(request, firstController.signal);
  const second = validateEvidenceInIsolatedProcess(request, secondController.signal);

  firstController.abort();
  secondController.abort();

  await assert.rejects(
    validateEvidenceInIsolatedProcess(request),
    EvidenceParserUnavailableError,
  );
  await Promise.allSettled([first, second]);

  assert.equal(await validateEvidenceInIsolatedProcess(request), true);
});

test('rejects PDF documents containing executable open actions', async () => {
  const activeContent = createSyntheticPdf({
    catalogExtra: ' /OpenAction << /S /JavaScript /JS (app.alert) >>',
  });
  try {
    const valid = await validateEvidenceInIsolatedProcess([
      { type: 'government_id_front', mediaType: 'application/pdf', data: activeContent.toString('base64') },
    ]);
    assert.equal(valid, false);
  } finally {
    activeContent.fill(0);
  }
});

test('rejects PDF additional JavaScript action dictionaries', async () => {
  const activeAction = createSyntheticPdf({
    catalogExtra: ' /AA << /WC << /S /JavaScript /JS (app.alert) >> >>',
  });
  try {
    assert.equal(await validateEvidenceInIsolatedProcess([
      { type: 'government_id_front', mediaType: 'application/pdf', data: activeAction.toString('base64') },
    ]), false, 'additional JavaScript actions must be rejected');
  } finally {
    activeAction.fill(0);
  }
});

test('rejects interactive PDF form fields', async () => {
  const interactiveForm = createSyntheticPdf({
    catalogExtra: ' /AcroForm << /Fields [5 0 R] /NeedAppearances true /DA (/Helv 12 Tf 0 g) >>',
    pageExtra: ' /Annots [5 0 R]',
    extraObjects: ['5 0 obj\n<< /Type /Annot /Subtype /Widget /FT /Tx /T (synthetic-field) /Rect [10 10 100 30] /P 3 0 R /V (synthetic-value) >>\nendobj\n'],
  });
  try {
    assert.equal(await validateEvidenceInIsolatedProcess([
      { type: 'government_id_front', mediaType: 'application/pdf', data: interactiveForm.toString('base64') },
    ]), false, 'interactive form fields must be rejected');
  } finally {
    interactiveForm.fill(0);
  }
});

test('keeps PDF.js XFA processing explicitly disabled', () => {
  const parserSource = readFileSync(new URL('../src/evidence-validation-child.ts', import.meta.url), 'utf8');
  assert.match(parserSource, /\benableXfa:\s*false\b/);
  assert.doesNotMatch(parserSource, /\benableXfa:\s*true\b/);
});

test('rejects PDF embedded-file attachments', async () => {
  const attachment = createSyntheticPdf({
    catalogExtra: ' /Names << /EmbeddedFiles << /Names [(payload.bin) 5 0 R] >> >>',
    extraObjects: [
      '5 0 obj\n<< /Type /Filespec /F (payload.bin) /EF << /F 6 0 R >> >>\nendobj\n',
      '6 0 obj\n<< /Type /EmbeddedFile /Length 4 >>\nstream\nDATA\nendstream\nendobj\n',
    ],
  });
  try {
    assert.equal(await validateEvidenceInIsolatedProcess([
      { type: 'government_id_front', mediaType: 'application/pdf', data: attachment.toString('base64') },
    ]), false);
  } finally {
    attachment.fill(0);
  }
});

test('rejects PDF files with an out-of-range cross-reference offset', async () => {
  const valid = createSyntheticPdf();
  const malformed = Buffer.from(
    valid.toString('binary').replace(/startxref\n\d+\n/, 'startxref\n9999999999\n'),
    'binary',
  );
  valid.fill(0);
  assert.notEqual(malformed.length, 0);
  try {
    assert.equal(await validateEvidenceInIsolatedProcess([
      { type: 'government_id_front', mediaType: 'application/pdf', data: malformed.toString('base64') },
    ]), false);
  } finally {
    malformed.fill(0);
  }
});

test('rejects PDF files whose final EOF marker is truncated', async () => {
  const valid = createSyntheticPdf();
  const truncated = valid.subarray(0, valid.length - 3);
  try {
    assert.equal(await validateEvidenceInIsolatedProcess([
      { type: 'government_id_front', mediaType: 'application/pdf', data: truncated.toString('base64') },
    ]), false);
  } finally {
    valid.fill(0);
  }
});

test('rejects arbitrary trailing payload after the PDF end marker', async () => {
  const polyglot = Buffer.concat([createSyntheticPdf(), Buffer.from('MZ executable payload')]);
  try {
    assert.equal(await validateEvidenceInIsolatedProcess([
      { type: 'government_id_front', mediaType: 'application/pdf', data: polyglot.toString('base64') },
    ]), false);
  } finally {
    polyglot.fill(0);
  }
});

test('rejects PDF documents above the page-count ceiling', async () => {
  const tooManyPages = createSyntheticPdf({ pageCount: 21 });
  try {
    assert.equal(await validateEvidenceInIsolatedProcess([
      { type: 'government_id_front', mediaType: 'application/pdf', data: tooManyPages.toString('base64') },
    ]), false);
  } finally {
    tooManyPages.fill(0);
  }
});

test('does not block the API event loop while a container is parsed', async () => {
  let eventLoopContinued = false;
  const parsing = validateEvidenceInIsolatedProcess([
    { type: 'selfie', mediaType: 'image/png', data: validPng },
  ]);
  await new Promise(resolve => setImmediate(() => {
    eventLoopContinued = true;
    resolve();
  }));
  assert.equal(eventLoopContinued, true);
  assert.equal(await parsing, true);
});

test('fully parses bounded PDF documents in the disposable child process', async () => {
  const valid = await validateEvidenceInIsolatedProcess([
    { type: 'government_id_front', mediaType: 'application/pdf', data: validPdf },
  ]);
  assert.equal(valid, true);

  const malformedPdf = Buffer.from('%PDF-1.4\nnot a PDF document').toString('base64');
  const rejected = await validateEvidenceInIsolatedProcess([
    { type: 'government_id_front', mediaType: 'application/pdf', data: malformedPdf },
  ]);
  assert.equal(rejected, false);
});

test('rejects PDF documents that exceed the operator budget', async () => {
  const excessiveOperators = createSyntheticPdf({ contentStream: 'q Q '.repeat(50_001) });
  try {
    assert.equal(await validateEvidenceInIsolatedProcess([
      { type: 'government_id_front', mediaType: 'application/pdf', data: excessiveOperators.toString('base64') },
    ]), false, 'operator count above the parser ceiling must be rejected');
  } finally {
    excessiveOperators.fill(0);
  }
});

test('rejects PDF documents that exceed the extracted text-item budget', async () => {
  const excessiveText = createSyntheticPdf({
    pageResources: '/Font << /F1 5 0 R >>',
    contentStream: 'BT /F1 12 Tf (x) Tj ET '.repeat(10_001),
    extraObjects: [
      '5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n',
    ],
  });
  try {
    assert.equal(await validateEvidenceInIsolatedProcess([
      { type: 'government_id_front', mediaType: 'application/pdf', data: excessiveText.toString('base64') },
    ]), false, 'text item count above the parser ceiling must be rejected');
  } finally {
    excessiveText.fill(0);
  }
});

test('fails closed on recursively nested PDF Form XObjects', async () => {
  const formStream = 'q /Loop Do Q';
  const recursiveForm = `5 0 obj\n<< /Type /XObject /Subtype /Form /BBox [0 0 1 1] /Resources << /XObject << /Loop 5 0 R >> >> /Length ${Buffer.byteLength(formStream)} >>\nstream\n${formStream}\nendstream\nendobj\n`;
  const pathological = createSyntheticPdf({
    pageResources: '/XObject << /Loop 5 0 R >>',
    contentStream: 'q /Loop Do Q',
    extraObjects: [recursiveForm],
  });
  let accepted = false;
  try {
    try {
      accepted = await validateEvidenceInIsolatedProcess([
        { type: 'government_id_front', mediaType: 'application/pdf', data: pathological.toString('base64') },
      ]);
    } catch (error) {
      assert.ok(error instanceof EvidenceParserUnavailableError, 'parser failure must be the fail-closed error');
    }
    assert.equal(accepted, false, 'recursive Form XObject graphs must not be accepted');
  } finally {
    pathological.fill(0);
  }
});

test('keeps the isolated PDF parser total under a seeded synthetic mutation corpus', async () => {
  const seed = 0x4d545334;
  const mutationCount = 16;
  let state = seed;
  const next = (limit) => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state % limit;
  };
  const baseline = createSyntheticPdf();
  try {
    for (let index = 0; index < mutationCount; index += 1) {
      const mutated = Buffer.from(baseline);
      const offset = 5 + next(mutated.length - 5);
      mutated[offset] ^= 1 << next(8);
      try {
        const accepted = await validateEvidenceInIsolatedProcess([
          { type: 'government_id_front', mediaType: 'application/pdf', data: mutated.toString('base64') },
        ]);
        assert.equal(typeof accepted, 'boolean', `seed 0x${seed.toString(16)}, mutation ${index}`);
      } finally {
        mutated.fill(0);
      }
    }
  } finally {
    baseline.fill(0);
  }
});

test('rejects parser sockets with unsafe permissions or symlink paths', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'metadusk-parser-socket-trust-'));
  const socketPath = join(directory, 'parser.sock');
  const symlinkPath = join(directory, 'parser-link.sock');
  const server = createServer(socket => {
    socket.on('data', () => socket.end('1'));
  });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(socketPath, resolve);
  });
  const previousSocket = process.env.METADUSK_PARSER_SOCKET;
  const previousNodeEnv = process.env.NODE_ENV;
  try {
    process.env.NODE_ENV = 'production';
    chmodSync(socketPath, 0o644);
    process.env.METADUSK_PARSER_SOCKET = socketPath;
    await assert.rejects(
      validateEvidenceInIsolatedProcess([{ type: 'selfie', mediaType: 'image/png', data: validPng }]),
      EvidenceParserUnavailableError,
    );
    chmodSync(socketPath, 0o600);
    symlinkSync(socketPath, symlinkPath);
    process.env.METADUSK_PARSER_SOCKET = symlinkPath;
    await assert.rejects(
      validateEvidenceInIsolatedProcess([{ type: 'selfie', mediaType: 'image/png', data: validPng }]),
      EvidenceParserUnavailableError,
    );
    chmodSync(directory, 0o777);
    process.env.METADUSK_PARSER_SOCKET = socketPath;
    await assert.rejects(
      validateEvidenceInIsolatedProcess([{ type: 'selfie', mediaType: 'image/png', data: validPng }]),
      EvidenceParserUnavailableError,
    );
  } finally {
    if (previousSocket === undefined) delete process.env.METADUSK_PARSER_SOCKET;
    else process.env.METADUSK_PARSER_SOCKET = previousSocket;
    if (previousNodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = previousNodeEnv;
    await new Promise(resolve => server.close(resolve));
    rmSync(directory, { recursive: true, force: true });
  }
});
