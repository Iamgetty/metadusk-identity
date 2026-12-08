import { readFileSync } from 'node:fs';
import { hasValidImageContainer } from './evidence-format-validation.js';

function hasRequiredProcessLimits(): boolean {
  try {
    const limits = readFileSync('/proc/self/limits', 'utf8');
    return [
      /^Max cpu time\s+2\s+2\s+seconds\s*$/m,
      /^Max file size\s+0\s+0\s+bytes\s*$/m,
      /^Max open files\s+64\s+64\s+files\s*$/m,
      /^Max core file size\s+0\s+0\s+bytes\s*$/m,
    ].every((pattern) => pattern.test(limits));
  } catch {
    return false;
  }
}

if (!hasRequiredProcessLimits()) process.exit(1);

const MAX_INPUT_BYTES = 14 * 1024 * 1024;
const MAX_EVIDENCE_BYTES = 5 * 1024 * 1024;
const MAX_PDF_PAGES = 20;
const MAX_PDF_OPERATORS = 100_000;
const MAX_PDF_TEXT_ITEMS = 10_000;
const chunks: Buffer[] = [];
let total = 0;
let ended = false;
let failed = false;

function clearInputChunks(): void {
  for (const chunk of chunks) chunk.fill(0);
  chunks.length = 0;
}

function finish(valid: boolean): void {
  clearInputChunks();
  process.stdout.write(valid ? '1' : '0', () => process.exit(0));
}

function hasEntries(value: unknown): boolean {
  if (!value) return false;
  if (value instanceof Map || value instanceof Set) return value.size > 0;
  if (Array.isArray(value)) return value.length > 0;
  return typeof value === 'object' && Object.keys(value).length > 0;
}

/**
 * PDF.js performs structural parsing in this disposable process. JavaScript
 * actions, attachments and interactive form fields are rejected. Page operator
 * and text extraction are bounded; the parent imposes the 3s deadline while
 * this child is limited to a 128MiB V8 heap.
 */
async function validatePdf(bytes: Buffer): Promise<boolean> {
  if (bytes.length < 16 || bytes.subarray(0, 5).toString('ascii') !== '%PDF-') return false;
  // PDF readers may ignore arbitrary bytes after %%EOF. Reject that ambiguity
  // so a valid document cannot carry a second trailing payload/polyglot.
  const eofMarker = Buffer.from('%%EOF', 'ascii');
  const eofOffset = bytes.lastIndexOf(eofMarker);
  if (eofOffset < 0) return false;

  // PDF.js deliberately attempts recovery when startxref is invalid. Evidence
  // intake rejects that ambiguity instead: the final pointer must resolve to
  // a classic xref table or a declared xref-stream object.
  const startXrefMarker = Buffer.from('startxref', 'ascii');
  const startXrefOffset = bytes.lastIndexOf(startXrefMarker);
  if (startXrefOffset < 0 || startXrefOffset >= eofOffset) return false;
  let cursor = startXrefOffset + startXrefMarker.length;
  const isWhitespace = (value: number): boolean =>
    value === 0x00 || value === 0x09 || value === 0x0a ||
    value === 0x0c || value === 0x0d || value === 0x20;
  while (cursor < eofOffset && isWhitespace(bytes[cursor]!)) cursor += 1;
  const digitsStart = cursor;
  while (cursor < eofOffset && bytes[cursor]! >= 0x30 && bytes[cursor]! <= 0x39) cursor += 1;
  if (cursor === digitsStart) return false;
  const xrefOffset = Number(bytes.toString('ascii', digitsStart, cursor));
  if (!Number.isSafeInteger(xrefOffset) || xrefOffset < 0 || xrefOffset >= eofOffset) return false;
  while (cursor < eofOffset && isWhitespace(bytes[cursor]!)) cursor += 1;
  if (cursor >= eofOffset) return false;
  const xrefPrefix = bytes.subarray(xrefOffset, Math.min(xrefOffset + 16_384, eofOffset)).toString('latin1');
  const classicXref = /^xref(?:\s|$)/.test(xrefPrefix);
  const xrefStream = /^\d+\s+\d+\s+obj\b/.test(xrefPrefix) &&
    /\/Type\s*\/XRef\b/.test(xrefPrefix);
  if (!classicXref && !xrefStream) return false;
  for (const byte of bytes.subarray(eofOffset + eofMarker.length)) {
    if (![0x00, 0x09, 0x0a, 0x0c, 0x0d, 0x20].includes(byte)) return false;
  }
  const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs');
  let task: ReturnType<typeof getDocument> | undefined;
  let pdfData: Uint8Array | undefined;
  let workerData: Uint8Array | undefined;
  try {
    pdfData = new Uint8Array(bytes);
    // PDF.js may transfer its input typed array to the worker and detach it.
    // Keep a separate mutable copy so the parent-side copy can still be wiped.
    workerData = pdfData.slice();
    task = getDocument({
      data: workerData,
      useSystemFonts: false,
      disableFontFace: true,
      enableXfa: true,
      stopAtErrors: true,
      maxImageSize: 1_000_000,
      verbosity: 0,
    });
    const document = await task.promise;
    // XFA is an active, XML-backed form format. Ask PDF.js to parse it so
    // both pure-XFA and hybrid AcroForm/XFA documents are detectable.
    if (document.isPureXfa || document.allXfaHtml !== null) return false;
    if (document.numPages < 1 || document.numPages > MAX_PDF_PAGES) return false;

    const [actions, attachments, fields, openAction] = await Promise.all([
      document.getJSActions(),
      document.getAttachments(),
      document.getFieldObjects(),
      document.getOpenAction(),
    ]);
    if (hasEntries(actions) || hasEntries(attachments) || hasEntries(fields) || hasEntries(openAction)) return false;

    let totalOperators = 0;
    let totalTextItems = 0;
    for (let pageNumber = 1; pageNumber <= document.numPages; pageNumber += 1) {
      const page = await document.getPage(pageNumber);
      try {
        const operators = await page.getOperatorList();
        totalOperators += operators.fnArray.length;
        if (totalOperators > MAX_PDF_OPERATORS) return false;
        const text = await page.getTextContent();
        totalTextItems += text.items.length;
        if (totalTextItems > MAX_PDF_TEXT_ITEMS) return false;
      } finally {
        page.cleanup();
      }
    }
    return true;
  } catch {
    return false;
  } finally {
    if (task) {
      try { await task.destroy(); } catch { /* best-effort worker teardown */ }
    }
    try { workerData?.fill(0); } catch { /* PDF.js may have transferred and detached this buffer. */ }
    pdfData?.fill(0);
  }
}

/** Drop parsed evidence string references; JS strings themselves cannot be zeroized. */
function clearParsedEvidence(value: unknown): void {
  if (!Array.isArray(value)) return;
  for (const item of value) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
    const evidence = item as { mediaType?: unknown; data?: unknown };
    if (typeof evidence.data === 'string') evidence.data = '';
    if (typeof evidence.mediaType === 'string') evidence.mediaType = '';
  }
}

async function validateEvidence(parsed: unknown): Promise<boolean> {
  if (!Array.isArray(parsed) || parsed.length < 1 || parsed.length > 4) return false;
  for (const item of parsed) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) return false;
    const evidence = item as { mediaType?: unknown; data?: unknown };
    if (typeof evidence.mediaType !== 'string' || typeof evidence.data !== 'string' ||
        evidence.data.length > Math.ceil(MAX_EVIDENCE_BYTES / 3) * 4 ||
        !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(evidence.data)) return false;
    const bytes = Buffer.from(evidence.data, 'base64');
    try {
      // Node's Base64 decoder accepts non-zero unused padding bits. Require
      // one canonical representation so equivalent evidence cannot acquire
      // different encoded identities across gateways and customer systems.
      if (bytes.length < 1 || bytes.length > MAX_EVIDENCE_BYTES ||
          bytes.toString('base64') !== evidence.data) return false;
      if (evidence.mediaType === 'image/jpeg') {
        // Reject malformed JPEG containers before loading the heavier WASM decoder.
        // The parser child is one-shot and CPU-bounded, so avoid importing a codec
        // for inputs that the deterministic structural preflight already rejects.
        if (!hasValidImageContainer(bytes, evidence.mediaType)) return false;
        const { decodeJpegPixels } = await import('./jpeg-decoder.js');
        if (!await decodeJpegPixels(bytes)) return false;
      } else if (evidence.mediaType === 'image/png') {
        if (!hasValidImageContainer(bytes, evidence.mediaType)) return false;
      } else if (evidence.mediaType === 'application/pdf') {
        if (!await validatePdf(bytes)) return false;
      } else {
        return false;
      }
    } finally {
      bytes.fill(0);
    }
  }
  return true;
}

process.stdin.on('data', (chunk: Buffer) => {
  if (failed) {
    chunk.fill(0);
    return;
  }
  total += chunk.length;
  if (total > MAX_INPUT_BYTES) {
    failed = true;
    chunk.fill(0);
    process.stdin.destroy();
    return;
  }
  // Retain only an owned copy and overwrite the stream-delivered chunk.
  chunks.push(Buffer.from(chunk));
  chunk.fill(0);
});

process.stdin.on('end', async () => {
  ended = true;
  let input: Buffer | undefined;
  let parsed: unknown;
  let valid = false;
  try {
    input = Buffer.concat(chunks, total);
    parsed = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(input)) as unknown;
    valid = await validateEvidence(parsed);
  } catch {
    valid = false;
  } finally {
    clearParsedEvidence(parsed);
    input?.fill(0);
    finish(valid);
  }
});

process.stdin.on('error', () => {
  failed = true;
  clearInputChunks();
  process.exit(1);
});
process.stdin.on('close', () => {
  if (!ended && failed) {
    clearInputChunks();
    process.exit(1);
  }
});
