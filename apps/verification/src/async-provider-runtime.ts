import { constants as fsConstants, closeSync, fstatSync, openSync, readFileSync } from 'node:fs';
import { isAbsolute } from 'node:path';
import type { SmileIdConfiguration } from './smile-id-auth.js';
import { createSmileIdWebApiAdapter } from './smile-id-webapi-adapter.js';
import type { RuntimeProviderAdapter } from './provider-runtime-registry.js';
import { resolveTenantCallbackTarget, type TenantCallbackRegistry, type TenantCallbackRegistration } from './tenant-callback-configuration.js';
import type { VerificationKind, VerificationEvidenceType } from './contracts.js';
import type { AfricanCountryCode } from './country-coverage.js';
import { loadPersonaSandboxConfiguration } from './persona-sandbox-configuration.js';
import { createPersonaTransactionClient } from './persona-transaction-client.js';
import { createPersonaDatabaseAdapter } from './persona-database-adapter.js';
import { createPersonaEightCountryDefaultMappings } from './persona-country-defaults.js';

const MAX_CONFIG_BYTES = 64 * 1024;
const COUNTRY_CODES = new Set(['NG','KE','ZA','GH','EG','UG','RW','SN']);

function readProtectedJsonFile(path: string, label: string): unknown {
  if (!isAbsolute(path) || path.length > 4096 || path.includes(String.fromCharCode(0))) {
    throw new Error(label + ' must be an absolute path.');
  }
  let descriptor: number | undefined;
  let bytes: Buffer | undefined;
  try {
    descriptor = openSync(path, fsConstants.O_RDONLY | (fsConstants.O_NOFOLLOW ?? 0));
    const metadata = fstatSync(descriptor);
    const uid = typeof process.getuid === 'function' ? process.getuid() : undefined;
    if (!metadata.isFile() || metadata.size < 2 || metadata.size > MAX_CONFIG_BYTES ||
        ![0o400, 0o600].includes(metadata.mode & 0o777) ||
        (uid !== undefined && metadata.uid !== uid)) {
      throw new Error(label + ' file permissions or metadata are invalid.');
    }
    bytes = readFileSync(descriptor);
    if (bytes.length < 2 || bytes.length > MAX_CONFIG_BYTES) throw new Error(label + ' file size is invalid.');
    try { return JSON.parse(bytes.toString('utf8')) as unknown; }
    catch { throw new Error(label + ' file must contain valid JSON.'); }
  } finally {
    bytes?.fill(0);
    if (descriptor !== undefined) closeSync(descriptor);
  }
}

function exactRecord(value: unknown, keys: readonly string[], label: string): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error(label + ' schema is invalid.');
  const record = value as Record<string, unknown>;
  if (Object.keys(record).some(key => !keys.includes(key))) throw new Error(label + ' contains unknown fields.');
  return record;
}

function readAdapterOptions(value: unknown) {
  const record = exactRecord(value,
    ['adapterKey','countryCodes','productIds','assuranceLevels','verificationKinds','jobType','imageTypeIds','partnerActivationConfirmed','partnerEvidenceRef','partnerConfirmedAt','partnerConfirmedBy'],
    'Async adapter configuration');
  if (typeof record.adapterKey !== 'string' ||
      (record.partnerActivationConfirmed !== undefined && record.partnerActivationConfirmed !== true) ||
      (record.partnerEvidenceRef !== undefined && (typeof record.partnerEvidenceRef !== 'string' ||
        !/^[A-Za-z0-9][A-Za-z0-9._:/-]{7,255}$/.test(record.partnerEvidenceRef))) ||
      (record.partnerConfirmedAt !== undefined && (typeof record.partnerConfirmedAt !== 'string' ||
        !Number.isFinite(Date.parse(record.partnerConfirmedAt)) ||
        new Date(record.partnerConfirmedAt).toISOString() !== record.partnerConfirmedAt)) ||
      (record.partnerConfirmedBy !== undefined && record.partnerConfirmedBy !== 'partner_admin') ||
      !Array.isArray(record.countryCodes) || !record.countryCodes.every(v => typeof v === 'string' && COUNTRY_CODES.has(v)) ||
      !Array.isArray(record.productIds) || !record.productIds.every(v => typeof v === 'string') ||
      !Array.isArray(record.assuranceLevels) || !record.assuranceLevels.every(v => typeof v === 'string') ||
      !Array.isArray(record.verificationKinds) || !record.verificationKinds.every(v => typeof v === 'string') ||
      (record.jobType !== 2 && record.jobType !== 4)) {
    throw new Error('Async adapter configuration is invalid.');
  }
  const imageTypes = exactRecord(record.imageTypeIds, [
    'government_id_front','government_id_back','selfie','business_registration',
  ], 'Async adapter image mapping');
  for (const value of Object.values(imageTypes)) {
    if (value !== 0 && value !== 2) throw new Error('Async adapter image mapping is invalid.');
  }
  return {
    adapterKey: record.adapterKey,
    countryCodes: record.countryCodes as AfricanCountryCode[],
    productIds: record.productIds as string[],
    assuranceLevels: record.assuranceLevels as string[],
    verificationKinds: record.verificationKinds as VerificationKind[],
    jobType: record.jobType as 2 | 4,
    imageTypeIds: imageTypes as Partial<Record<VerificationEvidenceType, 0 | 2>>,
    partnerActivationConfirmed: record.partnerActivationConfirmed,
    partnerEvidenceRef: record.partnerEvidenceRef,
    partnerConfirmedAt: record.partnerConfirmedAt,
    partnerConfirmedBy: record.partnerConfirmedBy,
  };
}

function readTenantRegistry(value: unknown): TenantCallbackRegistry {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Tenant callback registry is invalid.');
  const registry = value as Record<string, unknown>;
  const ids = Object.keys(registry);
  if (ids.length < 1 || ids.length > 256) throw new Error('Tenant callback registry must contain 1 to 256 tenants.');
  const normalized: Record<string, TenantCallbackRegistration> = Object.create(null) as Record<string, TenantCallbackRegistration>;
  for (const tenantId of ids) {
    const target = resolveTenantCallbackTarget(registry as TenantCallbackRegistry, tenantId);
    normalized[tenantId] = Object.freeze({
      callbackUrl: target.callbackUrl,
      callbackSecret: target.callbackSecret,
      allowedHosts: target.allowedHosts,
    });
  }
  return Object.freeze(normalized);
}

function readMtsCallbackOrigin(value: string | undefined): { baseUrl: string; allowedHosts: readonly string[] } {
  if (!value || value.length > 2048 || value.trim() !== value) throw new Error('METADUSK_CALLBACK_BASE_URL is required.');
  let url: URL;
  try { url = new URL(value); } catch { throw new Error('METADUSK_CALLBACK_BASE_URL is invalid.'); }
  if (url.protocol !== 'https:' || url.port !== '' || url.username || url.password ||
      url.pathname !== '/' || url.search || url.hash) {
    throw new Error('METADUSK_CALLBACK_BASE_URL must be an HTTPS origin without a path, query or fragment.');
  }
  return { baseUrl: url.origin, allowedHosts: Object.freeze([url.hostname.toLowerCase()]) };
}

export interface AsyncProviderRuntimeDependencies {
  providerAdapters: readonly RuntimeProviderAdapter[];
  tenantCallbackRegistry: TenantCallbackRegistry;
  mtsCallbackBaseUrl: string;
  allowedMtsCallbackHosts: readonly string[];
}

/**
 * Loads only operator-protected metadata and callback registrations. The
 * provider adapter is deliberately constructed disabled; enabling a country
 * or provider route requires a separate reviewed code/release decision.
 */
export function loadAsyncProviderRuntimeFromEnv(
  env: NodeJS.ProcessEnv,
  configuration: SmileIdConfiguration | undefined,
): AsyncProviderRuntimeDependencies | undefined {
  const adapterPath = env.METADUSK_ASYNC_ADAPTER_CONFIG_FILE;
  const tenantPath = env.METADUSK_TENANT_CALLBACKS_FILE;
  const callbackOrigin = env.METADUSK_CALLBACK_BASE_URL;
  const supplied = [adapterPath, tenantPath, callbackOrigin].filter(value => value !== undefined).length;
  if (supplied === 0) return undefined;
  if (supplied !== 3) throw new Error('Async provider runtime requires adapter config, tenant callbacks and MTS callback origin together.');
  if (!configuration || configuration.environment !== 'sandbox') {
    throw new Error('Async provider runtime requires sandbox credentials.');
  }
  const adapterOptions = readAdapterOptions(readProtectedJsonFile(adapterPath!, 'Async adapter configuration'));
  const tenantCallbackRegistry = readTenantRegistry(readProtectedJsonFile(tenantPath!, 'Tenant callback registry'));
  const callback = readMtsCallbackOrigin(callbackOrigin);
  const enabledValue = env.METADUSK_ASYNC_ADAPTER_ENABLED ?? 'false';
  if (enabledValue !== 'true' && enabledValue !== 'false') {
    throw new Error('METADUSK_ASYNC_ADAPTER_ENABLED must be true or false.');
  }
  const activationEvidenceIsCurrent =
    adapterOptions.partnerActivationConfirmed === true &&
    typeof adapterOptions.partnerEvidenceRef === 'string' &&
    typeof adapterOptions.partnerConfirmedAt === 'string' &&
    adapterOptions.partnerConfirmedBy === 'partner_admin' &&
    Date.parse(adapterOptions.partnerConfirmedAt) <= Date.now() &&
    Date.now() - Date.parse(adapterOptions.partnerConfirmedAt) <= 365 * 24 * 60 * 60 * 1000;
  if (enabledValue === 'true' && !activationEvidenceIsCurrent) {
    throw new Error('Enabling the Smile ID async adapter requires current partner-admin evidence for the exact job and image mapping.');
  }
  const adapter = createSmileIdWebApiAdapter({
    ...adapterOptions,
    configuration,
    status: enabledValue === 'true' ? 'enabled' : 'disabled',
  });
  return Object.freeze({
    providerAdapters: Object.freeze([adapter]),
    tenantCallbackRegistry,
    mtsCallbackBaseUrl: callback.baseUrl,
    allowedMtsCallbackHosts: callback.allowedHosts,
  });
}


/**
 * Constructs eight country-isolated Persona adapter instances. Operators may
 * supply either the full owner-protected country configuration file or a
 * protected shared Transaction Type ID plus an in-memory sandbox API key.
 * The defaults path always composes disabled routes; the full file path can
 * activate only after all eight countries pass the qualification gate. No
 * provider request is made during configuration loading. Sandbox only.
 */
export function loadPersonaDatabaseAdaptersFromEnv(
  env: NodeJS.ProcessEnv,
  apiKeyOverride?: string,
): readonly RuntimeProviderAdapter[] {
  const path = env.METADUSK_PERSONA_SANDBOX_CONFIG_FILE;
  if (path === undefined) {
    const transactionTypeId = env.METADUSK_PERSONA_SANDBOX_TRANSACTION_TYPE_ID;
    if (transactionTypeId === undefined) return Object.freeze([]);
    if (apiKeyOverride === undefined) {
      throw new Error('Persona default sandbox routes require the sandbox API key from protected secret storage.');
    }
    const mappings = createPersonaEightCountryDefaultMappings(transactionTypeId);
    const client = createPersonaTransactionClient({
      environment: 'sandbox',
      apiKey: apiKeyOverride,
    });
    return Object.freeze(mappings.map(mapping =>
      createPersonaDatabaseAdapter({
        countryMapping: mapping,
        productIds: ['kyc'],
        assuranceLevels: ['standard'],
        adapterKey: 'persona-database-' + mapping.countryCode.toLowerCase(),
        status: 'disabled',
        submitTransaction: (input, signal) => client.submit(input, signal),
      }),
    ));
  }
  const configuration = loadPersonaSandboxConfiguration(path, apiKeyOverride);
  const client = createPersonaTransactionClient({
    environment: configuration.environment,
    apiKey: configuration.apiKey,
  });
  return Object.freeze(configuration.countries.map(({ mapping }) =>
    createPersonaDatabaseAdapter({
      countryMapping: mapping,
      productIds: ['kyc'],
      assuranceLevels: ['standard'],
      adapterKey: 'persona-database-' + mapping.countryCode.toLowerCase(),
      status: configuration.enabled ? 'enabled' : 'disabled',
      submitTransaction: (input, signal) => client.submit(input, signal),
    }),
  ));
}
