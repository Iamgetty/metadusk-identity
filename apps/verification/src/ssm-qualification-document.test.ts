import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const documentPath = fileURLToPath(new URL('../deploy/ssm/MTS-ReadOnly-Qualification-Document.json', import.meta.url));
const document = JSON.parse(readFileSync(documentPath, 'utf8')) as {
  schemaVersion: string;
  parameters?: unknown;
  mainSteps: Array<{ action: string; inputs: { runCommand: string[] } }>;
};

test('MTS qualification SSM document has no arbitrary parameters', () => {
  assert.equal(document.schemaVersion, '2.2');
  assert.equal(document.parameters, undefined);
  assert.equal(document.mainSteps.length, 1);
  assert.equal(document.mainSteps[0]?.action, 'aws:runShellScript');
});

test('MTS qualification SSM document is fixed, read-only and avoids secret contents', () => {
  const commands = document.mainSteps[0]?.inputs.runCommand ?? [];
  const source = commands.join('\n').toLowerCase();
  assert.ok(commands.length >= 10);
  assert.match(source, /systemctl is-active mts-runtime\.service/);
  assert.match(source, /docker inspect/);
  assert.match(source, /log_driver=/);
  assert.match(source, /python3 -c/);
  assert.equal(source.includes('{{'), false, 'SSM must not parse Go-template open braces as parameters');
  assert.equal(source.includes('}}'), false, 'SSM must not parse Go-template close braces as parameters');
  assert.match(source, /findmnt/);
  assert.match(source, /stat -c/);
  assert.match(source, /rpm -qa/);
  for (const forbidden of [
    'aws secretsmanager',
    'smile_id_api_key',
    'smile_id_partner_id',
    'cat /run/metadusk-mts-secrets',
    'curl ',
    'wget ',
    'dnf install',
    'yum install',
    'systemctl restart',
    'systemctl stop',
    'docker restart',
    'rm -rf',
    'base64 -d',
  ]) {
    assert.equal(source.includes(forbidden), false, `unexpected command fragment: ${forbidden}`);
  }
});
