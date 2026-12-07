const filesystemWriteApis = [
  'writeFile', 'writeFileSync', 'appendFile', 'appendFileSync',
  'createWriteStream', 'mkdir', 'mkdirSync', 'mkdtemp', 'mkdtempSync',
  'rename', 'renameSync', 'unlink', 'unlinkSync', 'rm', 'rmSync',
  'truncate', 'truncateSync', 'copyFile', 'copyFileSync', 'cp', 'cpSync',
  'symlink', 'symlinkSync', 'link', 'linkSync', 'open', 'openSync'
];

const persistentStorePatterns = [
  /\\b(?:localStorage|sessionStorage)\\s*\\.\\s*(?:setItem|removeItem|clear)\\s*\\(/g,
  /\\bindexedDB\\s*\\.\\s*(?:open|deleteDatabase)\\s*\\(/g,
  /\\b(?:caches|cache)\\s*\\.\\s*(?:open|put|add|addAll|delete)\\s*\\(/g,
  /\\b(?:bucket|kv|namespace|objectStore|queue|queueBinding|persistentStore|storage|env|bindings|r2|d1|database|redis)\\s*\\.\\s*(?:put|send|sendBatch|publish|enqueue)\\s*\\(/g,
  /\\bnavigator\\s*\\.\\s*storage\\s*\\.\\s*getDirectory\\s*\\(/g,
  /\\b(?:createWritable|createSyncAccessHandle)\\s*\\(/g,
  /\\bDeno\\s*\\.\\s*(?:writeFile|writeTextFile|remove|mkdir|rename|truncate|makeTempFile|makeTempDir)\\s*\\(/g,
  /\\bBun\\s*\\.\\s*write\\s*\\(/g
];

function functionBody(source, functionName) {
  const declaration = new RegExp('function\\\\s+' + functionName + '\\\\s*\\\\([^)]*\\\\)\\\\s*(?::\\\\s*[^\\\\{]+)?\\\\{');
  const match = declaration.exec(source);
  if (!match) return null;
  const open = source.indexOf('{', match.index);
  let depth = 0;
  for (let index = open; index < source.length; index += 1) {
    if (source[index] === '{') depth += 1;
    if (source[index] === '}' && --depth === 0) return source.slice(open + 1, index);
  }
  return null;
}

function hasOwnedSocketRemovalGuards(body) {
  return /\\blstatSync\\s*\\(/.test(body) &&
    /\\.isSocket\\s*\\(\\s*\\)/.test(body) &&
    /\\bprocess\\.getuid\\s*\\(\\s*\\)/.test(body) &&
    /\\.uid\\s*!==?\\s*uid\\b/.test(body);
}

export function findPersistenceApiViolations(source, relativePath = '<source>') {
  const violations = [];
  const parserSocketModule = relativePath.endsWith('/src/evidence-parser-supervisor.ts') || relativePath === 'src/evidence-parser-supervisor.ts';
  const testOnlySource = /\\.test\\.(?:[cm]?js|tsx?)$/.test(relativePath);
  const candidateCleanupBody = parserSocketModule ? functionBody(source, 'removeOwnedStaleSocket') : null;
  const cleanupBody = candidateCleanupBody !== null && hasOwnedSocketRemovalGuards(candidateCleanupBody)
    ? candidateCleanupBody
    : null;
  for (const api of filesystemWriteApis) {
    const aliases = new Set([api]);
    const aliasPatterns = [
      new RegExp('\\\\b' + api + '\\\\s+as\\\\s+([A-Za-z_$][\\\\w$]*)', 'g'),
      new RegExp('\\\\b' + api + '\\\\s*:\\\\s*([A-Za-z_$][\\\\w$]*)', 'g')
    ];
    for (const pattern of aliasPatterns) {
      for (const match of source.matchAll(pattern)) aliases.add(match[1]);
    }
    for (const alias of aliases) {
      const callPattern = new RegExp('\\\\b' + alias + '\\\\s*\\\\(', 'g');
      for (const match of source.matchAll(callPattern)) {
        if (api === 'open' || api === 'openSync') {
          const tail = source.slice(match.index, Math.min(source.length, match.index + 600));
          if (/\\b(?:O_WRONLY|O_RDWR|O_CREAT|O_TRUNC|O_APPEND)\\b/.test(tail) ||
              /,\\s*['"](?:w|a|x|r\\+|w\\+|a\\+|wx|ax|w\\+x|a\\+x)['"]/.test(tail)) {
            violations.push(relativePath + ' opens a filesystem path with write/create flags');
          }
          continue;
        }
        const bodyStart = cleanupBody === null ? -1 : source.indexOf(cleanupBody);
        const inOwnedSocketCleanup = bodyStart >= 0 &&
          match.index >= bodyStart && match.index < bodyStart + cleanupBody.length;
        if (testOnlySource) continue;
        if ((api === 'unlink' || api === 'unlinkSync') && inOwnedSocketCleanup) continue;
        violations.push(relativePath + ' uses filesystem mutation API ' + alias);
      }
    }
  }
  const filesystemNamespacePattern = /(?:import\\s+\\*\\s+as\\s+|const\\s+|let\\s+|var\\s+)([A-Za-z_$][\\w$]*)\\s*=\\s*require\\s*\\(\\s*['"](?:node:)?fs(?:\\/promises)?['"]\\s*\\)|import\\s+\\*\\s+as\\s+([A-Za-z_$][\\w$]*)\\s+from\\s+['"](?:node:)?fs(?:\\/promises)?['"]/g;
  const filesystemNamespaces = new Set();
  for (const match of source.matchAll(filesystemNamespacePattern)) {
    filesystemNamespaces.add(match[1] || match[2]);
  }
  for (const namespace of filesystemNamespaces) {
    const namespaceWritePattern = new RegExp('\\\\b' + namespace + '\\\\s*(?:\\\\.\\\\s*promises)?\\\\s*\\\\.\\\\s*(?:write|writeSync|writev|writevSync)\\\\s*\\\\(', 'g');
    if (namespaceWritePattern.test(source)) {
      violations.push(relativePath + ' uses a Node filesystem descriptor write API');
    }
  }
  const computedFilesystemWritePattern = /\\b[A-Za-z_$][\\w$]*(?:\\s*\\.\\s*promises)?\\s*\\[\\s*['"](?:writeFile|writeFileSync|appendFile|appendFileSync|createWriteStream|mkdir|mkdirSync|mkdtemp|mkdtempSync|rename|renameSync|unlink|unlinkSync|rm|rmSync|truncate|truncateSync|copyFile|copyFileSync|cp|cpSync|symlink|symlinkSync|link|linkSync|open|openSync)['"]\\s*\\]\\s*\\(/g;
  for (const _match of source.matchAll(computedFilesystemWritePattern)) {
    violations.push(relativePath + ' uses computed filesystem mutation API access');
  }
  for (const pattern of persistentStorePatterns) {
    for (const _match of source.matchAll(pattern)) {
      violations.push(relativePath + ' uses a persistent storage or queue mutation API');
    }
    pattern.lastIndex = 0;
  }
  return violations;
}
