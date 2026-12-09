import assert from 'node:assert/strict';
import test from 'node:test';
import { createPersonaEightCountryDefaultMappings } from './persona-country-defaults.js';
import { validatePersonaCountryMappingAgainstTransactionType, validatePersonaCountryMappingsWithRetriever } from './persona-transaction-type-schema.js';

const mapping = createPersonaEightCountryDefaultMappings('txntp_sandbox_shared')[0]!;

const validSchema = {
  id: 'txntp_sandbox_shared',
  fields: [
    { key: 'name_first', type: 'string', required: true },
    { key: 'name_middle', type: 'string', required: false },
    { key: 'name_last', type: 'string', required: true },
    { key: 'birthdate', type: 'date', required: true },
    { key: 'address_street_1', type: 'string', required: false },
    { key: 'address_street_2', type: 'string', required: false },
    { key: 'address_city', type: 'string', required: false },
    { key: 'address_subdivision', type: 'string', required: false },
    { key: 'address_postal_code', type: 'string', required: false },
    { key: 'address_country_code', type: 'string', required: true },
  ],
} as const;

test('accepts a Transaction Type schema matching the documented country defaults', () => {
  assert.doesNotThrow(() => validatePersonaCountryMappingAgainstTransactionType(mapping, validSchema));
});

test('rejects a mapping when its Transaction Type ID does not match', () => {
  assert.throws(() => validatePersonaCountryMappingAgainstTransactionType(mapping, {
    ...validSchema, id: 'another_transaction_type',
  }));
});

test('rejects a mapped field absent from the retrieved schema', () => {
  const fields = validSchema.fields.filter(field => field.key !== 'name_first');
  assert.throws(() => validatePersonaCountryMappingAgainstTransactionType(mapping, {
    id: validSchema.id, fields,
  }));
});

test('rejects incompatible provider field types', () => {
  const fields = validSchema.fields.map(field => field.key === 'birthdate' ? { ...field, type: 'boolean' } : field);
  assert.throws(() => validatePersonaCountryMappingAgainstTransactionType(mapping, {
    id: validSchema.id, fields,
  }));
});

test('rejects any required provider field not mapped locally', () => {
  const fields = [...validSchema.fields, { key: 'workflow_reference', type: 'string', required: true }];
  assert.throws(() => validatePersonaCountryMappingAgainstTransactionType(mapping, {
    id: validSchema.id, fields,
  }));
});

test('rejects duplicate or malformed provider schema entries', () => {
  assert.throws(() => validatePersonaCountryMappingAgainstTransactionType(mapping, {
    id: validSchema.id, fields: [...validSchema.fields, validSchema.fields[0]!],
  }));
});

test('preflights all eight country mappings and fetches a shared schema only once', async () => {
  const mappings = createPersonaEightCountryDefaultMappings('txntp_sandbox_shared');
  let calls = 0;
  const result = await validatePersonaCountryMappingsWithRetriever(mappings, {
    async retrieve(id) {
      calls += 1;
      assert.equal(id, 'txntp_sandbox_shared');
      return validSchema;
    },
  });
  assert.equal(calls, 1);
  assert.deepEqual(result, { countryMappingsValidated: 8, transactionTypesValidated: 1 });
});

test('preflight rejects an incomplete country set', async () => {
  await assert.rejects(validatePersonaCountryMappingsWithRetriever([mapping], {
    async retrieve() { return validSchema; },
  }));
});

test('preflight stops on the first schema mismatch', async () => {
  const mappings = createPersonaEightCountryDefaultMappings('txntp_sandbox_shared');
  await assert.rejects(validatePersonaCountryMappingsWithRetriever(mappings, {
    async retrieve() {
      return { ...validSchema, fields: validSchema.fields.filter(field => field.key !== 'name_first') };
    },
  }));
});

test('preflight rejects duplicate countries even when eight mappings are supplied', async () => {
  const mappings = createPersonaEightCountryDefaultMappings('txntp_sandbox_shared');
  const duplicated = [...mappings.slice(0, 7), { ...mappings[0]!, countryCode: mappings[0]!.countryCode }];
  await assert.rejects(validatePersonaCountryMappingsWithRetriever(duplicated, {
    async retrieve() { return validSchema; },
  }));
});
