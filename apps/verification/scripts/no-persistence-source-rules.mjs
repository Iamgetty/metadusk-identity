const filesystemWriteApis = [
  'writeFile', 'writeFileSync', 'appendFile', 'appendFileSync',
  'createWriteStream', 'mkdir', 'mkdirSync', 'mkdtemp', 'mkdtempSync',
  'rename', 'renameSync', 'unlink', 'unlinkSync', 'rm', 'rmSync',
  'truncate', 'truncateSync', 'copyFile', 'copyFileSync', 'cp', 'cpSync',
  'symlink', 'symlinkSync', 'link', 'linkSync', 'open', 'openSync'
];

const persistentStorePatterns = [
  /\b(?:localStorage|sessionStorage)\s*\.\s*(?:setItem|removeItem|clear)\s*\(/g,
  /\bindexedDB\s*\.\s*(?:open|deleteDatabase)\s*\(/g,
  /\b(?:caches|cache)\s*\.\s*(?:open|put|add|addAll|delete)\s*\(/g,
  /\b(?:put|send|sendBatch|publish|enqueue)\s*\(/g
];

export function findPersistenceApiViolations(source, relativePath = '<source>') {
  const violations = [];
  const parserSocketModule = relativePath === 'src/evidence-parser-supervisor.ts';
  const hasSocketCleanup = /function\s+removeOwnedStaleSocket\s*\(/.test(source);
  for (const api of filesystemWriteApis) {
    const aliases = new Set([api]);
    const aliasPattern = new RegExp('\\b' + api + '\\s+as\\s+([A-Za-z_$][\\w$]*)', 'g');
    for (const match of source.matchAll(aliasPattern)) aliases.add(match[1]);
    for (const alias of aliases) {
      const callPattern = new RegExp('\\b' + alias + '\\s*\\(', 'g');
      for (const match of source.matchAll(callPattern)) {
        if (api === 'open' || api === 'openSync') {
          const tail = source.slice(match.index, Math.min(source.length, match.index + 600));
          if (/\b(?:O_WRONLY|O_RDWR|O_CREAT|O_TRUNC|O_APPEND)\b/.test(tail)) {
            violations.push(relativePath + ' opens a filesystem path with write/create flags');
          }
          continue;
        }
        if ((api === 'unlink' || api === 'unlinkSync') && parserSocketModule && hasSocketCleanup) continue;
        violations.push(relativePath + ' uses filesystem mutation API ' + alias);
      }
    }
  }
  for (const pattern of persistentStorePatterns) {
    if (pattern.test(source)) violations.push(relativePath + ' uses a persistent storage or queue mutation API');
    pattern.lastIndex = 0;
  }
  return violations;
}
