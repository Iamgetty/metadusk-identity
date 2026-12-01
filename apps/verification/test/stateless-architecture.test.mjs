import test from 'node:test';
import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const sourceRoot = fileURLToPath(new URL('../src/', import.meta.url));
const scriptsRoot = fileURLToPath(new URL('../scripts/', import.meta.url));
const forbiddenStorageImports = /(?:from|require\s*\(|import\s*\()\s*['"](?:node:sqlite|pg|postgres|mysql2?|redis|ioredis|sqlite3|better-sqlite3|mongodb|mongoose|prisma|@prisma\/client|typeorm|sequelize|knex|drizzle-orm|level|levelup|lmdb|rocksdb|nedb|lowdb|@aws-sdk\/client-(?:s3|dynamodb|sqs|kinesis|secrets-manager)|@google-cloud\/(?:storage|firestore|bigquery)|@azure\/(?:storage-blob|cosmos)|firebase-admin|@opentelemetry\/api|@sentry\/node|pino|winston|bunyan|log4js|datadog-lambda-js)(?:\/[^'"]*)?['"]/;
const forbiddenWriteImports = /import\s*\{[^}]*\b(?:writeFile|writeFileSync|appendFile|appendFileSync|createWriteStream|mkdir|mkdirSync|rm|rmSync|unlink|unlinkSync|rename|renameSync|copyFile|copyFileSync|truncate|truncateSync|open|openSync|symlink|symlinkSync|link|linkSync|chmod|chmodSync|chown|chownSync|utimes|utimesSync)\b[^}]*\}\s*from\s*['"]node:fs(?:\/promises)?['"]/s;
const forbiddenWriteCalls = /\b(?:writeFile|writeFileSync|appendFile|appendFileSync|createWriteStream|mkdir|mkdirSync|rm|rmSync|unlink|unlinkSync|rename|renameSync|copyFile|copyFileSync|truncate|truncateSync|symlink|symlinkSync|link|linkSync)\s*\(/;

const forbiddenFilesystemMethodCalls = /\b(?:fs|filesystem|fileSystem|fileHandle|handle)\.(?:open|openSync|write|writev|writeFile|writeFileSync|appendFile|appendFileSync|createWriteStream|copyFile|copyFileSync|truncate|truncateSync)\s*\(/;
const forbiddenBrowserPersistence = /\b(?:localStorage|sessionStorage|indexedDB|CacheStorage|localforage)\b|\bcaches\.open\s*\(/;
const forbiddenSensitiveLogging = /(?:console|logger|telemetry|sentry)\.(?:log|info|warn|error|debug|captureException|captureMessage)\s*\([^)]*(?:evidence|subject|identity|token|authorization|payload|request|response|headers|body)/is;

async function listSourceFiles(directory) {
  const entries = await readdir(directory, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) files.push(...await listSourceFiles(path));
    else if (entry.isFile() && /\.(?:[cm]?js|[cm]?ts|tsx)$/.test(path)) files.push(path);
  }
  return files;
}

async function listRuntimeSourceFiles() {
  return [...await listSourceFiles(sourceRoot), ...await listSourceFiles(scriptsRoot)];
}

test('verification service source has no database, cache or object-storage client dependencies', async () => {
  const files = await listRuntimeSourceFiles();
  assert.ok(files.length > 0, 'service source files must be discovered');
  for (const path of files) {
    const source = await readFile(path, 'utf8');
    assert.doesNotMatch(source, forbiddenStorageImports, path);
  }
});

test('verification service source does not use browser persistence or sensitive-data logging APIs', async () => {
  const files = await listRuntimeSourceFiles();
  for (const path of files) {
    const source = await readFile(path, 'utf8');
    assert.doesNotMatch(source, forbiddenBrowserPersistence, path);
    assert.doesNotMatch(source, forbiddenSensitiveLogging, path);
  }
});

test('verification service source has no durable filesystem write primitives', async () => {
  const files = await listRuntimeSourceFiles();
  for (const path of files) {
    const source = await readFile(path, 'utf8');
    assert.doesNotMatch(source, forbiddenWriteImports, path);
    assert.doesNotMatch(source, forbiddenWriteCalls, path);
    assert.doesNotMatch(source, forbiddenFilesystemMethodCalls, path);
  }
});

test('verification service manifest has no persistence or object-storage dependencies', async () => {
  const manifest = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'));
  const dependencies = { ...manifest.dependencies, ...manifest.devDependencies };
  const forbidden = new Set(['pg', 'postgres', 'mysql', 'mysql2', 'redis', 'ioredis', 'sqlite3', 'better-sqlite3', 'mongodb', 'mongoose', 'prisma', '@prisma/client', 'typeorm', 'sequelize', 'knex', 'drizzle-orm', 'level', 'levelup', 'lmdb', 'rocksdb', 'nedb', 'lowdb', '@aws-sdk/client-s3', '@aws-sdk/client-dynamodb', '@aws-sdk/client-sqs', '@aws-sdk/client-kinesis', '@aws-sdk/client-secrets-manager', '@google-cloud/storage', '@google-cloud/firestore', '@google-cloud/bigquery', '@azure/storage-blob', '@azure/cosmos', 'firebase-admin', '@opentelemetry/api', '@sentry/node', 'pino', 'winston', 'bunyan', 'log4js', 'datadog-lambda-js']);
  for (const name of Object.keys(dependencies)) assert.equal(forbidden.has(name), false, name);
});

test('no-persistence guard patterns detect representative storage and sensitive logging APIs', () => {
  assert.match("import('node:sqlite')", forbiddenStorageImports);
  assert.match("const db = require('mongodb')", forbiddenStorageImports);
  assert.match("import { writeFile as save } from 'node:fs/promises'", forbiddenWriteImports);
  assert.match("fs.writeFile('/tmp/evidence.json', body)", forbiddenWriteCalls);
  assert.match("fileHandle.write(bytes)", forbiddenFilesystemMethodCalls);
  assert.match("window.localStorage.setItem('evidence', value)", forbiddenBrowserPersistence);
  assert.match("logger.error('request payload', evidence)", forbiddenSensitiveLogging);
});
