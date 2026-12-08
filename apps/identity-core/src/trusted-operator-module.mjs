import { dirname, isAbsolute, resolve } from 'node:path';
import { lstatSync, realpathSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

/**
 * Validate an operator-selected executable provider module before importing it.
 * Provider modules are trusted deployment code, never tenant/API supplied input.
 */
export function assertTrustedOperatorModulePath(modulePath, variableName = 'Provider module') {
  if (typeof modulePath !== 'string' || modulePath.length > 4096 ||
      modulePath.trim() !== modulePath || !isAbsolute(modulePath)) {
    throw new TypeError(variableName + ' must be an absolute trusted module path.');
  }
  const resolved = resolve(modulePath);
  if (realpathSync(resolved) !== resolved) {
    throw new TypeError(variableName + ' must not traverse symbolic links.');
  }
  const file = lstatSync(resolved);
  const directory = lstatSync(dirname(resolved));
  const trustedUid = process.getuid?.() ?? 0;
  if (file.isSymbolicLink() || !file.isFile() ||
      directory.isSymbolicLink() || !directory.isDirectory()) {
    throw new TypeError(variableName + ' must resolve to a regular file in a real directory.');
  }
  for (const [label, stat] of [['file', file], ['directory', directory]]) {
    if (stat.uid !== 0 && stat.uid !== trustedUid) {
      throw new TypeError(variableName + ' ' + label + ' must be owned by root or the trusted runtime account.');
    }
    if ((stat.mode & 0o022) !== 0) {
      throw new TypeError(variableName + ' ' + label + ' must not be group-writable or world-writable.');
    }
  }
  return resolved;
}

export async function loadTrustedOperatorModule(modulePath, variableName) {
  const resolved = assertTrustedOperatorModulePath(modulePath, variableName);
  return import(pathToFileURL(resolved).href);
}
