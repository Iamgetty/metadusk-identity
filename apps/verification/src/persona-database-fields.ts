import type { IdentityProfile } from './contracts.js';

/**
 * Internal mapping keys are deliberately provider-neutral at the API boundary.
 * This module is private to the Persona adapter; mapping configuration must be
 * reviewed per country and transaction type before a route can be enabled.
 */
export type PersonaIdentityAttribute =
  | 'givenName'
  | 'middleName'
  | 'familyName'
  | 'dateOfBirth'
  | 'addressLine1'
  | 'addressLine2'
  | 'addressCity'
  | 'addressRegion'
  | 'addressPostalCode'
  | 'addressCountryCode'
  | 'identifierValue';

export interface PersonaCountryFieldMapping {
  countryCode: string;
  transactionTypeId: string;
  fields: Readonly<Partial<Record<PersonaIdentityAttribute, string>>>;
  required: readonly PersonaIdentityAttribute[];
  /** Exact country-approved identifier type; required when identifierValue is mapped. */
  identifierType?: string;
}

export class PersonaFieldMappingError extends Error {
  constructor() {
    super('The configured identity verification fields are unavailable.');
    this.name = 'PersonaFieldMappingError';
  }
}

const COUNTRY = /^[A-Z]{2}$/;
const TRANSACTION_TYPE_ID = /^[A-Za-z0-9_-]{1,128}$/;
const FIELD_NAME = /^[a-z][a-z0-9_]{0,63}$/;
const ATTRIBUTES: readonly PersonaIdentityAttribute[] = [
  'givenName', 'middleName', 'familyName', 'dateOfBirth',
  'addressLine1', 'addressLine2', 'addressCity', 'addressRegion',
  'addressPostalCode', 'addressCountryCode', 'identifierValue',
];

function readAttribute(profile: IdentityProfile, key: PersonaIdentityAttribute, identifierType?: string, countryCode?: string): string | undefined {
  switch (key) {
    case 'givenName': return profile.givenName;
    case 'middleName': return profile.middleName;
    case 'familyName': return profile.familyName;
    case 'dateOfBirth': return profile.dateOfBirth;
    case 'addressLine1': return profile.address?.line1;
    case 'addressLine2': return profile.address?.line2;
    case 'addressCity': return profile.address?.city;
    case 'addressRegion': return profile.address?.region;
    case 'addressPostalCode': return profile.address?.postalCode;
    case 'addressCountryCode': return profile.address?.countryCode;
    case 'identifierValue': {
      if (!identifierType || !countryCode || !profile.identifiers) return undefined;
      const matches = profile.identifiers.filter(identifier =>
        identifier.type === identifierType && identifier.issuingCountry === countryCode);
      return matches.length === 1 ? matches[0]?.value : undefined;
    }
  }
}

export interface PersonaTransactionInput {
  transactionTypeId: string;
  referenceId: string;
  fields: Record<string, string>;
  /** Stable key for retrying one logical MTS verification attempt. */
  idempotencyKey?: string;
}

/**
 * Build the private upstream transaction body from validated, transient
 * attributes. No provider field names or transaction IDs are accepted from
 * customer input. Missing country-required fields fail closed.
 */
export function buildPersonaDatabaseVerificationInput(
  profile: IdentityProfile,
  referenceId: string,
  mapping: PersonaCountryFieldMapping,
): PersonaTransactionInput {
  if (!COUNTRY.test(mapping.countryCode) ||
      !TRANSACTION_TYPE_ID.test(mapping.transactionTypeId) ||
      !/^[A-Za-z0-9_-]{40,2048}$/.test(referenceId) ||
      !mapping.fields || typeof mapping.fields !== 'object' ||
      !Array.isArray(mapping.required) || mapping.required.length < 1 ||
      (mapping.identifierType !== undefined && (typeof mapping.identifierType !== 'string' ||
        !/^[A-Z][A-Z0-9_-]{1,31}$/.test(mapping.identifierType))) ||
      mapping.required.some(key => !ATTRIBUTES.includes(key)) ||
      new Set(mapping.required).size !== mapping.required.length ||
      (Object.prototype.hasOwnProperty.call(mapping.fields, 'identifierValue') !== (mapping.identifierType !== undefined))) {
    throw new PersonaFieldMappingError();
  }

  const configured = Object.entries(mapping.fields) as [PersonaIdentityAttribute, string][];
  if (configured.length < 3 || configured.length > ATTRIBUTES.length ||
      configured.some(([key, field]) => !ATTRIBUTES.includes(key) || typeof field !== 'string' || !FIELD_NAME.test(field)) ||
      new Set(configured.map(([, field]) => field)).size !== configured.length) {
    throw new PersonaFieldMappingError();
  }

  const fields: Record<string, string> = Object.create(null) as Record<string, string>;
  for (const [attribute, providerField] of configured) {
    const value = readAttribute(profile, attribute, mapping.identifierType, mapping.countryCode);
    if (attribute === 'identifierValue' && value === undefined) throw new PersonaFieldMappingError();
    if (value !== undefined) fields[providerField] = value;
  }

  const requiredAttributes: readonly PersonaIdentityAttribute[] = mapping.required;
  for (const required of requiredAttributes) {
    const providerField = mapping.fields[required];
    if (!providerField || !fields[providerField]) throw new PersonaFieldMappingError();
  }

  // If the supplied profile includes an address, require the configured mapping
  // to include its country to prevent sending ambiguous address components.
  if (profile.address && (!mapping.fields.addressCountryCode || profile.address.countryCode !== mapping.countryCode)) {
    throw new PersonaFieldMappingError();
  }

  return {
    transactionTypeId: mapping.transactionTypeId,
    referenceId,
    fields,
  };
}
