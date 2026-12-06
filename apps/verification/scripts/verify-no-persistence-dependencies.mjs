import { readFileSync, readdirSync, lstatSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const sourceRoot = join(root, 'src');
const forbidden = /^(?:pg|postgres|postgresql|@prisma\\/client|prisma|mysql|mysql2|mariadb|mongodb|mongoose|sqlite3|better-sqlite3|@libsql\\/client|libsql|redis|ioredis|knex|sequelize|typeorm|drizzle-orm|kysely)$/;
const importPattern = /(?:\\bfrom\\s*|\\bimport\\s*\\(|\\brequire\\s*\\()\\s*['"]([^'"]+)['"]/g;

function walk(directory) {
  const files = [];
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name);
    const metadata = lstatSync(path);
    if (metadata.isSymbolicLink()) throw new Error('MTS source tree must not contain symbolic links.');
    if (entry.isDirectory()) files.push(...walk(path));
    else if (entry.isFile() && /\\.(?:[cm]?js|tsx?)$/.test(entry.name)) files.push(path);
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
if (manifest.dependencies !== undefined && (typeof manifest.dependencies !== 'object' || Array.isArray(manifest.dependencies))) {
  throw new Error('MTS dependency manifest is invalid.');
}
if (lock.packages?.['']?.dependencies && JSON.stringify(lock.packages[''].dependencies) !== JSON.stringify(manifest.dependencies ?? {})) {
  throw new Error('MTS package manifest and lockfile dependency sets differ.');
}
const dependencies = Object.keys(manifest.dependencies ?? {});
const forbiddenDependencies = dependencies.filter(name => forbidden.test(name) || name === 'node:sqlite');
if (forbiddenDependencies.length) {
  throw new Error('MTS must remain database-free; forbidden runtime dependency: ' + forbiddenDependencies.join(', '));
}

const violations = [];
for (const file of walk(sourceRoot)) {
  const source = readFileSync(file, 'utf8');
  for (const match of source.matchAll(importPattern)) {
    const name = packageName(match[1]);
    if (forbidden.test(name) || name === 'node:sqlite') {
      violations.push(relative(root, file) + ' imports ' + name);
    }
  }
}
if (violations.length) {
  throw new Error('MTS must remain database-driver-free:\\n' + violations.join('\\n'));
}
process.stdout.write('MTS no-persistence boundary passed: no database drivers, ORM or database client dependencies/imports.\\n');
