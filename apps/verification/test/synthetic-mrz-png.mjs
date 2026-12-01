import { spawnSync } from 'node:child_process';

const lines = [
  'A'.repeat(44),
  '1'.repeat(44),
];

/**
 * Deterministic, non-personal MRZ fixtures. Variants model limited resolution,
 * reduced contrast and mild optical blur; they are not a representative real-ID
 * corpus and must not be used to claim field accuracy or demographic parity.
 */
export function createSyntheticMrzPng(variant = 'baseline') {
  const transforms = {
    baseline: [],
    reduced_resolution: ['-resize', '900x240!'],
    reduced_contrast: ['-brightness-contrast', '0x-15'],
    mild_blur: ['-blur', '0x0.25'],
  };
  if (!Object.hasOwn(transforms, variant)) throw new TypeError('Unsupported synthetic MRZ fixture variant.');
  const result = spawnSync('convert', [
    '-size', '1200x320', 'xc:white',
    '-font', 'DejaVu-Sans-Mono-Bold',
    '-pointsize', '32',
    '-fill', 'black',
    '-annotate', '+50+230', lines[0],
    '-annotate', '+50+282', lines[1],
    '-depth', '8',
    '-type', 'Grayscale',
    ...transforms[variant],
    'png:-',
  ], { encoding: null, maxBuffer: 2 * 1024 * 1024 });

  if (result.error || result.status !== 0 || !Buffer.isBuffer(result.stdout) || result.stdout.length === 0) {
    throw new Error('Could not render the synthetic MRZ fixture with the qualification font.');
  }
  return result.stdout;
}
