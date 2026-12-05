import { MIVC_INITIAL_LAUNCH_COUNTRIES, type MivcLaunchCountryCode } from './launch-markets.js';

const API_ORIGIN = 'https://api.smileidentity.com';
const MAX_RESPONSE_BYTES = 256 * 1024;
const REQUEST_TIMEOUT_MS = 10_000;

export interface SmileIdPublicIdType {
  country: MivcLaunchCountryCode;
  label: string;
  regex: string;
  requiredFields: readonly string[];
  type: string;
  bankCode?: string;
}

export interface SmileIdPublicDocumentSubtype {
  id: string;
  name: string;
  example: readonly string[];
  format: number;
  hasBack: boolean;
  displayStandalone: boolean;
}

export interface SmileIdPublicDocumentType {
  code: string;
  name: string;
  example: readonly string[];
  hasBack: boolean;
  format?: number;
  subTypes?: readonly SmileIdPublicDocumentSubtype[];
}

export interface SmileIdPublicDocumentCountry {
  code: MivcLaunchCountryCode;
  name: string;
  continent: string;
}

export interface SmileIdPublicCatalogue {
  countryCode: MivcLaunchCountryCode;
  idTypes: readonly SmileIdPublicIdType[];
  documents: {
    country: SmileIdPublicDocumentCountry;
    idTypes: readonly SmileIdPublicDocumentType[];
  } | null;
  retrievedAt: string;
}

export class SmileIdPublicCatalogueError extends Error {
  constructor() {
    super('Smile ID public catalogue could not be retrieved or validated.');
    this.name = 'SmileIdPublicCatalogueError';
  }
}

function isLaunchCountry(value: string): value is MivcLaunchCountryCode {
  return MIVC_INITIAL_LAUNCH_COUNTRIES.some(country => country.code === value);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

async function readBoundedJson(response: Response): Promise<unknown> {
  const contentType = response.headers.get('content-type') ?? '';
  const contentLength = response.headers.get('content-length');
  if (!response.ok ||
      !/^application\/(?:[a-z0-9.+-]+\+)?json(?:\s*;|$)/i.test(contentType) ||
      (contentLength !== null &&
        (!/^\d+$/.test(contentLength) || Number(contentLength) > MAX_RESPONSE_BYTES)) ||
      !response.body) {
    await response.body?.cancel().catch(() => undefined);
    throw new SmileIdPublicCatalogueError();
  }

  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > MAX_RESPONSE_BYTES) {
        value.fill(0);
        await reader.cancel().catch(() => undefined);
        throw new SmileIdPublicCatalogueError();
      }
      chunks.push(value);
    }
    if (total === 0) throw new SmileIdPublicCatalogueError();
    const bytes = new Uint8Array(total);
    let offset = 0;
    for (const chunk of chunks) {
      bytes.set(chunk, offset);
      offset += chunk.byteLength;
    }
    try {
      return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)) as unknown;
    } catch {
      throw new SmileIdPublicCatalogueError();
    } finally {
      bytes.fill(0);
    }
  } finally {
    for (const chunk of chunks) chunk.fill(0);
    reader.releaseLock();
  }
}

function parseIdTypes(value: unknown, countryCode: MivcLaunchCountryCode): readonly SmileIdPublicIdType[] {
  if (!isRecord(value) || !Array.isArray(value.id_types) || value.id_types.length > 500) {
    throw new SmileIdPublicCatalogueError();
  }
  const seen = new Set<string>();
  return Object.freeze(value.id_types.map((entry: unknown) => {
    if (!isRecord(entry) ||
        entry.country !== countryCode ||
        typeof entry.type !== 'string' || !/^[A-Z][A-Z0-9_-]{0,63}$/.test(entry.type) ||
        typeof entry.label !== 'string' || entry.label.length < 1 || entry.label.length > 160 ||
        typeof entry.regex !== 'string' || entry.regex.length > 512 ||
        !Array.isArray(entry.required_fields) || entry.required_fields.length > 64 ||
        !entry.required_fields.every((field: unknown) => typeof field === 'string' && /^[a-z][a-z0-9_]{0,63}$/.test(field)) ||
        (entry.bank_code !== undefined && typeof entry.bank_code !== 'string')) {
      throw new SmileIdPublicCatalogueError();
    }
    const uniqueKey = JSON.stringify([entry.type, entry.regex, entry.required_fields, entry.bank_code ?? null]);
    if (seen.has(uniqueKey)) throw new SmileIdPublicCatalogueError();
    seen.add(uniqueKey);
    return Object.freeze({
      country: countryCode,
      type: entry.type,
      label: entry.label,
      regex: entry.regex,
      requiredFields: Object.freeze([...entry.required_fields] as string[]),
      ...(entry.bank_code === undefined ? {} : { bankCode: entry.bank_code }),
    });
  }));
}

function parseDocuments(value: unknown, countryCode: MivcLaunchCountryCode): SmileIdPublicCatalogue['documents'] {
  if (!isRecord(value) || !Array.isArray(value.valid_documents) || value.valid_documents.length > 300) {
    throw new SmileIdPublicCatalogueError();
  }
  const matches = value.valid_documents.filter((entry: unknown) =>
    isRecord(entry) && isRecord(entry.country) && entry.country.code === countryCode);
  if (matches.length === 0) return null;
  if (matches.length !== 1) throw new SmileIdPublicCatalogueError();

  const entry = matches[0] as Record<string, unknown>;
  const country = entry.country as Record<string, unknown>;
  if (typeof country.name !== 'string' || country.name.length < 1 || country.name.length > 160 ||
      typeof country.continent !== 'string' || country.continent.length > 80 ||
      !Array.isArray(entry.id_types) || entry.id_types.length > 200) {
    throw new SmileIdPublicCatalogueError();
  }
  const seen = new Set<string>();
  const idTypes: SmileIdPublicDocumentType[] = entry.id_types.map((item: unknown): SmileIdPublicDocumentType => {
    if (!isRecord(item) ||
        typeof item.code !== 'string' ||
        (!(item.code === '' && item.name === 'Others') && !/^[A-Z][A-Z0-9_-]{0,63}$/.test(item.code)) ||
        seen.has(item.code) ||
        typeof item.name !== 'string' || item.name.length < 1 || item.name.length > 160 ||
        !Array.isArray(item.example) || item.example.length > 20 ||
        !item.example.every((example: unknown) => typeof example === 'string' && example.length <= 160) ||
        typeof item.has_back !== 'boolean' ||
        (item.format !== undefined && (typeof item.format !== 'number' || !Number.isInteger(item.format) || item.format < 0 || item.format > 100)) ||
        (item.sub_types !== undefined && (!Array.isArray(item.sub_types) || item.sub_types.length > 100))) {
      throw new SmileIdPublicCatalogueError();
    }
    seen.add(item.code);
    const subTypes: SmileIdPublicDocumentSubtype[] | undefined = (item.sub_types as unknown[] | undefined)?.map((subtype: unknown): SmileIdPublicDocumentSubtype => {
      if (!isRecord(subtype) ||
          typeof subtype.id !== 'string' || !/^[a-z0-9_-]{1,64}$/.test(subtype.id) ||
          typeof subtype.name !== 'string' || subtype.name.length < 1 || subtype.name.length > 160 ||
          !Array.isArray(subtype.example) || subtype.example.length > 20 ||
          !subtype.example.every((example: unknown) => typeof example === 'string' && example.length <= 160) ||
          typeof subtype.format !== 'number' || !Number.isInteger(subtype.format) || subtype.format < 0 || subtype.format > 100 ||
          typeof subtype.has_back !== 'boolean' ||
          typeof subtype.display_standalone !== 'boolean') {
        throw new SmileIdPublicCatalogueError();
      }
      return Object.freeze({
        id: subtype.id,
        name: subtype.name,
        example: Object.freeze([...subtype.example] as string[]),
        format: subtype.format as number,
        hasBack: subtype.has_back,
        displayStandalone: subtype.display_standalone,
      });
    });
    return Object.freeze({
      code: item.code,
      name: item.name,
      example: Object.freeze([...item.example] as string[]),
      hasBack: item.has_back,
      ...(item.format === undefined ? {} : { format: item.format as number }),
      ...(subTypes === undefined ? {} : { subTypes: Object.freeze(subTypes) }),
    });
  });

  return Object.freeze({
    country: Object.freeze({ code: countryCode, name: country.name, continent: country.continent }),
    idTypes: Object.freeze(idTypes),
  });
}

/**
 * Retrieves Smile ID's public V3 catalogue for one launch country.
 *
 * These endpoints are unauthenticated and return public catalogue metadata.
 * This function never reads credentials, calls the authenticated ID-status
 * endpoint, persists results, or activates a country/product route.
 */
export async function fetchSmileIdPublicCatalogue(
  countryCode: string,
  options: { fetcher?: typeof fetch; signal?: AbortSignal; now?: () => Date } = {},
): Promise<SmileIdPublicCatalogue> {
  if (!isLaunchCountry(countryCode)) throw new SmileIdPublicCatalogueError();
  const country = countryCode as MivcLaunchCountryCode;
  const fetcher = options.fetcher ?? fetch;
  const signal = options.signal
    ? AbortSignal.any([options.signal, AbortSignal.timeout(REQUEST_TIMEOUT_MS)])
    : AbortSignal.timeout(REQUEST_TIMEOUT_MS);

  try {
    const [idTypesResponse, documentsResponse] = await Promise.all([
      fetcher(`${API_ORIGIN}/v3/services/supported_id_types?country=${country}`, {
        method: 'GET', headers: { accept: 'application/json' }, signal,
        redirect: 'error', cache: 'no-store',
      }),
      fetcher(`${API_ORIGIN}/v3/services/supported_documents?country_code=${country}`, {
        method: 'GET', headers: { accept: 'application/json' }, signal,
        redirect: 'error', cache: 'no-store',
      }),
    ]);
    const [idTypesPayload, documentsPayload] = await Promise.all([
      readBoundedJson(idTypesResponse),
      readBoundedJson(documentsResponse),
    ]);
    const now = options.now?.() ?? new Date();
    if (!(now instanceof Date) || !Number.isFinite(now.getTime())) throw new SmileIdPublicCatalogueError();

    return Object.freeze({
      countryCode: country,
      idTypes: parseIdTypes(idTypesPayload, country),
      documents: parseDocuments(documentsPayload, country),
      retrievedAt: now.toISOString(),
    });
  } catch {
    throw new SmileIdPublicCatalogueError();
  }
}
