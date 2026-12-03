import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import decodeJpeg, { init as initializeJpegDecoder } from '@jsquash/jpeg/decode.js';
import { hasValidImageContainer } from './evidence-format-validation.js';

const decoderWasmPath = fileURLToPath(
  new URL('../node_modules/@jsquash/jpeg/codec/dec/mozjpeg_dec.wasm', import.meta.url),
);
let initialization: Promise<void> | undefined;

/**
 * Decode JPEG pixels only inside the disposable evidence-parser process.
 * The API process must never import this module.
 */
async function initializeDecoder(): Promise<void> {
  if (!initialization) {
    initialization = (async () => {
      const wasmBytes = await readFile(decoderWasmPath);
      try {
        const wasmModule = await WebAssembly.compile(wasmBytes);
        await initializeJpegDecoder(wasmModule);
      } finally {
        wasmBytes.fill(0);
      }
    })();
  }
  await initialization;
}

/**
 * Perform a real MozJPEG decode after the bounded structural preflight.
 * A successful result proves that the compressed scan data is decodable;
 * it does not establish document authenticity or biometric liveness.
 */
export async function decodeJpegPixels(bytes: Buffer): Promise<boolean> {
  if (!Buffer.isBuffer(bytes) || bytes.length < 16 || bytes.length > 5 * 1024 * 1024 ||
      !hasValidImageContainer(bytes, 'image/jpeg')) return false;
  let input: Uint8Array | undefined;
  let decoded: ImageData | undefined;
  try {
    await initializeDecoder();
    input = Uint8Array.from(bytes);
    // Uint8Array.from creates an exact-sized owned ArrayBuffer. Pass that
    // buffer directly so the finally block below wipes the only JS-side copy.
    decoded = await decodeJpeg(input.buffer as ArrayBuffer);
    const pixels = decoded.data;
    const pixelCount = decoded.width * decoded.height;
    return Number.isSafeInteger(pixelCount) &&
      decoded.width > 0 && decoded.height > 0 &&
      pixelCount <= 12_000_000 &&
      pixels.length === pixelCount * 4;
  } catch {
    return false;
  } finally {
    decoded?.data.fill(0);
    input?.fill(0);
  }
}
