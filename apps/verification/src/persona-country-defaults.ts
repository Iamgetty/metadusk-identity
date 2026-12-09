import type { PersonaCountryFieldMapping, PersonaIdentityAttribute } from './persona-database-fields.js';
import { MTS_INITIAL_LAUNCH_COUNTRIES, type MtsInitialLaunchCountryCode } from './mts-launch-countries.js';

/**
 * Persona's published Database Verification API guide defines this common
 * field vocabulary. Country-specific requiredness and identifier coverage
 * must be supplied by the configured verification workflow; these defaults
 * intentionally do not guess a national-ID-to-provider-field mapping.
 */
const PERSONA_DATABASE_FIELDS = Object.freeze({
  givenName: 'name_first',
  middleName: 'name_middle',
  familyName: 'name_last',
  dateOfBirth: 'birthdate',
  addressLine1: 'address_street_1',
  addressLine2: 'address_street_2',
  addressCity: 'address_city',
  addressRegion: 'address_subdivision',
  addressPostalCode: 'address_postal_code',
  addressCountryCode: 'address_country_code',
} satisfies Partial<Record<PersonaIdentityAttribute, string>>);

const BASE_REQUIRED: readonly PersonaIdentityAttribute[] = Object.freeze([
  'givenName',
  'familyName',
  'dateOfBirth',
  'addressCountryCode',
]);

/**
 * Create all eight country-isolated route mappings from one organisation's
 * configured Persona Database Verification Transaction Type ID.
 *
 * A Transaction Type defines the field schema; the same type can be reused
 * across country routes when its associated Workflow branches on
 * address_country_code. A different ID can be supplied per country through
 * the protected runtime file if the organisation has separate workflows.
 *
 * National identifiers are deliberately not mapped here. Persona's public
 * country guides describe accepted identifier kinds but the API's actual
 * field key is determined by the configured Transaction Type field schema.
 */
export function createPersonaEightCountryDefaultMappings(
  transactionTypeId: string,
): readonly PersonaCountryFieldMapping[] {
  if (typeof transactionTypeId !== 'string' ||
      !/^[A-Za-z0-9_-]{3,128}$/.test(transactionTypeId)) {
    throw new TypeError('Persona transaction type ID is invalid.');
  }

  return Object.freeze(MTS_INITIAL_LAUNCH_COUNTRIES.map(({ code }) => Object.freeze({
    countryCode: code as MtsInitialLaunchCountryCode,
    transactionTypeId,
    fields: PERSONA_DATABASE_FIELDS,
    required: BASE_REQUIRED,
  })));
}

export const PERSONA_DATABASE_FIELD_KEYS = PERSONA_DATABASE_FIELDS;

/**
 * National-identifier choices explicitly named in Persona's public
 * off-the-shelf Database Verification country guides. These are UI/input
 * descriptors only; they are not assumed to be Persona API field keys.
 */
export const PERSONA_DOCUMENTED_COUNTRY_IDENTIFIER_INPUTS = Object.freeze({
  NG: Object.freeze([
    "Driver's License Number",
    'Voter Identification Number',
    'Bank Verification Number (BVN)',
    'National Identity Number (NIN)',
    'Virtual National Identity Number (VNIN)',
  ]),
  KE: Object.freeze([
    'Kitambulisho',
    'Passport Number',
    'Alien Card Number',
  ]),
  ZA: Object.freeze([
    'South African Identification Number',
  ]),
  GH: Object.freeze([]),
  EG: Object.freeze([]),
  UG: Object.freeze([]),
  RW: Object.freeze([]),
  SN: Object.freeze([]),
});
