import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const socketUnit = readFileSync(new URL('../deploy/systemd/metadusk-evidence-parser.socket', import.meta.url), 'utf8');
const serviceUnit = readFileSync(new URL('../deploy/systemd/metadusk-evidence-parser@.service', import.meta.url), 'utf8');
const journalProfile = readFileSync(new URL('../deploy/systemd/60-metadusk-no-persistence-journald.conf.example', import.meta.url), 'utf8');
const coredumpProfile = readFileSync(new URL('../deploy/systemd/90-metadusk-no-coredump.conf.example', import.meta.url), 'utf8');

function section(source, name) {
  const start = source.indexOf(`[${name}]`);
  assert.notEqual(start, -1, 'missing [' + name + '] section');
  const end = source.indexOf('\n[', start + 1);
  return source.slice(start, end === -1 ? undefined : end);
}

test('systemd parser socket accepts only bounded per-request AF_UNIX service instances', () => {
  const socket = section(socketUnit, 'Socket');
  for (const directive of [
    'ListenStream=/run/metadusk-evidence-parser/parser.sock',
    'SocketUser=metadusk-api',
    'SocketGroup=metadusk-api',
    'SocketMode=0600',
    'DirectoryMode=0755',
    'Accept=yes',
    'MaxConnections=2',
    'RemoveOnStop=yes',
  ]) assert.ok(socket.includes(directive), 'missing socket directive: ' + directive);
  assert.equal(socket.split('\n').some(line => /^ListenStream=\d+\./.test(line)), false);
});

test('each parser service instance is isolated, resource-bounded and does not journal parser output', () => {
  const service = section(serviceUnit, 'Service');
  for (const directive of [
    'User=metadusk-parser',
    'Group=metadusk-parser',
    'UMask=0077',
    'StandardInput=socket',
    'StandardOutput=socket',
    'StandardError=null',
    'NoNewPrivileges=yes',
    'CapabilityBoundingSet=',
    'AmbientCapabilities=',
    'PrivateNetwork=yes',
    'RestrictAddressFamilies=AF_UNIX',
    'IPAddressDeny=any',
    'RestrictNamespaces=yes',
    'ProtectSystem=strict',
    'ProtectHome=yes',
    'PrivateTmp=yes',
    'TemporaryFileSystem=/run:ro',
    'PrivateDevices=yes',
    'ProtectKernelTunables=yes',
    'ProtectKernelModules=yes',
    'ProtectControlGroups=yes',
    'ProtectProc=invisible',
    'ProcSubset=pid',
    'RestrictSUIDSGID=yes',
    'LockPersonality=yes',
    'LimitCORE=0',
    'LimitNOFILE=64',
    'MemoryMax=512M',
    'MemorySwapMax=0',
    'CPUQuota=100%',
    'TasksMax=16',
    'RuntimeMaxSec=4s',
    'TimeoutStopSec=1s',
    'KillMode=control-group',
    'SendSIGKILL=yes',
    'LogLevelMax=emerg',
  ]) assert.ok(service.includes(directive), 'missing service directive: ' + directive);
  const execStart = service.split('\n').find(line => line.startsWith('ExecStart='));
  assert.ok(execStart?.includes('evidence-parser-launcher'));
  assert.ok(execStart?.includes('evidence-validation-child.js'));
  assert.equal(service.includes('StandardOutput=journal'), false);
  assert.equal(service.includes('StandardError=journal'), false);
});

test('production parser API requires the isolated socket and rejects inline-mode overrides', () => {
  const source = readFileSync(new URL('../src/evidence-validation-process.ts', import.meta.url), 'utf8');
  assert.ok(source.includes('METADUSK_PARSER_SOCKET'));
  assert.ok(source.includes("process.env.NODE_ENV === 'production'"));
  assert.ok(source.includes("if (process.env.NODE_ENV === 'production')"));
  assert.equal(source.includes("METADUSK_PARSER_ALLOW_INLINE_CHILD !== 'true'"), false);
  assert.ok(source.includes('validateEvidenceViaSocket'));
  assert.ok(source.includes('isTrustedParserSocket'));
});

test('dedicated-host coredump profile disables persistent and journal-backed dumps', () => {
  const coredump = section(coredumpProfile, 'Coredump');
  for (const directive of [
    'Storage=none',
    'ProcessSizeMax=0',
    'ExternalSizeMax=0',
    'JournalSizeMax=0',
    'MaxUse=0',
  ]) assert.ok(coredump.includes(directive), 'missing coredump directive: ' + directive);
});

test('dedicated-host journal profile disables storage and all configured forwarding', () => {
  for (const directive of [
    'Storage=none',
    'ForwardToSyslog=no',
    'ForwardToKMsg=no',
    'ForwardToConsole=no',
    'ForwardToWall=no',
  ]) assert.ok(journalProfile.includes(directive), 'missing journal directive: ' + directive);
});
