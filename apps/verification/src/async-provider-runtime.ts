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
import { createPersonaInquiryAdapter, type PersonaInquiryCountryFieldMapping } from './persona-inquiry-adapter.js';
import { createPersonaInquiryClient } from './persona-inquiry-client.js';
import { createPersonaInquiryPollClient } from './persona-inquiry-poll-client.js';
import { createPersonaWorkflowAdapter, type PersonaWorkflowCountryFieldMapping } from './persona-workflow-adapter.js';
import { createPersonaWorkflowRunClient, type PersonaWorkflowRunInput } from './persona-workflow-run-client.js';
import { createPersonaWorkflowVersionClient, type PersonaWorkflowVersion } from './persona-workflow-version-client.js';

const MAX_CONFIG_BYTES = 64 * 1024;
const COUNTRY_CODES = new Set(['NG','KE','ZA','GH','EG','UG','RW','SN']);

export function assertPersonaWorkflowTriggerFields(
  input: PersonaWorkflowRunInput,
  versions: readonly PersonaWorkflowVersion[],
): void {
  const active = versions.find(version =>
    version.status === 'published' && version.live && version.triggerType === 'trigger-api');
  if (!active) throw new Error('Persona sandbox Workflow has no live published API-trigger version.');
  const schema = new Map(active.inputs.map(field => [field.name, field]));
  const provided = new Set([...Object.keys(input.fields), input.correlationField]);
  if (schema.size < 1 || [...provided].some(name => !schema.has(name)) ||
      active.inputs.some(field => field.required && !provided.has(field.name))) {
    throw new Error('Persona Workflow trigger fields do not match the live published schema.');
  }
}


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
/**
 * Persona's former Transaction-based adapter is deliberately no longer
 * composed into the runtime. The supported integration is API-created
 * Inquiries plus signed Inquiry webhooks. Until the protected Inquiry Template
 * configuration and template-specific field mappings are installed, the
 * provider registry stays empty and fails closed.
 *
 * Legacy Transaction configuration is rejected rather than silently creating
 * Transactions through the retired integration path.
 */
export function loadPersonaDatabaseAdaptersFromEnv(
  env: NodeJS.ProcessEnv,
  apiKeyOverride?: string,
): readonly RuntimeProviderAdapter[] {
  if (env.METADUSK_PERSONA_SANDBOX_TRANSACTION_TYPE_ID !== undefined) {
    throw new Error('Unstructured Persona Transaction configuration is not supported; use the protected eight-country configuration file.');
  }
  const path = env.METADUSK_PERSONA_SANDBOX_CONFIG_FILE;
  if (path === undefined) return Object.freeze([]);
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


/**
 * Composes API-created Persona Inquiry adapters from owner-protected template
 * mappings and the sandbox API credential supplied by the AWS secret loader.
 * This is deliberately composition-only: country adapters stay disabled until
 * independent template/capability and legal/security qualification is approved.
 */
export function loadPersonaInquiryAdaptersFromEnv(
  env: NodeJS.ProcessEnv,
  apiKey?: string,
  inquiryTemplateId?: string,
): readonly RuntimeProviderAdapter[] {
  const path = env.METADUSK_PERSONA_INQUIRY_CONFIG_FILE;
  if (path === undefined) return Object.freeze([]);
  if (!apiKey || !inquiryTemplateId || !/^itmpl_[A-Za-z0-9]+$/.test(inquiryTemplateId)) {
    throw new Error('Persona Inquiry configuration requires the protected sandbox API credential and Inquiry Template ID.');
  }
  const root = exactRecord(readProtectedJsonFile(path, 'Persona Inquiry configuration'),
    ['environment', 'enabled', 'countries'], 'Persona Inquiry configuration');
  if (root.environment !== 'sandbox' || root.enabled !== false ||
      !Array.isArray(root.countries) || root.countries.length < 1 || root.countries.length > 8) {
    throw new Error('Persona Inquiry configuration is invalid or attempts to activate an unqualified route.');
  }
  const client = createPersonaInquiryClient({ apiKey, environment: 'sandbox' });
  const seen = new Set<string>();
  const adapters: RuntimeProviderAdapter[] = [];
  for (const raw of root.countries) {
    const item = exactRecord(raw,
      ['countryCode','inquiryTemplateId','fields','required','identifierType','productIds','assuranceLevels'],
      'Persona Inquiry country configuration');
    const attributes = ['givenName','middleName','familyName','dateOfBirth','addressLine1',
      'addressLine2','addressCity','addressRegion','addressPostalCode','addressCountryCode','identifierValue'] as const;
    if (typeof item.countryCode !== 'string' || !COUNTRY_CODES.has(item.countryCode) ||
        item.inquiryTemplateId !== inquiryTemplateId || seen.has(item.countryCode) ||
        !Array.isArray(item.productIds) || !Array.isArray(item.assuranceLevels) ||
        !Array.isArray(item.required) || !item.fields || typeof item.fields !== 'object' ||
        Array.isArray(item.fields) ||
        (item.identifierType !== undefined && (typeof item.identifierType !== 'string' ||
          !/^[A-Z][A-Z0-9_-]{1,31}$/.test(item.identifierType)))) {
      throw new Error('Persona Inquiry country configuration is invalid.');
    }
    const rawFields = item.fields as Record<string, unknown>;
    const fields: Partial<Record<(typeof attributes)[number], string>> = {};
    for (const [attribute, providerField] of Object.entries(rawFields)) {
      if (!(attributes as readonly string[]).includes(attribute) ||
          typeof providerField !== 'string' || !/^[a-z][a-z0-9-]{0,63}$/.test(providerField)) {
        throw new Error('Persona Inquiry country configuration is invalid.');
      }
      fields[attribute as (typeof attributes)[number]] = providerField;
    }
    if (item.required.some(value => typeof value !== 'string' ||
        !(attributes as readonly string[]).includes(value)) ||
        (Object.prototype.hasOwnProperty.call(fields, 'identifierValue') !== (item.identifierType !== undefined))) {
      throw new Error('Persona Inquiry country configuration is invalid.');
    }
    seen.add(item.countryCode);
    const mapping: PersonaInquiryCountryFieldMapping = {
      countryCode: item.countryCode as PersonaInquiryCountryFieldMapping['countryCode'],
      inquiryTemplateId,
      fields,
      required: item.required as PersonaInquiryCountryFieldMapping['required'],
      ...(typeof item.identifierType === 'string' ? { identifierType: item.identifierType } : {}),
    };
    const adapter = createPersonaInquiryAdapter({
      countryMapping: mapping,
      productIds: item.productIds as string[],
      assuranceLevels: item.assuranceLevels as string[],
      status: 'disabled',
      adapterKey: 'persona-inquiry-' + item.countryCode.toLowerCase(),
      submitInquiry: async (input, signal) => { await client.create(input, signal); },
    });
    adapters.push(adapter);
  }
  return Object.freeze(adapters);
}


/**
 * Composes custom-UI Persona API-triggered Workflow adapters from an
 * owner-protected file. The file contains the actual Workflow ID and the
 * published trigger-field mapping; routes remain disabled by default.
 */
export function loadPersonaWorkflowAdaptersFromEnv(
  env: NodeJS.ProcessEnv,
  apiKey?: string,
): readonly RuntimeProviderAdapter[] {
  const path = env.METADUSK_PERSONA_WORKFLOW_CONFIG_FILE;
  if (path === undefined) return Object.freeze([]);
  if (!apiKey || !/^persona_sandbox_[A-Za-z0-9._~-]{8,}$/.test(apiKey)) {
    throw new Error('Persona Workflow configuration requires the protected sandbox API credential.');
  }
  const root = exactRecord(readProtectedJsonFile(path, 'Persona Workflow configuration'),
    ['environment', 'enabled', 'countries'], 'Persona Workflow configuration');
  if (root.environment !== 'sandbox' || root.enabled !== false ||
      !Array.isArray(root.countries) || root.countries.length < 1 || root.countries.length > 8) {
    throw new Error('Persona Workflow configuration is invalid or attempts to activate an unqualified route.');
  }
  const client = createPersonaWorkflowRunClient({ apiKey, environment: 'sandbox' });
  const inquiryPollClient = createPersonaInquiryPollClient({ apiKey, environment: 'sandbox' });
  const versionClient = createPersonaWorkflowVersionClient({ apiKey, environment: 'sandbox' });
  const seen = new Set<string>();
  const adapters: RuntimeProviderAdapter[] = [];
  const attributes = ['givenName','middleName','familyName','dateOfBirth','addressLine1',
    'addressLine2','addressCity','addressRegion','addressPostalCode','addressCountryCode','identifierValue'] as const;
  const evidenceTypes = ['government_id_front','government_id_back','selfie','business_registration'] as const;
  for (const raw of root.countries) {
    const item = exactRecord(raw,
      ['countryCode','workflowId','inquiryTemplateId','correlationField','fields','required','evidenceFields','requiredEvidence',
        'identifierType','productIds','assuranceLevels'],
      'Persona Workflow country configuration');
    if (typeof item.countryCode !== 'string' || !COUNTRY_CODES.has(item.countryCode) || seen.has(item.countryCode) ||
        typeof item.workflowId !== 'string' || !/^wfl_[A-Za-z0-9]+$/.test(item.workflowId) ||
        typeof item.inquiryTemplateId !== 'string' || !/^itmpl_[A-Za-z0-9]+$/.test(item.inquiryTemplateId) ||
        typeof item.correlationField !== 'string' || !/^[a-z][a-z0-9_]{0,63}$/.test(item.correlationField) ||
        !Array.isArray(item.productIds) || !Array.isArray(item.assuranceLevels) ||
        !Array.isArray(item.required) || !Array.isArray(item.requiredEvidence) ||
        !item.fields || typeof item.fields !== 'object' || Array.isArray(item.fields) ||
        !item.evidenceFields || typeof item.evidenceFields !== 'object' || Array.isArray(item.evidenceFields) ||
        (item.identifierType !== undefined && (typeof item.identifierType !== 'string' ||
          !/^[A-Z][A-Z0-9_-]{1,31}$/.test(item.identifierType)))) {
      throw new Error('Persona Workflow country configuration is invalid.');
    }
    const fields: Partial<Record<(typeof attributes)[number], string>> = {};
    for (const [attribute, providerField] of Object.entries(item.fields as Record<string, unknown>)) {
      if (!(attributes as readonly string[]).includes(attribute) ||
          typeof providerField !== 'string' || !/^[a-z][a-z0-9_]{0,63}$/.test(providerField)) {
        throw new Error('Persona Workflow country configuration is invalid.');
      }
      fields[attribute as (typeof attributes)[number]] = providerField;
    }
    const evidenceFields: Partial<Record<(typeof evidenceTypes)[number], string>> = {};
    for (const [evidenceType, providerField] of Object.entries(item.evidenceFields as Record<string, unknown>)) {
      if (!(evidenceTypes as readonly string[]).includes(evidenceType) ||
          typeof providerField !== 'string' || !/^[a-z][a-z0-9_]{0,63}$/.test(providerField)) {
        throw new Error('Persona Workflow country configuration is invalid.');
      }
      evidenceFields[evidenceType as (typeof evidenceTypes)[number]] = providerField;
    }
    if (item.required.some(value => typeof value !== 'string' || !(attributes as readonly string[]).includes(value)) ||
        item.requiredEvidence.some(value => typeof value !== 'string' || !(evidenceTypes as readonly string[]).includes(value)) ||
        (Object.prototype.hasOwnProperty.call(fields, 'identifierValue') !== (item.identifierType !== undefined))) {
      throw new Error('Persona Workflow country configuration is invalid.');
    }
    seen.add(item.countryCode);
    const mapping: PersonaWorkflowCountryFieldMapping = {
      countryCode: item.countryCode as PersonaWorkflowCountryFieldMapping['countryCode'],
      workflowId: item.workflowId,
      inquiryTemplateId: item.inquiryTemplateId,
      correlationField: item.correlationField,
      fields,
      required: item.required as PersonaWorkflowCountryFieldMapping['required'],
      evidenceFields,
      requiredEvidence: item.requiredEvidence as PersonaWorkflowCountryFieldMapping['requiredEvidence'],
      ...(typeof item.identifierType === 'string' ? { identifierType: item.identifierType } : {}),
    };
    adapters.push(createPersonaWorkflowAdapter({
      countryMapping: mapping,
      productIds: item.productIds as string[],
      assuranceLevels: item.assuranceLevels as string[],
      status: 'disabled',
      adapterKey: 'persona-workflow-' + item.countryCode.toLowerCase(),
      submitWorkflow: async (input, signal) => {
        const versions = await versionClient.list(input.workflowId, signal);
        assertPersonaWorkflowTriggerFields(input, versions);
        return (await client.trigger(input, signal)).workflowRunId;
      },
      pollWorkflow: async (workflowRunId, inquiryNote, signal) => {
        const inquiry = await inquiryPollClient.poll(inquiryNote, mapping.inquiryTemplateId, signal);
        if (inquiry.found) return {
          status: inquiry.status,
          ...(inquiry.status === 'completed' ? { outcome: inquiry.outcome ?? 'not_verified' as const } : {}),
        };
        // If the workflow itself ended without creating the correlated Inquiry,
        // stop waiting and fail closed. A pending Inquiry remains processing.
        return client.retrieve(workflowRunId, signal);
      },
    }));
  }
  return Object.freeze(adapters);
}
