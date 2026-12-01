import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { readdir, readFile } from 'node:fs/promises';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const repositoryRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const sourceRoots = [
  'apps/verification/src',
  'packages/verification-sdk/src',
  'packages/verification-cli/bin',
];
const couplingPattern = /(?:TradeMate-main\/apps\/(?:api|web)|exchange-feed|@trademate\/|trademate_(?:auth|db)|TradeMate(?:Database|Auth))/i;
const forbiddenPackagePath = /(?:^|\/)(?:\.env(?:\..*)?|\.git|node_modules|test|tests|fixtures|coverage)(?:\/|$)|\.(?:pem|key|p12|pfx|log)$/i;

async function walk(directory) {
  const files = [];
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name);
    if (entry.isSymbolicLink()) throw new Error('Symbolic links are not allowed in standalone source inputs.');
    if (entry.isDirectory()) files.push(...await walk(path));
    else if (entry.isFile() && /\.(?:ts|js|mjs|json)$/.test(entry.name)) files.push(path);
  }
  return files;
}

async function assertWorkflowActionPins() {
  const workflowRoot = join(repositoryRoot, '.github/workflows');
  for (const entry of await readdir(workflowRoot, { withFileTypes: true })) {
    if (!entry.isFile() || !/\\.ya?ml$/i.test(entry.name)) continue;
    const source = await readFile(join(workflowRoot, entry.name), 'utf8');
    for (const [index, line] of source.split('\\n').entries()) {
      const match = /^\\s*uses:\\s*([^\\s#]+)\\s*$/.exec(line);
      if (!match) continue;
      const reference = match[1];
      if (reference.startsWith('./.github/workflows/')) continue;
      if (reference.startsWith('docker://')) {
        if (!/@sha256:[a-f0-9]{64}$/i.test(reference)) {
          throw new Error(`Unpinned container action in ${entry.name}:${index + 1}`);
        }
        continue;
      }
      const separator = reference.lastIndexOf('@');
      if (separator < 1 || !/^[a-f0-9]{40}$/i.test(reference.slice(separator + 1))) {
        throw new Error(`GitHub Action is not pinned to a full commit SHA in ${entry.name}:${index + 1}`);
      }
    }
  }
}

async function assertNoTradeMateCoupling() {
  for (const root of sourceRoots) {
    for (const file of await walk(join(repositoryRoot, root))) {
      const content = await readFile(file, 'utf8');
      if (couplingPattern.test(content)) {
        throw new Error(`Standalone source has a TradeMate-specific dependency: ${relative(repositoryRoot, file)}`);
      }
    }
  }
}

function validatePackage(relativePath, expectedName, requiredFiles, allowedPath) {
  const directory = join(repositoryRoot, relativePath);
  const manifest = JSON.parse(execFileSync('node', ['-e',
    "process.stdout.write(require('node:fs').readFileSync('package.json','utf8'))",
  ], { cwd: directory, encoding: 'utf8' }));
  const lock = JSON.parse(readFileSync(join(directory, 'package-lock.json'), 'utf8'));
  const lockRoot = lock.packages?.[''];
  if (lock.lockfileVersion !== 3 || lock.name !== expectedName || lock.version !== manifest.version ||
      lockRoot?.name !== expectedName || lockRoot?.version !== manifest.version) {
    throw new Error(`Missing or inconsistent npm lockfile: ${expectedName}`);
  }
  for (const [path, dependency] of Object.entries(lock.packages)) {
    if (!path.startsWith('node_modules/')) continue;
    if (!dependency || typeof dependency !== 'object' ||
        (dependency.resolved && !dependency.resolved.startsWith('https://registry.npmjs.org/')) ||
        (dependency.integrity && !/^sha(?:256|384|512)-/.test(dependency.integrity))) {
      throw new Error(`Unpinned or untrusted package-lock entry: ${expectedName}/${path}`);
    }
  }
  if (manifest.name !== expectedName || manifest.private !== true || manifest.license !== 'UNLICENSED' ||
      !/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(manifest.version) ||
      manifest.publishConfig || !Array.isArray(manifest.files)) {
    throw new Error(`Unsafe or incomplete package metadata: ${expectedName}`);
  }
  const output = execFileSync('npm', ['pack', '--dry-run', '--json', '--ignore-scripts=false'], {
    cwd: directory,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, NPM_CONFIG_AUDIT: 'false', NPM_CONFIG_FUND: 'false', NPM_CONFIG_UPDATE_NOTIFIER: 'false' },
  });
  const result = JSON.parse(output)[0];
  if (!result || result.name !== expectedName || result.version !== manifest.version || !Array.isArray(result.files)) {
    throw new Error(`npm pack dry-run returned an unexpected manifest: ${expectedName}`);
  }
  const paths = result.files.map(file => file.path);
  for (const path of paths) {
    if (forbiddenPackagePath.test(path) || !allowedPath(path)) {
      throw new Error(`Unexpected file in ${expectedName} package archive: ${path}`);
    }
  }
  for (const required of requiredFiles) {
    if (!paths.includes(required)) throw new Error(`Required package file is missing: ${expectedName}/${required}`);
  }
}

await assertNoTradeMateCoupling();
await assertWorkflowActionPins();
validatePackage(
  'packages/verification-sdk',
  '@metadusk/identity-sdk',
  ['package.json', 'README.md', 'dist/index.js', 'dist/index.d.ts'],
  path => path === 'package.json' || path === 'README.md' || path.startsWith('dist/'),
);
validatePackage(
  'packages/verification-cli',
  '@metadusk/identity-cli',
  ['package.json', 'README.md', 'bin/verification.mjs', 'catalog/products.json'],
  path => path === 'package.json' || path === 'README.md' || path.startsWith('bin/') || path.startsWith('catalog/'),
);
process.stdout.write('Standalone source boundary and non-publishing SDK/CLI package checks passed.\n');
