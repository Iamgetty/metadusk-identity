import { readFileSync, readdirSync, lstatSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { findPersistenceApiViolations } from './no-persistence-source-rules.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const sourceRoot = join(root, 'src');
const forbidden = /^(?:pg|postgres|postgresql|@prisma\\/client|prisma|mysql|mysql2|mariadb|mongodb|mongoose|sqlite3|better-sqlite3|@libsql\\/client|libsql|redis|ioredis|knex|sequelize|typeorm|drizzle-orm|kysely)$/;
const importPattern = /(?:\\bfrom\\s*|\\bimport\\s*(?:\\(\\s*)?|\\brequire\\s*\\()\\s*['"]([^'"]+)['"]/g;
const dynamicLoaderPattern = /\\b(?:import|require)\\s*\\(\\s*(?!['"])([^)]{1,256})\\)/g;
const createRequirePattern = /\\bcreateRequire\\s*\\(/g;

function walk(directory) {
  const files = [];
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name);
    const metadata = lstatSync(path);
    if (metadata.isSymbolicLink()) throw new Error('MTS source tree must not contain symbolic links.');
    if (entry.isDirectory()) files.push(...walk(path));
    else if (metadata.isFile() && /\\.(?:[cm]?js|tsx?)$/.test(entry.name)) files.push(path);
  }
  return files;
}

function packageName(specifier) {
  if (specifier.startsWith('node:sqlite')) return 'node:sqlite';
  if (specifier.startsWith('@')) return specifier.split('/').slice(0, 2).join('/');
  return specifier.split('/')[0];
}

const manifest = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
const lock = JSON.parse(readFileSync(join(root, 'package-lock.json'), 'utf8'));
for (const group of ['dependencies', 'devDependencies', 'optionalDependencies']) {
  const declared = manifest[group] ?? {};
  const locked = lock.packages?.['']?.[group] ?? {};
  if (JSON.stringify(Object.keys(declared).sort()) !== JSON.stringify(Object.keys(locked).sort())) {
    throw new Error('MTS package manifest and lockfile ' + group + ' sets differ.');
  }
  const blocked = Object.keys(declared).filter(name => forbidden.test(name) || name === 'node:sqlite');
  if (blocked.length) throw new Error('MTS must remain database-free; forbidden ' + group + ': ' + blocked.join(', '));
}
const lockedDriverPackages = [];
for (const packagePath of Object.keys(lock.packages ?? {})) {
  const marker = 'node_modules/';
  const index = packagePath.lastIndexOf(marker);
  if (index < 0) continue;
  const name = packageName(packagePath.slice(index + marker.length));
  if (forbidden.test(name) || name === 'node:sqlite') lockedDriverPackages.push(packagePath);
}
if (lockedDriverPackages.length) {
  throw new Error('MTS lockfile contains database drivers or clients: ' + lockedDriverPackages.join(', '));
}

const violations = [];
for (const file of walk(sourceRoot)) {
  const source = readFileSync(file, 'utf8');
  const relativePath = relative(root, file);
  for (const match of source.matchAll(importPattern)) {
    const name = packageName(match[1]);
    if (forbidden.test(name) || name === 'node:sqlite') violations.push(relativePath + ' imports ' + name);
  }
  for (const _match of source.matchAll(dynamicLoaderPattern)) {
    violations.push(relativePath + ' uses a non-literal dynamic module loader');
  }
  if (createRequirePattern.test(source)) violations.push(relativePath + ' uses createRequire, which bypasses static dependency inspection');
  violations.push(...findPersistenceApiViolations(source, relativePath));
}
if (violations.length) throw new Error('MTS must remain stateless and database-driver-free:\\n' + violations.join('\\n'));
process.stdout.write('MTS no-persistence boundary passed: no database clients or persistent write APIs detected; parser socket exception is narrowly scoped.\\n');
