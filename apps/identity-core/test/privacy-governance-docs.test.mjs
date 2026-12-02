import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';

const root = resolve(fileURLToPath(new URL('../../..', import.meta.url)));
const dataFlow = await readFile(resolve(root, 'docs/privacy/DATA-FLOW-AND-RETENTION-REGISTER.md'), 'utf8');
const legal = await readFile(resolve(root, 'docs/privacy/JURISDICTION-PRIVACY-LEGAL-ACCEPTANCE.md'), 'utf8');
const dpia = await readFile(resolve(root, 'docs/privacy/DPIA-AND-TRANSFER-ASSESSMENT-CHECKLIST.md'), 'utf8');
const releaseGates = await readFile(resolve(root, 'docs/verification-platform/RELEASE-GATES.md'), 'utf8');

test('privacy data-flow register preserves the strict no-persistence boundary', () => {
  for (const phrase of ['strict no-persistence','identity evidence','raw verification responses','Private keys/KMS credentials','Retention/deletion record','cross-border','No MCS retention','request/response bodies','crash dumps']) {
    assert.ok(dataFlow.toLowerCase().includes(phrase.toLowerCase()), 'missing privacy data-flow requirement: ' + phrase);
  }
});

test('legal acceptance record requires jurisdiction-specific attributable approvals', () => {
  for (const phrase of ['controller','processor','lawful basis','International transfers','executed MSA/DPA','data-subject rights','Legal counsel','Security owner','review/expiry date','not legal advice']) {
    assert.ok(legal.toLowerCase().includes(phrase.toLowerCase()), 'missing legal acceptance requirement: ' + phrase);
  }
  assert.match(legal, /Blank, unsigned or generic approvals do not satisfy production release gates/);
});

test('DPIA and transfer checklist includes no-persistence and transfer impact evidence', () => {
  for (const phrase of ['Necessity and proportionality','No-persistence verification','International transfer impact assessment','government access','supplementary technical/organizational measures','regulator consultation','residual risk']) {
    assert.ok(dpia.toLowerCase().includes(phrase.toLowerCase()), 'missing DPIA/TIA requirement: ' + phrase);
  }
});

test('production release gates require privacy/legal acceptance before processing', () => {
  assert.match(releaseGates, /privacy\/legal review/i);
  assert.match(releaseGates, /production verification route must remain disabled/i);
  assert.match(releaseGates, /Passing CI does not waive any gate/i);
});
