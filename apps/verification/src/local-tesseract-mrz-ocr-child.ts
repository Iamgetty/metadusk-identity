
import { createLocalTesseractMrzExtractor, type LocalOcrRuntimeAssets } from './local-tesseract-mrz-ocr.js';

const MAX_INPUT_BYTES = 7 * 1024 * 1024;
const MAX_OUTPUT_TEXT = 256;

async function main(): Promise<void> {
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of process.stdin) {
    const bytes = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    total += bytes.length;
    if (total > MAX_INPUT_BYTES) {
      for (const item of chunks) item.fill(0);
      bytes.fill(0);
      process.stdout.write(JSON.stringify({ text: null }));
      return;
    }
    chunks.push(bytes);
  }
  const input = Buffer.concat(chunks);
  for (const item of chunks) item.fill(0);
  try {
    const parsed = JSON.parse(input.toString('utf8')) as { mediaType?: unknown; data?: unknown };
    if ((parsed.mediaType !== 'image/jpeg' && parsed.mediaType !== 'image/png') ||
        typeof parsed.data !== 'string' || parsed.data.length === 0) {
      process.stdout.write(JSON.stringify({ text: null }));
      return;
    }
    const manifestPath = process.env.METADUSK_OCR_MANIFEST_PATH;
    const manifestSha256 = process.env.METADUSK_OCR_MANIFEST_SHA256;
    if (!manifestPath || !manifestSha256) {
      process.stdout.write(JSON.stringify({ text: null }));
      return;
    }
    const assets: LocalOcrRuntimeAssets = { manifestPath, manifestSha256 };
    let imageData = parsed.data;
    const request = {
      evidence: [{ type: 'government_id_front', mediaType: parsed.mediaType, data: imageData }],
    };
    const extractor = createLocalTesseractMrzExtractor(undefined, { runtimeAssets: assets });
    const text = await extractor(request as never);
    if (request.evidence[0]) request.evidence[0].data = '';
    parsed.data = '';
    imageData = '';
    process.stdout.write(JSON.stringify({ text: typeof text === 'string' && text.length <= MAX_OUTPUT_TEXT ? text : null }));
  } catch {
    process.stdout.write(JSON.stringify({ text: null }));
  } finally {
    input.fill(0);
  }
}

await main();
