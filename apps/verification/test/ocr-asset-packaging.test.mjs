import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, mkdir, readFile, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const script = fileURLToPath(new URL('../scripts/package-tesseract-assets.mjs', import.meta.url));
const digest = value => createHash('sha256').update(value).digest('hex');

test('packages the complete local Tesseract 7 bundle and pins its manifest digest', async () => {
  const root = await mkdtemp(join(tmpdir(), 'metadusk-ocr-package-'));
  const core = join(root, 'node_modules', 'tesseract.js-core');
  const workerPackage = join(root, 'node_modules', 'tesseract.js');
  const workerNode = join(workerPackage, 'src', 'worker-script', 'node');
  const languageDir = join(root, 'input');
  const output = join(root, 'runtime');
  const worker = join(workerNode, 'index.js');
  const language = join(languageDir, 'eng.traineddata.gz');
  const coreAssets = {
    'tesseract-core.wasm.js': 'core-js',
    'tesseract-core.wasm': 'core-wasm',
    'tesseract-core-simd.wasm.js': 'simd-js',
    'tesseract-core-simd.wasm': 'simd-wasm',
    'tesseract-core-lstm.wasm.js': 'lstm-js',
    'tesseract-core-lstm.wasm': 'lstm-wasm',
    'tesseract-core-simd-lstm.wasm.js': 'simd-lstm-js',
    'tesseract-core-simd-lstm.wasm': 'simd-lstm-wasm',
    'tesseract-core-relaxedsimd.wasm.js': 'relaxedsimd-js',
    'tesseract-core-relaxedsimd.wasm': 'relaxedsimd-wasm',
  };
  const languageContents = 'synthetic-language-data';
  try {
    await Promise.all([mkdir(core, { recursive: true }), mkdir(workerNode, { recursive: true }), mkdir(languageDir)]);
    await Promise.all([
      writeFile(join(core, 'package.json'), JSON.stringify({ name: 'tesseract.js-core', version: '7.0.0' })),
      writeFile(join(workerPackage, 'package.json'), JSON.stringify({ name: 'tesseract.js', version: '7.0.0' })),
      writeFile(worker, 'synthetic-node-worker'),
      writeFile(language, languageContents),
      ...Object.entries(coreAssets).map(([name, value]) => writeFile(join(core, name), value)),
    ]);
    const env = {
      ...process.env,
      METADUSK_TESSERACT_CORE_SOURCE: core,
            METADUSK_TESSERACT_ENG_SOURCE: language,
      METADUSK_TESSERACT_ASSET_OUTPUT: output,
      METADUSK_TESSERACT_ENG_SHA256: digest(languageContents),
    };
    const result = spawnSync(process.execPath, [script], { cwd: root, env, encoding: 'utf8' });
    assert.equal(result.status, 0, result.stderr);
    const manifestPath = join(output, 'runtime-assets.json');
    const manifestBytes = await readFile(manifestPath);
    const manifest = JSON.parse(manifestBytes.toString('utf8'));
    assert.equal(manifest.version, 1);
    assert.match(result.stdout, new RegExp(digest(manifestBytes)));
    assert.equal(manifest.nodeWorkerPath, worker);
    assert.equal(manifest.nodeWorkerSha256, digest('synthetic-node-worker'));
    assert.equal(manifest.files['worker.min.js'], undefined);
    assert.equal(await readFile(join(manifest.langPath, 'eng.traineddata.gz'), 'utf8'), languageContents);
    for (const [name, value] of Object.entries(coreAssets)) {
      assert.equal(await readFile(join(manifest.corePath, name), 'utf8'), value);
      assert.ok(manifest.files[`core/${name}`]);
    }

    await writeFile(language, 'tampered-language-data');
    const rejected = spawnSync(process.execPath, [script], { env, encoding: 'utf8' });
    assert.notEqual(rejected.status, 0);
    assert.match(rejected.stderr, /reviewed English-data SHA-256/);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
