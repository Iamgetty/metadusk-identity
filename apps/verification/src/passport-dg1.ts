import { parseTd3PassportMrz, type Td3PassportMrz } from './mrz-td3.js';

const MAX_DG1_BYTES = 4096;
const TD3_MRZ_BYTES = 88;

function readBerLength(bytes: Uint8Array, offset: number): { length: number; next: number } | null {
  if (offset >= bytes.length) return null;
  const first = bytes[offset]!;
  if (first < 0x80) return { length: first, next: offset + 1 };
  const count = first & 0x7f;
  if (count < 1 || count > 3 || offset + 1 + count > bytes.length) return null;
  if (bytes[offset + 1] === 0) return null;
  let length = 0;
  for (let index = 0; index < count; index += 1) {
    length = length * 256 + bytes[offset + 1 + index]!;
  }
  if (length < 0x80 || (count > 1 && length < 0x100 ** (count - 1))) return null;
  return { length, next: offset + 1 + count };
}

/**
 * Parse the ICAO 9303 DG1 BER-TLV and validate a TD3 MRZ.
 * This is structural/MRZ validation only; it does not authenticate EF.SOD,
 * certificates, or data-group hashes.
 */
export function parsePassportDg1(
  input: Uint8Array,
  referenceDate: Date = new Date(),
): Td3PassportMrz | null {
  if (!(input instanceof Uint8Array) || input.byteLength < 4 ||
      input.byteLength > MAX_DG1_BYTES || !(referenceDate instanceof Date) ||
      !Number.isFinite(referenceDate.getTime())) return null;

  let outer: { length: number; next: number } | null;
  try {
    if (input[0] !== 0x61) return null;
    outer = readBerLength(input, 1);
    if (!outer || outer.next + outer.length !== input.length) return null;
    const contentStart = outer.next;
    if (input[contentStart] !== 0x5f || input[contentStart + 1] !== 0x1f) return null;
    const inner = readBerLength(input, contentStart + 2);
    if (!inner || inner.length !== TD3_MRZ_BYTES ||
        inner.next + inner.length !== input.length) return null;

    let mrz = '';
    for (let index = 0; index < inner.length; index += 1) {
      const byte = input[inner.next + index]!;
      if (!((byte >= 0x30 && byte <= 0x39) ||
            (byte >= 0x41 && byte <= 0x5a) || byte === 0x3c)) return null;
      mrz += String.fromCharCode(byte);
    }
    return parseTd3PassportMrz(mrz.slice(0, 44) + '\\n' + mrz.slice(44), referenceDate);
  } catch {
    return null;
  }
}
