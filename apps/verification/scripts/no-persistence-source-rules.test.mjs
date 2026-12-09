import test from 'node:test';
import assert from 'node:assert/strict';
import { findPersistenceApiViolations } from './no-persistence-source-rules.mjs';

test('rejects direct and namespaced filesystem writes', () => {
  const source = "import { writeFile as save } from 'node:fs'; import * as fs from 'node:fs'; save('/x', 'y'); fs.promises.appendFile('/x', 'y');";
  const violations = findPersistenceApiViolations(source, 'src/bad.ts');
  assert.ok(violations.some(value => value.includes('save')));
  assert.ok(violations.some(value => value.includes('appendFile')));
});

test('rejects legacy fs and fs/promises namespace writes', () => {
  const source = "import * as legacyFs from 'fs'; import * as legacyPromises from 'fs/promises'; legacyFs.promises.writeFile('/x', 'y'); legacyPromises.writeFile('/x', 'y'); const requiredFs = require('fs'); requiredFs.writeSync(fd, buffer);";
  const violations = findPersistenceApiViolations(source, 'src/bad.ts');
  assert.ok(violations.some(value => value.includes('descriptor write API')));
  assert.ok(violations.some(value => value.includes('writeFile')));
});

test('rejects write-enabled open flags and stream writers', () => {
  const source = "openSync('/x', constants.O_CREAT | constants.O_WRONLY); createWriteStream('/x');";
  const violations = findPersistenceApiViolations(source, 'src/bad.ts');
  assert.ok(violations.some(value => value.includes('write/create flags')));
  assert.ok(violations.some(value => value.includes('createWriteStream')));
});

test('rejects browser storage and queue mutations', () => {
  const source = "localStorage.setItem('k', 'v'); indexedDB.open('db'); bucket.put('k', body); queue.send(message);";
  assert.ok(findPersistenceApiViolations(source, 'src/bad.ts').length >= 4);
});

test('allows read-only access and parser socket cleanup in its designated module', () => {
  const readOnly = "import { readFileSync, openSync } from 'node:fs'; readFileSync('/etc/config'); openSync('/etc/config', constants.O_RDONLY);";
  assert.deepEqual(findPersistenceApiViolations(readOnly, 'src/config.ts'), []);
  const parser = "function removeOwnedStaleSocket(path) { const socket = lstatSync(path); const uid = process.getuid(); if (!socket.isSocket() || socket.uid !== uid) throw new Error('unowned'); unlinkSync(path); }";
  assert.deepEqual(findPersistenceApiViolations(parser, 'src/evidence-parser-supervisor.ts'), []);
});

test('does not grant parser socket exception to other files', () => {
  assert.ok(findPersistenceApiViolations('unlinkSync(path);', 'src/other.ts').length > 0);
});

test('rejects string-mode filesystem writes and destructured require aliases', () => {
  assert.ok(findPersistenceApiViolations("open('/tmp/x', 'w');", 'src/bad.ts').length > 0);
  assert.ok(findPersistenceApiViolations("const { writeFile: persist } = require('node:fs'); persist('/x', 'y');", 'src/bad.ts').length > 0);
});

test('does not flag ordinary network sends as persistent writes', () => {
  assert.deepEqual(findPersistenceApiViolations("socket.send(frame); response.send(payload);", 'src/network.ts'), []);
});

test('limits parser socket exception to the owned cleanup function', () => {
  const source = "function removeOwnedStaleSocket(path) { unlinkSync(path); }\nunlinkSync(untrustedPath);";
  assert.ok(findPersistenceApiViolations(source, 'src/evidence-parser-supervisor.ts').length > 0);
});


test('allows filesystem fixtures only in test-suffixed source files', () => {
  const fixtureWrites = "writeFileSync(path, contents); mkdtempSync('/tmp/mts-'); rmSync(path, { recursive: true });";
  assert.deepEqual(findPersistenceApiViolations(fixtureWrites, 'src/provider.test.ts'), []);
  assert.ok(findPersistenceApiViolations(fixtureWrites, 'src/provider.ts').length > 0);
});

test('recognizes the parser cleanup exception using verifier-relative paths', () => {
  const parser = "function removeOwnedStaleSocket(path) { const socket = lstatSync(path); const uid = process.getuid(); if (!socket.isSocket() || socket.uid !== uid) throw new Error('unowned'); unlinkSync(path); }";
  assert.deepEqual(findPersistenceApiViolations(parser, 'apps/verification/src/evidence-parser-supervisor.ts'), []);
  assert.ok(findPersistenceApiViolations("function removeOwnedStaleSocket(path) { unlinkSync(path); }", 'apps/verification/src/evidence-parser-supervisor.ts').length > 0);
  assert.ok(findPersistenceApiViolations("function removeOwnedStaleSocket(path) { const socket = lstatSync(path); unlinkSync(path); }", 'apps/verification/src/evidence-parser-supervisor.ts').length > 0);
  assert.ok(findPersistenceApiViolations("function removeOwnedStaleSocket(path) { const socket = lstatSync(path); const uid = process.getuid(); if (!socket.isSocket()) throw new Error('not socket'); unlinkSync(path); }", 'apps/verification/src/evidence-parser-supervisor.ts').length > 0);
  assert.ok(findPersistenceApiViolations("function removeOwnedStaleSocket(path) { const socket = lstatSync(path); const uid = process.getuid(); if (socket.uid !== uid) throw new Error('unowned'); unlinkSync(path); }", 'apps/verification/src/evidence-parser-supervisor.ts').length > 0);
  assert.ok(findPersistenceApiViolations("function removeOwnedStaleSocket(path) { unlinkSync(path); }", 'apps/verification/src/other.ts').length > 0);
});


test('recognizes typed TypeScript parser cleanup function signatures', () => {
  const parser = "function removeOwnedStaleSocket(socketPath: string): void { const socket = lstatSync(socketPath); const uid = process.getuid(); if (!socket.isSocket() || socket.uid !== uid) throw new Error('unowned'); unlinkSync(socketPath); }";
  assert.deepEqual(findPersistenceApiViolations(parser, 'src/evidence-parser-supervisor.ts'), []);
  assert.ok(findPersistenceApiViolations("function removeOwnedStaleSocket(socketPath: string): void { unlinkSync(socketPath); }", 'src/other.ts').length > 0);
});

test('rejects computed filesystem mutation methods and alternate runtime persistence APIs', () => {
  const computed = "const fs = require('node:fs'); fs['writeFileSync']('/x', 'y'); fs.promises['appendFile']('/x', 'y');";
  assert.ok(findPersistenceApiViolations(computed, 'src/bad.ts').length >= 2);
  const alternateRuntimes = "Deno.writeFile('/x', data); Bun.write('/x', data); Deno.remove('/x');";
  assert.ok(findPersistenceApiViolations(alternateRuntimes, 'src/bad.ts').length >= 3);
});

test('rejects browser origin-private file system write capabilities', () => {
  const source = "const root = await navigator.storage.getDirectory(); const writable = await fileHandle.createWritable();";
  assert.ok(findPersistenceApiViolations(source, 'src/bad.ts').length >= 2);
});

test('rejects Node filesystem descriptor writes without flagging network writes', () => {
  const source = "import * as fs from 'node:fs'; fs.writeSync(fd, buffer); fs.promises.writeFile('/x', 'y');";
  assert.ok(findPersistenceApiViolations(source, 'src/bad.ts').some(value => value.includes('descriptor write API')));
  assert.deepEqual(findPersistenceApiViolations("socket.write(frame); response.write(payload);", 'src/network.ts'), []);
});
