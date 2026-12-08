import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';

const root = resolve(fileURLToPath(new URL('../../..', import.meta.url)));
const assessment = await readFile(resolve(root, 'docs/audits/RUN-3-BATCH-11-INDEPENDENT-PRODUCTION-ASSESSMENT.md'), 'utf8');
const terms = await readFile(resolve(root, 'docs/security/INDEPENDENT-ASSESSMENT-TERMS-OF-REFERENCE.md'), 'utf8');

test('Batch 11 report cannot be mistaken for a completed independent assessment', () => {
  assert.match(assessment, /NOT STARTED/);
  assert.match(assessment, /No independent assessment has been performed or signed/);
  assert.match(assessment, /Production remains NOT APPROVED/);
  assert.match(assessment, /exact integrated main commit SHA/);
});

test('independent assessment terms restrict work to synthetic non-production systems', () => {
  for (const phrase of ['independent of implementation','synthetic identities','non-production signing keys','Do not access production/customer accounts','Do not activate external provider endpoints','Stop if real personal data','No Critical or High findings']) {
    assert.ok(terms.toLowerCase().includes(phrase.toLowerCase()), 'missing independent assessment safeguard: ' + phrase);
  }
});
