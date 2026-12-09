import type { PersonaCountryFieldMapping, PersonaIdentityAttribute } from './persona-database-fields.js';

/** Minimal, normalized subset of Persona's retrieved Transaction Type field schema. */
export interface PersonaTransactionTypeFieldSchema {
  key: string;
  type: string;
  required: boolean;
}

export interface PersonaTransactionTypeSchema {
  id: string;
  fields: readonly PersonaTransactionTypeFieldSchema[];
}

const EXPECTED_TYPES: Readonly<Partial<Record<PersonaIdentityAttribute, readonly string[]>>> = Object.freeze({
  givenName: ['string'],
  middleName: ['string'],
  familyName: ['string'],
  dateOfBirth: ['date', 'string'],
  addressLine1: ['string'],
  addressLine2: ['string'],
  addressCity: ['string'],
  addressRegion: ['string'],
  addressPostalCode: ['string'],
  addressCountryCode: ['string'],
  identifierValue: ['string'],
});

/**
 * Validates an operator-configured country mapping against the field schema
 * retrieved for its exact Transaction Type. It does not infer country support,
 * add fields, or convert an identifier into another semantic field.
 */
export function validatePersonaCountryMappingAgainstTransactionType(
  mapping: PersonaCountryFieldMapping,
  schema: PersonaTransactionTypeSchema,
): void {
  if (!mapping || !schema || mapping.transactionTypeId !== schema.id ||
      !Array.isArray(schema.fields) || schema.fields.length < 1 || schema.fields.length > 256) {
    throw new Error('Persona Transaction Type schema validation failed.');
  }

  const byKey = new Map<string, PersonaTransactionTypeFieldSchema>();
  for (const field of schema.fields) {
    if (!field || typeof field.key !== 'string' || !/^[a-z][a-z0-9_]{0,63}$/.test(field.key) ||
        typeof field.type !== 'string' || field.type.length < 1 || field.type.length > 64 ||
        typeof field.required !== 'boolean' || byKey.has(field.key)) {
      throw new Error('Persona Transaction Type schema validation failed.');
    }
    byKey.set(field.key, field);
  }

  const mapped = new Set<string>();
  for (const [attribute, providerKey] of Object.entries(mapping.fields)) {
    const allowedTypes = EXPECTED_TYPES[attribute as PersonaIdentityAttribute];
    const field = byKey.get(providerKey);
    if (!allowedTypes || !field || !allowedTypes.includes(field.type)) {
      throw new Error('Persona Transaction Type schema validation failed.');
    }
    mapped.add(providerKey);
  }

  for (const attribute of mapping.required) {
    const providerKey = mapping.fields[attribute];
    if (!providerKey || !mapped.has(providerKey)) {
      throw new Error('Persona Transaction Type schema validation failed.');
    }
  }

  // Persona's schema is authoritative: never submit a request missing a
  // required Transaction Type field, even if the local country map omitted it.
  for (const field of schema.fields) {
    if (field.required && !mapped.has(field.key)) {
      throw new Error('Persona Transaction Type schema validation failed.');
    }
  }
}

export interface PersonaSchemaRetriever {
  retrieve(transactionTypeId: string, signal?: AbortSignal): Promise<PersonaTransactionTypeSchema>;
}

/**
 * Explicit sandbox preflight. Retrieves each distinct configured Transaction
 * Type once, then validates every country mapping that uses it. This is never
 * called implicitly during application startup or production traffic.
 */
export async function validatePersonaCountryMappingsWithRetriever(
  mappings: readonly PersonaCountryFieldMapping[],
  retriever: PersonaSchemaRetriever,
  signal?: AbortSignal,
): Promise<{ countryMappingsValidated: number; transactionTypesValidated: number }> {
  if (!Array.isArray(mappings) || mappings.length !== 8) {
    throw new Error('Persona sandbox preflight requires exactly eight country mappings.');
  }
  const countryCodes = mappings.map(mapping => mapping.countryCode);
  if (new Set(countryCodes).size !== 8 || countryCodes.some(code => !['NG', 'KE', 'ZA', 'GH', 'EG', 'UG', 'RW', 'SN'].includes(code))) {
    throw new Error('Persona sandbox preflight requires one mapping for each launch country.');
  }
  const schemas = new Map<string, PersonaTransactionTypeSchema>();
  for (const mapping of mappings) {
    if (signal?.aborted) throw new Error('Persona sandbox preflight was cancelled.');
    let schema = schemas.get(mapping.transactionTypeId);
    if (!schema) {
      schema = await retriever.retrieve(mapping.transactionTypeId, signal);
      schemas.set(mapping.transactionTypeId, schema);
    }
    validatePersonaCountryMappingAgainstTransactionType(mapping, schema);
  }
  return {
    countryMappingsValidated: mappings.length,
    transactionTypesValidated: schemas.size,
  };
}
