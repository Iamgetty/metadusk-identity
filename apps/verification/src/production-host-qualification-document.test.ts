import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const documentPath = fileURLToPath(new URL('../deploy/ssm/MTS-Production-Host-Qualification-Document.json', import.meta.url));
const document = JSON.parse(readFileSync(documentPath, 'utf8')) as {
  schemaVersion: string;
  parameters?: unknown;
  mainSteps: Array<{ action: string; inputs: { runCommand: string[] } }>;
};

test('MTS production-host qualification SSM document has no caller-controlled parameters', () => {
  assert.equal(document.schemaVersion, '2.2');
  assert.equal(document.parameters, undefined);
  assert.equal(document.mainSteps.length, 1);
  assert.equal(document.mainSteps[0]?.action, 'aws:runShellScript');
});

test('MTS production-host qualification is fixed and read-only', () => {
  const commands = document.mainSteps[0]?.inputs.runCommand ?? [];
  const source = commands.join('\n').toLowerCase();
  assert.ok(commands.length >= 15);
  for (const expected of [
    'systemctl show mts-runtime.service',
    'docker inspect mts-production-qualification mts-parser-sidecar',
    'findmnt',
    '/proc/swaps',
    'memory.swap.max',
    'kernel.core_pattern',
    'systemd-analyze cat-config systemd/coredump.conf',
    'systemctl is-active',
    'ss -lntup',
  ]) {
    assert.ok(source.includes(expected.toLowerCase()), `missing read-only qualification probe: ${expected}`);
  }
  assert.equal(source.includes('{{'), false, 'SSM must not parse Go-template open braces as parameters');
  assert.equal(source.includes('}}'), false, 'SSM must not parse Go-template close braces as parameters');
  assert.ok(source.includes('set -o pipefail'), 'pipeline failures must not be hidden');
  for (const probe of ['MTS_PROBE_ERROR:systemd_runtime_unit', 'MTS_PROBE_ERROR:container_metadata', 'MTS_PROBE_ERROR:host_swap', 'MTS_PROBE_ERROR:systemd_coredump_config', 'MTS_PROBE_ERROR:listening_sockets']) {
    assert.ok(source.includes(probe.toLowerCase()), `missing explicit failure marker for ${probe}`);
  }
  for (const forbidden of [
    'aws secretsmanager',
    'secretstring',
    'smile_id_api_key',
    'smile_id_partner_id',
    'cat /run/metadusk-mts-secrets',
    'curl ',
    'wget ',
    'systemctl restart',
    'systemctl stop',
    'systemctl enable',
    'systemctl disable',
    'docker run',
    'docker rm',
    'docker restart',
    'docker stop',
    'rm -rf',
    'chmod ',
    'chown ',
    'dnf install',
    'yum install',
    'apt-get install',
    'tee ',
  ]) {
    assert.equal(source.includes(forbidden), false, `unexpected mutating or secret-bearing command: ${forbidden}`);
  }
  assert.equal(source.includes('smile-id.json'), false, 'qualification must not inspect credential files');
});
