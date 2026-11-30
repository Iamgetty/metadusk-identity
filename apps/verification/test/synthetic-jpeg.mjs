import { spawnSync } from 'node:child_process';

/** Deterministic, non-personal JPEG fixture rendered by the CI ImageMagick package. */
export function createSyntheticJpeg() {
  const rendered = spawnSync('convert', ['-size', '8x8', 'xc:white', '-quality', '80', 'jpeg:-'], {
    encoding: null,
    maxBuffer: 1024 * 1024,
  });
  if (rendered.status !== 0 || !Buffer.isBuffer(rendered.stdout) || rendered.stdout.length === 0) {
    throw new Error('Synthetic JPEG fixture renderer must succeed.');
  }
  return Buffer.from(rendered.stdout);
}
