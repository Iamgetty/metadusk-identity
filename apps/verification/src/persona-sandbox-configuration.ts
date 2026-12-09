import { constants as fsConstants, closeSync, fstatSync, openSync, readFileSync } from 'node:fs';
import { isAbsolute } from 'node:path';
import type { PersonaCountryFieldMapping } from './persona-database-fields.js';
import {
  evaluatePersonaLaunchReadiness,
  type PersonaCountryQualification,
  type PersonaCountryQualificationState,
} from './persona-country-readiness.js';
import { MTS_INITIAL_LAUNCH_COUNTRIES, type MtsInitialLaunchCountryCode } from './mts-launch-countries.js';

const MAX_CONFIG_BYTES = 64 * 1024;
const ATTRIBUTES = new Set([
  'givenName', 'middleName', 'familyName', 'dateOfBirth',
  'addressLine1', 'addressLine2', 'addressCity', 'addressRegion',
  'addressPostalCode', 'addressCountryCode', 'identifierValue',
]);
const FIELD_NAME = /^[a-z][a-z0-9_]{0,63}$/;
const TRANSACTION_TYPE_ID = /^[A-Za-z0-9_-]{1,128}$/;

export interface PersonaSandboxCountryConfiguration {
  mapping: PersonaCountryFieldMapping;
  qualification: PersonaCountryQualification;
}

export interface PersonaSandboxConfiguration {
  environment: 'sandbox';
  enabled: boolean;
  apiKey: string;
  countries: readonly PersonaSandboxCountryConfiguration[];
  readiness: ReturnType<typeof evaluatePersonaLaunchReadiness>;
}

function record(value: unknown, keys: readonly string[], label: string): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error(label + ' is invalid.');
  const result = value as Record<string, unknown>;
  if (Object.keys(result).some(key => !keys.includes(key))) throw new Error(label + ' contains unknown fields.');
  return result;
}

function readQualification(value: unknown, countryCode: MtsInitialLaunchCountryCode): PersonaCountryQualification {
  const item = record(value, ['state', 'evidenceRef', 'confirmedAt', 'confirmedBy'], 'Persona country qualification');
  const state = item.state as PersonaCountryQualificationState;
  if (!['not_assessed', 'coverage_confirmed', 'sandbox_qualified', 'production_approved'].includes(state)) {
    throw new Error('Persona country qualification is invalid.');
  }
  return {
    countryCode,
    state,
    ...(item.evidenceRef === undefined ? {} : { evidenceRef: item.evidenceRef as string }),
    ...(item.confirmedAt === undefined ? {} : { confirmedAt: item.confirmedAt as string }),
    ...(item.confirmedBy === undefined ? {} : { confirmedBy: item.confirmedBy as NonNullable<PersonaCountryQualification['confirmedBy']> }),
  };
}

function readCountry(value: unknown): PersonaSandboxCountryConfiguration {
  const item = record(value, ['countryCode', 'transactionTypeId', 'fields', 'required', 'identifierType', 'qualification'], 'Persona country configuration');
  if (typeof item.countryCode !== 'string' ||
      !MTS_INITIAL_LAUNCH_COUNTRIES.some(country => country.code === item.countryCode)) {
    throw new Error('Persona country configuration is outside the MTS launch scope.');
  }
  const countryCode = item.countryCode as MtsInitialLaunchCountryCode;
  if (typeof item.transactionTypeId !== 'string' || !TRANSACTION_TYPE_ID.test(item.transactionTypeId)) {
    throw new Error('Persona transaction type configuration is invalid.');
  }
  const fieldsRecord = record(item.fields, [...ATTRIBUTES], 'Persona field mapping');
  const entries = Object.entries(fieldsRecord);
  if (entries.length < 3 || entries.length > ATTRIBUTES.size ||
      entries.some(([attribute, field]) => !ATTRIBUTES.has(attribute) ||
        typeof field !== 'string' || !FIELD_NAME.test(field)) ||
      new Set(entries.map(([, field]) => field)).size !== entries.length) {
    throw new Error('Persona field mapping is invalid.');
  }
  if (!Array.isArray(item.required) || item.required.length < 1 ||
      item.required.some(attribute => typeof attribute !== 'string' || !ATTRIBUTES.has(attribute)) ||
      new Set(item.required).size !== item.required.length ||
      item.required.some(attribute => !Object.prototype.hasOwnProperty.call(fieldsRecord, attribute))) {
    throw new Error('Persona required-field mapping is invalid.');
  }
  if (item.identifierType !== undefined &&
      (typeof item.identifierType !== 'string' || !/^[A-Z][A-Z0-9_-]{1,31}$/.test(item.identifierType))) {
    throw new Error('Persona identifier mapping is invalid.');
  }
  if (Object.prototype.hasOwnProperty.call(fieldsRecord, 'identifierValue') !== (item.identifierType !== undefined) ||
      (Object.prototype.hasOwnProperty.call(fieldsRecord, 'identifierValue') &&
        (!Array.isArray(item.required) || !item.required.includes('identifierValue')))) {
    throw new Error('Persona identifier mapping is incomplete.');
  }
  return {
    mapping: {
      countryCode,
      transactionTypeId: item.transactionTypeId,
      fields: Object.freeze(fieldsRecord as PersonaCountryFieldMapping['fields']),
      required: Object.freeze([...(item.required as PersonaCountryFieldMapping['required'])]),
      ...(item.identifierType === undefined ? {} : { identifierType: item.identifierType as string }),
    },
    qualification: readQualification(item.qualification, countryCode),
  };
}

/**
 * Reads operator-protected Persona sandbox configuration. This deliberately
 * uses the same owner-only 0400/0600 file model as the existing MTS async
 * runtime; it does not fetch secrets, make provider calls, or register routes.
 */
export function loadPersonaSandboxConfiguration(path: string, apiKeyOverride?: string): PersonaSandboxConfiguration {
  if (!isAbsolute(path) || path.length > 4096 || path.includes(String.fromCharCode(0))) {
    throw new Error('Persona sandbox configuration path is invalid.');
  }
  let descriptor: number | undefined;
  let bytes: Buffer | undefined;
  let parsed: unknown;
  try {
    descriptor = openSync(path, fsConstants.O_RDONLY | (fsConstants.O_NOFOLLOW ?? 0));
    const metadata = fstatSync(descriptor);
    const uid = typeof process.getuid === 'function' ? process.getuid() : undefined;
    if (!metadata.isFile() || metadata.size < 2 || metadata.size > MAX_CONFIG_BYTES ||
        ![0o400, 0o600].includes(metadata.mode & 0o777) ||
        (uid !== undefined && metadata.uid !== uid)) {
      throw new Error('Persona sandbox configuration file permissions or metadata are invalid.');
    }
    bytes = readFileSync(descriptor);
    if (bytes.length < 2 || bytes.length > MAX_CONFIG_BYTES) throw new Error('Persona sandbox configuration size is invalid.');
    try { parsed = JSON.parse(bytes.toString('utf8')) as unknown; }
    catch { throw new Error('Persona sandbox configuration JSON is invalid.'); }
  } finally {
    bytes?.fill(0);
    if (descriptor !== undefined) closeSync(descriptor);
  }

  const root = record(parsed, ['environment', 'enabled', 'apiKey', 'countries'], 'Persona sandbox configuration');
  const apiKey = apiKeyOverride ?? root.apiKey;
  if ((apiKeyOverride !== undefined && root.apiKey !== undefined) ||
      root.environment !== 'sandbox' || typeof root.enabled !== 'boolean' ||
      typeof apiKey !== 'string' || apiKey.length < 24 || apiKey.length > 4096 ||
      !/^persona_sandbox_[A-Za-z0-9._~-]+$/.test(apiKey) ||
      !Array.isArray(root.countries) || root.countries.length !== MTS_INITIAL_LAUNCH_COUNTRIES.length) {
    throw new Error('Persona sandbox configuration is invalid.');
  }
  const countries = root.countries.map(readCountry);
  const qualifications = countries.map(country => country.qualification);
  const readiness = evaluatePersonaLaunchReadiness(qualifications);
  const expected = MTS_INITIAL_LAUNCH_COUNTRIES.map(country => country.code);
  if (new Set(countries.map(country => country.mapping.countryCode)).size !== expected.length ||
      expected.some(code => !countries.some(country => country.mapping.countryCode === code))) {
    throw new Error('Persona configuration must contain exactly one mapping for each of the eight MTS countries.');
  }
  if (root.enabled && !readiness.canEnableSandboxLaunch) {
    throw new Error('Persona sandbox activation requires all eight countries to be sandbox-qualified.');
  }
  return Object.freeze({
    environment: 'sandbox',
    enabled: root.enabled,
    apiKey,
    countries: Object.freeze(countries),
    readiness,
  });
}
