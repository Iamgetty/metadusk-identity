import type { PassportChipBundle } from './contracts.js';

const MAX_SOD_BYTES = 2 * 1024 * 1024;
const MAX_DATA_GROUP_BYTES = 2 * 1024 * 1024;
const MAX_TOTAL_CHIP_BYTES = 8 * 1024 * 1024;
const MAX_GROUPS = 16;
const MIN_READ_AGE_MS = 30 * 60 * 1000;
const MAX_FUTURE_SKEW_MS = 5 * 60 * 1000;

function isRecord(value: unknown): value is Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function isStrictUtcTimestamp(value: string): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,3}))?Z$/.exec(value);
  if (!match) return false;
  const [, year, month, day, hour, minute, second] = match;
  const parsed = new Date(value);
  return Number.isFinite(parsed.getTime()) &&
    parsed.getUTCFullYear() === Number(year) &&
    parsed.getUTCMonth() + 1 === Number(month) &&
    parsed.getUTCDate() === Number(day) &&
    parsed.getUTCHours() === Number(hour) &&
    parsed.getUTCMinutes() === Number(minute) &&
    parsed.getUTCSeconds() === Number(second);
}

function decodedLength(value: unknown, maxBytes: number): number | null {
  if (typeof value !== 'string' || value.length < 4 || value.length % 4 !== 0 ||
      value.length > Math.ceil(maxBytes / 3) * 4) return null;
  const padding = value.endsWith('==') ? 2 : value.endsWith('=') ? 1 : 0;
  const dataEnd = value.length - padding;
  if (dataEnd < 2) return null;
  for (let i = 0; i < dataEnd; i += 1) {
    const code = value.charCodeAt(i);
    if (!((code >= 65 && code <= 90) || (code >= 97 && code <= 122) ||
          (code >= 48 && code <= 57) || code === 43 || code === 47)) return null;
  }
  const valueOf = (code: number): number => code <= 90 ? code - 65 : code <= 122 ? code - 97 + 26 : code <= 57 ? code - 48 + 52 : code === 43 ? 62 : 63;
  if ((padding === 2 && (valueOf(value.charCodeAt(dataEnd - 1)) & 15) !== 0) ||
      (padding === 1 && (valueOf(value.charCodeAt(dataEnd - 1)) & 3) !== 0)) return null;
  const length = value.length / 4 * 3 - padding;
  return length > 0 && length <= maxBytes ? length : null;
}

/**
 * Validate the bounded transport envelope for an ICAO 9303 eMRTD chip read.
 * This does not parse CMS/SOD, validate certificates, or verify data-group hashes.
 * Those cryptographic checks belong to the separately qualified authenticity engine.
 */
export function validatePassportChipBundle(value: unknown, now: Date = new Date()): PassportChipBundle | null {
  if (!isRecord(value) || Object.keys(value).some((key) => !['standard', 'readAt', 'sodBase64', 'dataGroups'].includes(key)) ||
      value.standard !== 'icao9303' || typeof value.readAt !== 'string' ||
      !isStrictUtcTimestamp(value.readAt) ||
      !Number.isFinite(Date.parse(value.readAt)) || !Number.isFinite(now.getTime()) ||
      Date.parse(value.readAt) > now.getTime() + MAX_FUTURE_SKEW_MS ||
      Date.parse(value.readAt) < now.getTime() - MIN_READ_AGE_MS ||
      !Array.isArray(value.dataGroups) || value.dataGroups.length < 1 || value.dataGroups.length > MAX_GROUPS) return null;

  const sodLength = decodedLength(value.sodBase64, MAX_SOD_BYTES);
  if (sodLength === null) return null;
  let totalBytes = sodLength;
  const seen = new Set<number>();
  const dataGroups: PassportChipBundle['dataGroups'][number][] = [];
  for (const item of value.dataGroups) {
    if (!isRecord(item) || Object.keys(item).some((key) => !['number', 'dataBase64'].includes(key)) ||
        !Number.isInteger(item.number) || (item.number as number) < 1 || (item.number as number) > 16 ||
        seen.has(item.number as number)) return null;
    const length = decodedLength(item.dataBase64, MAX_DATA_GROUP_BYTES);
    if (length === null) return null;
    totalBytes += length;
    if (totalBytes > MAX_TOTAL_CHIP_BYTES) return null;
    seen.add(item.number as number);
    dataGroups.push({ number: item.number as number, dataBase64: item.dataBase64 as string });
  }
  // DG1 is required to bind chip content to the document's machine-readable zone.
  if (!seen.has(1)) return null;

  return {
    standard: 'icao9303',
    readAt: value.readAt,
    sodBase64: value.sodBase64 as string,
    dataGroups,
  };
}
