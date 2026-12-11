export interface IdentityProfileAddress {
  line1: string;
  line2?: string;
  city: string;
  region?: string;
  postalCode?: string;
  countryCode: string;
}

export interface IdentityProfileIdentifier {
  type: string;
  value: string;
  issuingCountry: string;
}

/**
 * Provider-neutral identity attributes supplied by an authenticated customer.
 * These values are request-scoped and must never be logged, persisted or
 * returned to the customer in provider payload form.
 */
export interface IdentityProfile {
  givenName: string;
  middleName?: string;
  familyName: string;
  dateOfBirth: string;
  address?: IdentityProfileAddress;
  identifiers?: readonly IdentityProfileIdentifier[];
}

const NAME = /^[\p{L}\p{M}][\p{L}\p{M} .'-]{0,99}$/u;
const COUNTRY = /^[A-Z]{2}$/;
const IDENTIFIER_TYPE = /^[A-Z][A-Z0-9_-]{0,63}$/;

export class IdentityProfileValidationError extends Error {
  constructor() {
    super('The identity profile is invalid.');
    this.name = 'IdentityProfileValidationError';
  }
}

function record(value: unknown): value is Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function exactKeys(value: Record<string, unknown>, allowed: readonly string[]): boolean {
  return Object.keys(value).every(key => allowed.includes(key));
}

function text(value: unknown, max: number): value is string {
  return typeof value === 'string' && value.length > 0 && value.length <= max &&
    value.trim() === value && !/[\u0000-\u001f\u007f]/.test(value);
}

function name(value: unknown, optional = false): value is string {
  return optional && value === undefined || text(value, 100) && NAME.test(value);
}

function readAddress(value: unknown): IdentityProfileAddress {
  if (!record(value) || !exactKeys(value, ['line1', 'line2', 'city', 'region', 'postalCode', 'countryCode']) ||
      !text(value.line1, 160) || !text(value.city, 100) ||
      (value.line2 !== undefined && !text(value.line2, 160)) ||
      (value.region !== undefined && !text(value.region, 100)) ||
      (value.postalCode !== undefined && !text(value.postalCode, 32)) ||
      typeof value.countryCode !== 'string' || !COUNTRY.test(value.countryCode)) {
    throw new IdentityProfileValidationError();
  }
  return {
    line1: value.line1,
    ...(typeof value.line2 === 'string' ? { line2: value.line2 } : {}),
    city: value.city,
    ...(typeof value.region === 'string' ? { region: value.region } : {}),
    ...(typeof value.postalCode === 'string' ? { postalCode: value.postalCode } : {}),
    countryCode: value.countryCode,
  };
}

function readIdentifiers(value: unknown): IdentityProfileIdentifier[] {
  if (!Array.isArray(value) || value.length < 1 || value.length > 4) {
    throw new IdentityProfileValidationError();
  }
  const seen = new Set<string>();
  return value.map(item => {
    if (!record(item) || !exactKeys(item, ['type', 'value', 'issuingCountry']) ||
        typeof item.type !== 'string' || !IDENTIFIER_TYPE.test(item.type) ||
        !text(item.value, 128) || typeof item.issuingCountry !== 'string' ||
        !COUNTRY.test(item.issuingCountry) || seen.has(item.type + ':' + item.issuingCountry)) {
      throw new IdentityProfileValidationError();
    }
    seen.add(item.type + ':' + item.issuingCountry);
    return { type: item.type, value: item.value, issuingCountry: item.issuingCountry };
  });
}

/**
 * Validates and copies only known identity attributes. Country-specific
 * mandatory-field rules intentionally belong to the approved verification
 * route configuration, not to this provider-neutral transport schema.
 */
export function validateIdentityProfile(value: unknown, now: Date = new Date()): IdentityProfile {
  if (!record(value) ||
      !exactKeys(value, ['givenName', 'middleName', 'familyName', 'dateOfBirth', 'address', 'identifiers']) ||
      !name(value.givenName) || !name(value.familyName) || !name(value.middleName, true) ||
      typeof value.dateOfBirth !== 'string' ||
      !/^\d{4}-\d{2}-\d{2}$/.test(value.dateOfBirth) ||
      !Number.isFinite(Date.parse(value.dateOfBirth + 'T00:00:00.000Z')) ||
      new Date(value.dateOfBirth + 'T00:00:00.000Z').toISOString().slice(0, 10) !== value.dateOfBirth ||
      !Number.isFinite(now.getTime()) || new Date(value.dateOfBirth + 'T00:00:00.000Z').getTime() > now.getTime()) {
    throw new IdentityProfileValidationError();
  }
  return {
    givenName: value.givenName,
    ...(typeof value.middleName === 'string' ? { middleName: value.middleName } : {}),
    familyName: value.familyName,
    dateOfBirth: value.dateOfBirth,
    ...(value.address === undefined ? {} : { address: readAddress(value.address) }),
    ...(value.identifiers === undefined ? {} : { identifiers: readIdentifiers(value.identifiers) }),
  };
}
