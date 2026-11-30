import { createWorker } from 'tesseract.js';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { readFile, readdir, stat } from 'node:fs/promises';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import type { CreateVerificationRequest } from './contracts.js';
import { createTd3MrzValidationStage, type MrzTextExtractor } from './native-mrz-stage.js';
import type { NativeVerificationStage } from './native-verification-pipeline.js';
import { OperationAbortedError } from './operation-timeout.js';

const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const MAX_BASE64_LENGTH = 4 * Math.ceil(MAX_IMAGE_BYTES / 3);
const MAX_OCR_TEXT_LENGTH = 256;
const OCR_TIMEOUT_MS = 10_000;
const MAX_IMAGE_DIMENSION = 4096;
const MAX_IMAGE_PIXELS = 12_000_000;
const MRZ_WHITELIST = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789<';

/** Narrow worker contract permits deterministic tests without loading WASM or language data. */
export interface LocalOcrWorker {
  setParameters?(parameters: Record<string, string>): Promise<unknown>;
  recognize(image: Buffer, options?: Record<string, unknown>, output?: { text: boolean }): Promise<{ data: { text?: string } }>;
  terminate(): Promise<unknown>;
}

export type LocalOcrWorkerFactory = () => Promise<LocalOcrWorker>;

export interface LocalOcrRuntimeAssets {
  /** Absolute path to the reviewed runtime-assets.json file produced by the asset packager. */
  manifestPath: string;
  /** SHA-256 digest of the exact manifest bytes, pinned in deployment configuration. */
  manifestSha256: string;
}

interface LocalTesseractAssetManifest {
  version: 1;
  corePath: string;
  langPath: string;
  nodeWorkerPath: string;
  nodeWorkerSha256: string;
  files: Record<string, string>;
}

interface VerifiedLocalTesseractRuntimePaths {
  corePath: string;
  langPath: string;
  nodeWorkerPath: string;
}

export interface LocalOcrOptions {
  /** May shorten the production deadline for tests; cannot extend the 10-second ceiling. */
  timeoutMs?: number;
  /** Required when using the built-in Tesseract factory; never defaults to a remote CDN. */
  runtimeAssets?: LocalOcrRuntimeAssets;
}

function isSha256(value: unknown): value is string {
  return typeof value === 'string' && /^[a-f0-9]{64}$/i.test(value);
}

async function sha256File(path: string): Promise<string> {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(path)) hash.update(chunk);
  return hash.digest('hex');
}

async function listRegularFiles(directory: string, prefix = ''): Promise<string[]> {
  const entries = await readdir(directory, { withFileTypes: true });
  const files: string[] = [];
  for (const entry of entries) {
    const relativePath = prefix ? join(prefix, entry.name) : entry.name;
    if (entry.isDirectory()) files.push(...await listRegularFiles(join(directory, entry.name), relativePath));
    else if (entry.isFile()) files.push(relativePath.split(sep).join('/'));
    else throw new Error('Unsupported filesystem entry in Tesseract assets.');
  }
  return files;
}

/**
 * Verifies the deployment-pinned manifest and every packaged runtime file.
 * The manifest digest must be reviewed/pinned independently in deployment config.
 */
export async function verifyLocalTesseractRuntimeAssets(
  assets: LocalOcrRuntimeAssets,
): Promise<VerifiedLocalTesseractRuntimePaths> {
  if (!assets || typeof assets.manifestPath !== 'string' || !isAbsolute(assets.manifestPath) ||
      !isSha256(assets.manifestSha256)) {
    throw new TypeError('An absolute local Tesseract manifest path and pinned SHA-256 digest are required.');
  }
  try {
    const manifestBytes = await readFile(assets.manifestPath);
    const actualManifestDigest = createHash('sha256').update(manifestBytes).digest('hex');
    if (actualManifestDigest.toLowerCase() !== assets.manifestSha256.toLowerCase()) {
      throw new Error('Tesseract manifest digest mismatch.');
    }
    const manifest = JSON.parse(manifestBytes.toString('utf8')) as LocalTesseractAssetManifest;
    const root = dirname(assets.manifestPath);
    const expectedPaths = {
      corePath: join(root, 'core'),
      langPath: join(root, 'lang'),
      nodeWorkerPath: manifest.nodeWorkerPath,
    };
    if (manifest.version !== 1 || manifest.corePath !== expectedPaths.corePath ||
        manifest.langPath !== expectedPaths.langPath || !isAbsolute(manifest.nodeWorkerPath) ||
        !isSha256(manifest.nodeWorkerSha256) || !manifest.files || typeof manifest.files !== 'object' || Array.isArray(manifest.files)) {
      throw new Error('Invalid Tesseract manifest structure.');
    }
    const [coreInfo, langInfo, nodeWorkerInfo] = await Promise.all([
      stat(manifest.corePath), stat(manifest.langPath), stat(manifest.nodeWorkerPath),
    ]);
    if (!coreInfo.isDirectory() || !langInfo.isDirectory() || !nodeWorkerInfo.isFile() ||
        (await sha256File(manifest.nodeWorkerPath)).toLowerCase() !== manifest.nodeWorkerSha256.toLowerCase()) {
      throw new Error('Invalid Tesseract runtime asset layout.');
    }
    const coreFiles = await listRegularFiles(manifest.corePath);
    const expectedFiles = [
      'lang/eng.traineddata.gz',
      ...coreFiles.map(file => `core/${file}`),
    ].sort();
    const manifestFiles = Object.keys(manifest.files).sort();
    if (expectedFiles.length !== manifestFiles.length ||
        expectedFiles.some((file, index) => file !== manifestFiles[index]) ||
        manifestFiles.some(file => !isSha256(manifest.files[file]))) {
      throw new Error('Tesseract manifest file inventory is incomplete or unexpected.');
    }
    for (const file of manifestFiles) {
      const target = resolve(root, file);
      const fromRoot = relative(root, target);
      if (!fromRoot || fromRoot.startsWith('..' + sep) || isAbsolute(fromRoot)) {
        throw new Error('Tesseract manifest contains an unsafe path.');
      }
      const info = await stat(target);
      const expectedDigest = manifest.files[file];
      if (!isSha256(expectedDigest) || !info.isFile() ||
          (await sha256File(target)).toLowerCase() !== expectedDigest.toLowerCase()) {
        throw new Error('Tesseract runtime asset integrity check failed.');
      }
    }
    return expectedPaths;
  } catch {
    throw new Error('Tesseract runtime assets are missing, malformed or failed integrity verification.');
  }
}

const PNG_CRC_TABLE = new Uint32Array(256);
for (let tableIndex = 0; tableIndex < PNG_CRC_TABLE.length; tableIndex += 1) {
  let value = tableIndex;
  for (let bit = 0; bit < 8; bit += 1) {
    value = (value >>> 1) ^ (0xedb88320 & -(value & 1));
  }
  PNG_CRC_TABLE[tableIndex] = value >>> 0;
}

function pngChunkCrc(image: Buffer, offset: number, length: number): number {
  let crc = 0xffffffff;
  for (let index = offset; index < offset + length; index += 1) {
    crc = PNG_CRC_TABLE[(crc ^ image[index]!) & 0xff]! ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function readPngDimensions(image: Buffer): { width: number; height: number } | null {
  if (image.length < 45 || !image.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return null;
  let offset = 8;
  let width = 0;
  let height = 0;
  let colorType = -1;
  let seenHeader = false;
  let seenPalette = false;
  let seenData = false;
  let dataEnded = false;
  let seenEnd = false;
  while (offset + 12 <= image.length) {
    const length = image.readUInt32BE(offset);
    const type = image.subarray(offset + 4, offset + 8).toString('ascii');
    const end = offset + 12 + length;
    if (end > image.length || end < offset || !/^[A-Za-z]{4}$/.test(type) || type[2] !== type[2]?.toUpperCase()) return null;
    const storedCrc = image.readUInt32BE(offset + 8 + length);
    if (pngChunkCrc(image, offset + 4, length + 4) !== storedCrc) return null;
    if (!seenHeader) {
      if (type !== 'IHDR' || length !== 13) return null;
      width = image.readUInt32BE(offset + 8);
      height = image.readUInt32BE(offset + 12);
      const bitDepth = image[offset + 16]!;
      colorType = image[offset + 17]!;
      const validDepths: Readonly<Record<number, readonly number[]>> = {
        0: [1, 2, 4, 8, 16], 2: [8, 16], 3: [1, 2, 4, 8], 4: [8, 16], 6: [8, 16],
      };
      if (width <= 0 || height <= 0 || !validDepths[colorType]?.includes(bitDepth) ||
          image[offset + 18] !== 0 || image[offset + 19] !== 0 || (image[offset + 20] !== 0 && image[offset + 20] !== 1)) return null;
      seenHeader = true;
    } else if (type === 'IHDR') return null;
    if (type === 'PLTE') {
      if (seenPalette || seenData || length < 3 || length > 768 || length % 3 !== 0 || colorType === 0 || colorType === 4) return null;
      seenPalette = true;
    }
    if (type === 'IDAT') {
      if (length === 0 || dataEnded || (colorType === 3 && !seenPalette)) return null;
      seenData = true;
    } else if (seenData && type !== 'IEND') {
      dataEnded = true;
    }
    const critical = type[0] === type[0]?.toUpperCase();
    if (critical && !['IHDR', 'PLTE', 'IDAT', 'IEND'].includes(type)) return null;
    if (type === 'IEND') {
      if (length !== 0 || !seenData) return null;
      seenEnd = true;
      offset = end;
      break;
    }
    offset = end;
  }
  if (!seenEnd || offset !== image.length) return null;
  return { width, height };
}

function readJpegDimensions(image: Buffer): { width: number; height: number } | null {
  if (image.length < 4 || image[0] !== 0xff || image[1] !== 0xd8 ||
      image[image.length - 2] !== 0xff || image[image.length - 1] !== 0xd9) return null;
  let offset = 2;
  let width = 0;
  let height = 0;
  let seenFrame = false;
  let seenScan = false;
  while (offset + 4 <= image.length) {
    if (image[offset] !== 0xff) return null;
    while (offset < image.length && image[offset] === 0xff) offset++;
    if (offset >= image.length) return null;
    const marker = image[offset++]!;
    if (marker === 0xda) {
      if (!seenFrame || offset + 2 > image.length) return null;
      const scanLength = image.readUInt16BE(offset);
      if (scanLength < 8 || offset + scanLength >= image.length - 2) return null;
      const scanComponents = image[offset + 2]!;
      if (scanComponents < 1 || scanComponents > 4 || scanLength !== 6 + 2 * scanComponents) return null;
      seenScan = true;
      break;
    }
    if (marker === 0xd9 || marker === 0x00) return null;
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) continue;
    if (offset + 2 > image.length) return null;
    const segmentLength = image.readUInt16BE(offset);
    if (segmentLength < 2 || offset + segmentLength > image.length - 2) return null;
    const isStartOfFrame = [0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf].includes(marker);
    if (isStartOfFrame) {
      if (seenFrame || segmentLength < 8) return null;
      const precision = image[offset + 2]!;
      height = image.readUInt16BE(offset + 3);
      width = image.readUInt16BE(offset + 5);
      const components = image[offset + 7]!;
      if ((precision !== 8 && precision !== 12) || components < 1 || components > 4 || segmentLength !== 8 + 3 * components ||
          width <= 0 || height <= 0) return null;
      seenFrame = true;
    }
    offset += segmentLength;
  }
  if (!seenScan || width <= 0 || height <= 0) return null;
  return { width, height };
}

function readImageDimensions(image: Buffer, mediaType: string): { width: number; height: number } | null {
  const dimensions = mediaType === 'image/png' ? readPngDimensions(image) : readJpegDimensions(image);
  if (!dimensions || dimensions.width <= 0 || dimensions.height <= 0 || dimensions.width > MAX_IMAGE_DIMENSION || dimensions.height > MAX_IMAGE_DIMENSION ||
      dimensions.width * dimensions.height > MAX_IMAGE_PIXELS) return null;
  return dimensions;
}

/**
 * Creates a per-request, local Tesseract.js MRZ extractor.
 * Evidence is passed as an in-memory Buffer; no evidence path or logger is configured.
 * The built-in factory requires explicit absolute local paths for worker, core and language
 * assets. Remote URLs are rejected, preventing Tesseract's implicit CDN asset downloads.
 * cacheMethod=none disables traineddata disk caching.
 */
export function createLocalTesseractMrzExtractor(
  createWorkerForRequest?: LocalOcrWorkerFactory,
  options: LocalOcrOptions = {},
): MrzTextExtractor {
  const timeoutMs = options.timeoutMs ?? OCR_TIMEOUT_MS;
  const assets = options.runtimeAssets;
  if (!createWorkerForRequest) {
    if (!assets || typeof assets.manifestPath !== 'string' || !isAbsolute(assets.manifestPath) ||
        !isSha256(assets.manifestSha256)) {
      throw new TypeError('A local Tesseract manifest path and pinned SHA-256 digest are required.');
    }
    let verifiedPaths: Promise<VerifiedLocalTesseractRuntimePaths> | undefined;
    createWorkerForRequest = async () => {
      verifiedPaths ??= verifyLocalTesseractRuntimeAssets(assets);
      const paths = await verifiedPaths;
      return createWorker('eng', 1, {
        corePath: paths.corePath,
        langPath: paths.langPath,
        workerPath: paths.nodeWorkerPath,
        cacheMethod: 'none',
        logger: () => undefined,
        errorHandler: () => undefined,
      }) as unknown as LocalOcrWorker;
    };
  }
  if (!Number.isInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > OCR_TIMEOUT_MS) {
    throw new RangeError('OCR timeout must be between 1 and 10000 milliseconds.');
  }
  return async (request: CreateVerificationRequest, signal?: AbortSignal): Promise<string | null> => {
    if (signal?.aborted) throw new OperationAbortedError();
    const evidence = request.evidence.find(item => item.type === 'government_id_front');
    if (!evidence || (evidence.mediaType !== 'image/jpeg' && evidence.mediaType !== 'image/png') ||
        typeof evidence.data !== 'string' || evidence.data.length === 0 ||
        evidence.data.length > MAX_BASE64_LENGTH) return null;
    if (!/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(evidence.data)) return null;

    const image = Buffer.from(evidence.data, 'base64');
    const validSignature = evidence.mediaType === 'image/jpeg'
      ? image.length >= 3 && image[0] === 0xff && image[1] === 0xd8 && image[2] === 0xff
      : image.length >= 8 && image.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
    const dimensions = readImageDimensions(image, evidence.mediaType);
    if (!validSignature || image.length === 0 || image.length > MAX_IMAGE_BYTES || !dimensions) {
      image.fill(0);
      return null;
    }

    let worker: LocalOcrWorker | undefined;
    let timedOut = false;
    let termination: Promise<void> | undefined;
    let rejectAbort: (error: Error) => void = () => undefined;
    const abortPromise = new Promise<never>((_resolve, reject) => { rejectAbort = reject; });
    const onAbort = () => {
      if (timedOut) return;
      timedOut = true;
      void terminateWorker();
      rejectAbort(new OperationAbortedError());
    };
    signal?.addEventListener('abort', onAbort, { once: true });
    const terminateWorker = (): Promise<void> => {
      if (!worker) return Promise.resolve();
      if (!termination) {
        const activeWorker = worker;
        termination = (async () => {
          try { await activeWorker.terminate(); } catch { /* best-effort worker shutdown */ }
        })();
      }
      return termination;
    };
    let timeout: ReturnType<typeof setTimeout> | undefined;
    try {
      const operation = (async () => {
        worker = await createWorkerForRequest();
        if (timedOut) {
          await terminateWorker();
          if (signal?.aborted) throw new OperationAbortedError();
          throw new Error('OCR timeout');
        }
        await worker.setParameters?.({ tessedit_char_whitelist: MRZ_WHITELIST });
        if (timedOut) {
          await terminateWorker();
          if (signal?.aborted) throw new OperationAbortedError();
          throw new Error('OCR timeout');
        }
        const top = Math.floor(dimensions.height * 0.6);
        return worker.recognize(image, {
          rectangle: { left: 0, top, width: dimensions.width, height: dimensions.height - top },
        }, { text: true });
      })();
      const result = await Promise.race([
        operation,
        new Promise<never>((_, reject) => {
          timeout = setTimeout(() => {
            timedOut = true;
            void terminateWorker();
            reject(new Error('OCR timeout'));
          }, timeoutMs);
        }),
        abortPromise,
      ]);
      const text = result?.data?.text;
      if (typeof text !== 'string' || text.length === 0 || text.length > MAX_OCR_TEXT_LENGTH) return null;
      const lines = text.replace(/\r/g, '').split('\n').map(line => line.replace(/\s/g, '').toUpperCase()).filter(Boolean);
      if (lines.length !== 2 || lines.some(line => line.length !== 44 || !/^[A-Z0-9<]+$/.test(line))) return null;
      return lines.join('\n');
    } catch (error) {
      if (error instanceof OperationAbortedError) throw error;
      return null;
    } finally {
      if (timeout) clearTimeout(timeout);
      signal?.removeEventListener('abort', onAbort);
      image.fill(0);
      await terminateWorker();
    }
  };
}


const MAX_CHILD_INPUT_BYTES = 7 * 1024 * 1024;
const MAX_CHILD_OUTPUT_BYTES = 1024;
const OCR_PROCESS_TIMEOUT_MS = 12_000;

/**
 * Runs OCR in a dedicated Node OS process. The child receives only the selected
 * image evidence, not the subject, consent or the rest of the verification request.
 * A hard parent deadline sends SIGKILL; child stdout is strictly bounded and stderr
 * is discarded. The container/cgroup must still enforce the deployment memory/CPU cap.
 */
export function createIsolatedLocalTesseractMrzExtractor(
  runtimeAssets: LocalOcrRuntimeAssets,
  timeoutMs = OCR_PROCESS_TIMEOUT_MS,
): MrzTextExtractor {
  if (!runtimeAssets || !isAbsolute(runtimeAssets.manifestPath) || !isSha256(runtimeAssets.manifestSha256)) {
    throw new TypeError('An absolute pinned local Tesseract manifest is required.');
  }
  if (!Number.isInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > OCR_PROCESS_TIMEOUT_MS) {
    throw new RangeError('OCR process timeout must be between 1 and 12000 milliseconds.');
  }
  const childPath = fileURLToPath(new URL('./local-tesseract-mrz-ocr-child.js', import.meta.url));
  return async (request, signal) => {
    if (signal?.aborted) throw new OperationAbortedError();
    const evidence = request.evidence.find(item => item.type === 'government_id_front');
    if (!evidence || (evidence.mediaType !== 'image/jpeg' && evidence.mediaType !== 'image/png') ||
        typeof evidence.data !== 'string' || evidence.data.length === 0 ||
        evidence.data.length > MAX_BASE64_LENGTH ||
        !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(evidence.data)) return null;
    const payload = Buffer.from(JSON.stringify({ mediaType: evidence.mediaType, data: evidence.data }), 'utf8');
    if (payload.length > MAX_CHILD_INPUT_BYTES) { payload.fill(0); return null; }
    return await new Promise<string | null>((resolveResult, rejectResult) => {
      let settled = false;
      let output = '';
      let outputBytes = 0;
      let deadline: ReturnType<typeof setTimeout> | undefined;
      const child = spawn(process.execPath, ['--max-old-space-size=256', childPath], {
        stdio: ['pipe', 'pipe', 'ignore'],
        windowsHide: true,
        env: {
          PATH: process.env.PATH ?? '',
          NODE_ENV: 'production',
          METADUSK_OCR_MANIFEST_PATH: runtimeAssets.manifestPath,
          METADUSK_OCR_MANIFEST_SHA256: runtimeAssets.manifestSha256,
        },
      });
      const finish = (value: string | null, kill = false, error?: Error) => {
        if (settled) return;
        settled = true;
        if (deadline) clearTimeout(deadline);
        signal?.removeEventListener('abort', onAbort);
        payload.fill(0);
        output = '';
        if (kill && child.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
        if (error) rejectResult(error);
        else resolveResult(value);
      };
      const onAbort = () => finish(null, true, new OperationAbortedError());
      signal?.addEventListener('abort', onAbort, { once: true });
      if (signal?.aborted) { onAbort(); return; }
      deadline = setTimeout(() => finish(null, true), timeoutMs);
      child.stdout.on('data', (chunk: Buffer) => {
        outputBytes += chunk.length;
        if (outputBytes > MAX_CHILD_OUTPUT_BYTES) {
          finish(null, true);
          return;
        }
        output += chunk.toString('utf8');
      });
      child.on('error', () => finish(null, true));
      child.on('close', code => {
        if (code !== 0 || output.length === 0) { finish(null); return; }
        try {
          const parsed = JSON.parse(output) as { text?: unknown };
          finish(typeof parsed.text === 'string' && parsed.text.length <= MAX_OCR_TEXT_LENGTH ? parsed.text : null);
        } catch { finish(null); }
      });
      child.stdin.on('error', () => { payload.fill(0); finish(null, true); });
      child.stdin.end(payload, () => payload.fill(0));
    });
  };
}

/** Production passport stage: bounded structural preflight followed by process-isolated OCR. */
export function createIsolatedLocalTesseractTd3PassportStage(runtimeAssets: LocalOcrRuntimeAssets) {
  const stage = createTd3MrzValidationStage(createIsolatedLocalTesseractMrzExtractor(runtimeAssets));
  return { ...stage, engineId: 'tesseract.js', engineVersion: '7.0.0', artifactSha256: runtimeAssets.manifestSha256.toLowerCase() };
}

/** Ready-to-inject local passport MRZ stage: Tesseract OCR followed by ICAO TD3 checks. */
export function createLocalTesseractTd3PassportStage(runtimeAssets: LocalOcrRuntimeAssets) {
  return createIsolatedLocalTesseractTd3PassportStage(runtimeAssets);
}


/**
 * Builds a complete four-stage pipeline using local passport MRZ processing.
 * The caller must provide independently qualified authenticity, face-match and
 * liveness stages; this helper does not manufacture or simulate those checks.
 */
export function createLocalTesseractTd3PassportStages(
  additionalStages: readonly NativeVerificationStage[],
  runtimeAssets: LocalOcrRuntimeAssets,
): readonly NativeVerificationStage[] {
  const expected = ['document_authenticity', 'face_match', 'liveness'] as const;
  if (additionalStages.length !== expected.length ||
      new Set(additionalStages.map(stage => stage.key)).size !== expected.length ||
      expected.some(key => !additionalStages.some(stage => stage.key === key))) {
    throw new TypeError('Three distinct document-authenticity, face-match and liveness stages are required.');
  }
  return [createLocalTesseractTd3PassportStage(runtimeAssets), ...additionalStages];
}
