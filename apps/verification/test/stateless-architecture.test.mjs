import test from 'node:test';
import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const sourceRoot = fileURLToPath(new URL('../src/', import.meta.url));
const forbiddenStorageImports = /(?:from|require\s*\()\s*['"](?:pg|postgres|mysql2?|redis|ioredis|sqlite3|better-sqlite3|@aws-sdk\/client-(?:s3|dynamodb|sqs|kinesis)|@google-cloud\/storage|@azure\/storage-blob)(?:\/[^'"]*)?['"]/;
const forbiddenWriteImports = /import\s*\{[^}]*\b(?:writeFile|writeFileSync|appendFile|appendFileSync|createWriteStream|mkdir|mkdirSync|rm|rmSync|unlink|unlinkSync|rename|renameSync)\b[^}]*\}\s*from\s*['"]node:fs(?:\/promises)?['"]/s;
const forbiddenWriteCalls = /\b(?:writeFile|writeFileSync|appendFile|appendFileSync|createWriteStream|mkdir|mkdirSync|rm|rmSync|unlink|unlinkSync|rename|renameSync)\s*\(/;

async function listTypeScriptFiles(directory) {
  const entries = await readdir(directory, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) files.push(...await listTypeScriptFiles(path));
    else if (entry.isFile() && path.endsWith('.ts')) files.push(path);
  }
  return files;
}

test('verification service source has no database, cache or object-storage client dependencies', async () => {
  const files = await listTypeScriptFiles(sourceRoot);
  assert.ok(files.length > 0, 'service source files must be discovered');
  for (const path of files) {
    const source = await readFile(path, 'utf8');
    assert.doesNotMatch(source, forbiddenStorageImports, path);
  }
});

test('verification service source has no durable filesystem write primitives', async () => {
  const files = await listTypeScriptFiles(sourceRoot);
  for (const path of files) {
    const source = await readFile(path, 'utf8');
    assert.doesNotMatch(source, forbiddenWriteImports, path);
    assert.doesNotMatch(source, forbiddenWriteCalls, path);
  }
});

test('verification service manifest has no persistence or object-storage dependencies', async () => {
  const manifest = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'));
  const dependencies = { ...manifest.dependencies, ...manifest.devDependencies };
  const forbidden = new Set(['pg', 'postgres', 'mysql', 'mysql2', 'redis', 'ioredis', 'sqlite3', 'better-sqlite3', '@aws-sdk/client-s3', '@aws-sdk/client-dynamodb', '@aws-sdk/client-sqs', '@aws-sdk/client-kinesis', '@google-cloud/storage', '@azure/storage-blob']);
  for (const name of Object.keys(dependencies)) assert.equal(forbidden.has(name), false, name);
});
