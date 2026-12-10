import type { CreateVerificationRequest, IdentityProfile, VerificationKind } from './contracts.js';
import type { ProviderAdapter, ProviderAdapterCheckResult, ProviderAsyncSubmissionContext, ProviderVerificationContext } from './provider-adapter.js';
import { createMtsCallbackStateToken } from './provider-callback-relay.js';
import { resolveTenantCallbackTarget, type TenantCallbackRegistry } from './tenant-callback-configuration.js';
import { clearSensitiveMemory } from './sensitive-memory.js';
import { isMtsInitialLaunchCountry, type MtsInitialLaunchCountryCode } from './mts-launch-countries.js';

export type PersonaInquiryIdentityAttribute =
  | 'givenName' | 'middleName' | 'familyName' | 'dateOfBirth'
  | 'addressLine1' | 'addressLine2' | 'addressCity' | 'addressRegion'
  | 'addressPostalCode' | 'addressCountryCode' | 'identifierValue';

export interface PersonaInquiryCountryFieldMapping {
  countryCode: MtsInitialLaunchCountryCode;
  inquiryTemplateId: string;
  fields: Readonly<Partial<Record<PersonaInquiryIdentityAttribute, string>>>;
  required: readonly PersonaInquiryIdentityAttribute[];
  identifierType?: string;
}

export interface PersonaInquiryInput {
  inquiryTemplateId: string;
  referenceId: string;
  fields?: Record<string, string>;
}

export type PersonaInquirySubmitter = (input: PersonaInquiryInput, signal?: AbortSignal) => Promise<void>;

export interface PersonaInquiryAdapterOptions {
  countryMapping: PersonaInquiryCountryFieldMapping;
  productIds: readonly string[];
  assuranceLevels: readonly string[];
  submitInquiry: PersonaInquirySubmitter;
  status?: 'enabled' | 'disabled';
  adapterKey?: string;
}

const ATTRIBUTES: readonly PersonaInquiryIdentityAttribute[] = [
  'givenName', 'middleName', 'familyName', 'dateOfBirth', 'addressLine1',
  'addressLine2', 'addressCity', 'addressRegion', 'addressPostalCode',
  'addressCountryCode', 'identifierValue',
];
const PRODUCT = /^[a-z][a-z0-9-]{1,63}$/;
const ASSURANCE = /^[a-z][a-z0-9_-]{0,31}$/;
const FIELD = /^[a-z][a-z0-9-]{0,63}$/;
const ADAPTER_KEY = /^[a-z][a-z0-9-]{1,63}$/;
const KINDS: readonly VerificationKind[] = ['government_id'];

function readAttribute(profile: IdentityProfile, key: PersonaInquiryIdentityAttribute,
  identifierType?: string, countryCode?: string): string | undefined {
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
      const matches = profile.identifiers.filter(item =>
        item.type === identifierType && item.issuingCountry === countryCode);
      return matches.length === 1 ? matches[0]?.value : undefined;
    }
  }
}

export function buildPersonaInquiryInput(
  profile: IdentityProfile,
  referenceId: string,
  mapping: PersonaInquiryCountryFieldMapping,
): PersonaInquiryInput {
  if (!mapping || !isMtsInitialLaunchCountry(mapping.countryCode) ||
      !/^itmpl_[A-Za-z0-9]+$/.test(mapping.inquiryTemplateId) ||
      !/^[A-Za-z0-9_-]{40,2048}$/.test(referenceId) ||
      !mapping.fields || typeof mapping.fields !== 'object' ||
      !Array.isArray(mapping.required) || mapping.required.length < 1 ||
      mapping.required.some((key: unknown) => typeof key !== 'string' || !ATTRIBUTES.includes(key as PersonaInquiryIdentityAttribute)) ||
      new Set(mapping.required).size !== mapping.required.length ||
      (mapping.identifierType !== undefined &&
        (typeof mapping.identifierType !== 'string' || !/^[A-Z][A-Z0-9_-]{1,31}$/.test(mapping.identifierType))) ||
      (Object.prototype.hasOwnProperty.call(mapping.fields, 'identifierValue') !== (mapping.identifierType !== undefined))) {
    throw new Error('The configured Persona Inquiry fields are unavailable.');
  }
  const requiredAttributes = mapping.required as readonly PersonaInquiryIdentityAttribute[];
  const configured = Object.entries(mapping.fields) as [PersonaInquiryIdentityAttribute, string][];
  if (configured.length < 3 || configured.length > ATTRIBUTES.length ||
      configured.some(([key, field]) => !ATTRIBUTES.includes(key) || typeof field !== 'string' || !FIELD.test(field)) ||
      new Set(configured.map(([, field]) => field)).size !== configured.length ||
      requiredAttributes.some(key => !Object.prototype.hasOwnProperty.call(mapping.fields, key))) {
    throw new Error('The configured Persona Inquiry fields are unavailable.');
  }

  const fields: Record<string, string> = Object.create(null) as Record<string, string>;
  for (const [attribute, providerField] of configured) {
    const value = readAttribute(profile, attribute, mapping.identifierType, mapping.countryCode);
    if (attribute === 'identifierValue' && value === undefined) {
      throw new Error('The configured Persona Inquiry fields are unavailable.');
    }
    if (value !== undefined) fields[providerField] = value;
  }
  for (const required of requiredAttributes) {
    const providerField = mapping.fields[required];
    if (!providerField || !fields[providerField]) {
      throw new Error('The configured Persona Inquiry fields are unavailable.');
    }
  }
  if (profile.address && (!mapping.fields.addressCountryCode ||
      profile.address.countryCode !== mapping.countryCode)) {
    throw new Error('The configured Persona Inquiry fields are unavailable.');
  }
  return { inquiryTemplateId: mapping.inquiryTemplateId, referenceId, fields };
}

/** API-created Persona Inquiry adapter. No Persona UI/session or Transaction path is exposed. */
export function createPersonaInquiryAdapter(options: PersonaInquiryAdapterOptions): ProviderAdapter & {
  readonly adapterKey: string;
  readonly countryCodes: readonly MtsInitialLaunchCountryCode[];
  readonly productIds: readonly string[];
  readonly assuranceLevels: readonly string[];
  readonly status: 'enabled' | 'disabled';
} {
  const mapping = options?.countryMapping;
  if (!mapping || !isMtsInitialLaunchCountry(mapping.countryCode) ||
      !/^itmpl_[A-Za-z0-9]+$/.test(mapping.inquiryTemplateId) ||
      !Array.isArray(options.productIds) || options.productIds.length < 1 || options.productIds.length > 64 ||
      options.productIds.some(value => typeof value !== 'string' || !PRODUCT.test(value)) ||
      new Set(options.productIds).size !== options.productIds.length ||
      !Array.isArray(options.assuranceLevels) || options.assuranceLevels.length < 1 || options.assuranceLevels.length > 16 ||
      options.assuranceLevels.some(value => typeof value !== 'string' || !ASSURANCE.test(value)) ||
      new Set(options.assuranceLevels).size !== options.assuranceLevels.length ||
      typeof options.submitInquiry !== 'function' ||
      (options.adapterKey !== undefined && (typeof options.adapterKey !== 'string' || !ADAPTER_KEY.test(options.adapterKey))) ||
      (options.status !== undefined && options.status !== 'enabled' && options.status !== 'disabled')) {
    throw new TypeError('The internal Persona Inquiry adapter configuration is invalid.');
  }

  const status = options.status ?? 'disabled';
  const adapterKey = options.adapterKey ?? 'persona-inquiry';
  const countryCodes = Object.freeze([mapping.countryCode]);
  const productIds = Object.freeze([...options.productIds]);
  const assuranceLevels = Object.freeze([...options.assuranceLevels]);
  const validateRequest = (request: CreateVerificationRequest): void => {
    if (!request || request.kind !== 'government_id' || request.subject.type !== 'individual' ||
        request.countryCode !== mapping.countryCode || request.evidence.length !== 0 || !request.identityProfile) {
      throw new Error('The submitted identity profile is not supported.');
    }
    buildPersonaInquiryInput(request.identityProfile, 'A'.repeat(256), mapping);
  };

  const adapter: ProviderAdapter & {
    readonly adapterKey: string;
    readonly countryCodes: readonly MtsInitialLaunchCountryCode[];
    readonly productIds: readonly string[];
    readonly assuranceLevels: readonly string[];
    readonly status: 'enabled' | 'disabled';
  } = {
    key: adapterKey, adapterKey, countryCodes, productIds, assuranceLevels, status,
    capabilities: Object.freeze({ countryCodes, verificationKinds: KINDS }),
    async validateEvidence(request) { validateRequest(request); },
    async verify(_request: CreateVerificationRequest, _context: ProviderVerificationContext): Promise<ProviderAdapterCheckResult> {
      throw new Error('Persona Inquiry verification requires asynchronous submission.');
    },
    async submitAsync(request: CreateVerificationRequest, context: ProviderAsyncSubmissionContext, signal?: AbortSignal): Promise<void> {
      if (status !== 'enabled') throw new Error('Persona verification is unavailable.');
      validateRequest(request);
      if (!context.callback.tenantCallbackRegistry) throw new Error('Persona Inquiry callback configuration is unavailable.');
      const target = resolveTenantCallbackTarget(
        context.callback.tenantCallbackRegistry, context.tenantId,
      );
      const stateToken = createMtsCallbackStateToken(context.callback.stateEncryptionKey, {
        callbackUrl: target.callbackUrl,
        callbackSecret: target.callbackSecret,
        correlationId: context.callback.correlationId,
        allowedCustomerCallbackHosts: target.allowedHosts,
        expiresAt: context.callback.expiresAt,
      });
      const inquiry = buildPersonaInquiryInput(request.identityProfile!, stateToken, mapping);
      try {
        await options.submitInquiry(inquiry, signal);
      } finally {
        clearSensitiveMemory(inquiry);
      }
    },
  };
  return Object.freeze(adapter);
}
