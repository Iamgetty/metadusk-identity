/** Stateless ICAO TD3 passport MRZ parser. Caller must discard parsed fields immediately after use. */
export interface Td3PassportMrz {
  documentCode: string;
  issuingState: string;
  surname: string;
  givenNames: string;
  documentNumber: string;
  nationality: string;
  birthDateYYMMDD: string;
  sex: 'M' | 'F' | 'X' | '<';
  expiryDateYYMMDD: string;
  birthDateCalendarValid: boolean;
  expiryDateCalendarValid: boolean;
  expired: boolean;
  checks: { documentNumber: boolean; birthDate: boolean; expiryDate: boolean; composite: boolean };
  valid: boolean;
}

const MRZ_WEIGHTS = [7, 3, 1] as const;
const CHAR_VALUES: Readonly<Record<string, number>> = Object.freeze({
  '<': 0, ...Object.fromEntries('0123456789'.split('').map((c, i) => [c, i])),
  ...Object.fromEntries('ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('').map((c, i) => [c, i + 10])),
});

function checksum(value: string): string | null {
  let sum = 0;
  for (let i = 0; i < value.length; i += 1) {
    const n = CHAR_VALUES[value[i]!];
    if (n === undefined) return null;
    sum += n * MRZ_WEIGHTS[i % MRZ_WEIGHTS.length]!;
  }
  return String(sum % 10);
}

function check(field: string, digit: string): boolean {
  return digit.length === 1 && checksum(field) === digit;
}

function parseNames(raw: string): { surname: string; givenNames: string } {
  const normalized = raw.replace(/<+$/, '');
  const [surname = '', givenNames = ''] = normalized.split('<<', 2);
  return { surname: surname.replace(/</g, ' ').trim(), givenNames: givenNames.replace(/</g, ' ').trim() };
}

function isCalendarDateValid(raw: string, referenceDate: Date): boolean {
  if (!/^\d{6}$/.test(raw)) return false;
  const yy = Number(raw.slice(0, 2));
  const month = Number(raw.slice(2, 4));
  const day = Number(raw.slice(4, 6));
  const currentYear = referenceDate.getUTCFullYear();
  const century = Math.floor(currentYear / 100) * 100;
  const oldestAllowedYear = currentYear - 120;
  const referenceDay = Date.UTC(currentYear, referenceDate.getUTCMonth(), referenceDate.getUTCDate());
  let closest: Date | null = null;
  let bestDistance = Number.POSITIVE_INFINITY;
  for (const year of [century - 100 + yy, century + yy, century + 100 + yy]) {
    if (year < oldestAllowedYear || year > currentYear + 1) continue;
    const candidate = new Date(Date.UTC(year, month - 1, day));
    if (candidate.getUTCFullYear() !== year || candidate.getUTCMonth() !== month - 1 || candidate.getUTCDate() !== day) continue;
    const distance = Math.abs(candidate.getTime() - referenceDay);
    if (distance < bestDistance) {
      closest = candidate;
      bestDistance = distance;
    }
  }
  return closest !== null && closest.getTime() <= referenceDay;
}

/** Resolve a YYMMDD expiry date to the closest valid century near the reference year. */
function resolveExpiryDate(raw: string, referenceDate: Date): Date | null {
  if (!/^\d{6}$/.test(raw)) return null;
  const yy = Number(raw.slice(0, 2));
  const month = Number(raw.slice(2, 4));
  const day = Number(raw.slice(4, 6));
  const currentYear = referenceDate.getUTCFullYear();
  const century = Math.floor(currentYear / 100) * 100;
  const candidateYears = [century - 100 + yy, century + yy, century + 100 + yy];
  let selected: Date | null = null;
  let bestDistance = Number.POSITIVE_INFINITY;
  for (const year of candidateYears) {
    // Passports are not normally issued with validity beyond 20 years. A
    // farther-future YYMMDD is ambiguous across centuries and fails closed.
    if (year < currentYear - 20 || year > currentYear + 20) continue;
    const candidate = new Date(Date.UTC(year, month - 1, day));
    if (candidate.getUTCFullYear() !== year || candidate.getUTCMonth() !== month - 1 || candidate.getUTCDate() !== day) continue;
    const distance = Math.abs(year - referenceDate.getUTCFullYear());
    if (distance < bestDistance) {
      selected = candidate;
      bestDistance = distance;
    }
  }
  return selected;
}

export function parseTd3PassportMrz(input: string, referenceDate: Date = new Date()): Td3PassportMrz | null {
  if (typeof input !== 'string' || input.length > 256 || !(referenceDate instanceof Date) || Number.isNaN(referenceDate.getTime())) return null;
  const lines = input.replace(/\r/g, '').split('\n').map(line => line.trim()).filter(Boolean);
  if (lines.length !== 2 || lines.some(line => line.length !== 44 || !/^[A-Z0-9<]+$/.test(line))) return null;
  const [line1, line2] = lines as [string, string];
  if (!line1.startsWith('P<') || !/^[A-Z]{3}$/.test(line1.slice(2, 5))) return null;

  const nameField = line1.slice(5, 44);
  // ICAO TD3 requires the surname/given-name separator. A missing separator
  // must not be silently interpreted as a single surname.
  if (!nameField.includes('<<')) return null;

  const docNumber = line2.slice(0, 9);
  // Filler characters are permitted only after the document-number value.
  if (!/^[A-Z0-9]+<*$/.test(docNumber)) return null;
  const docNumberCheck = line2.charAt(9);
  const nationality = line2.slice(10, 13);
  const birth = line2.slice(13, 19);
  const birthCheck = line2.charAt(19);
  const sexRaw = line2[20];
  const expiry = line2.slice(21, 27);
  const expiryCheck = line2.charAt(27);
  const compositeCheck = line2.charAt(43);

  const checks = {
    documentNumber: check(docNumber, docNumberCheck),
    birthDate: check(birth, birthCheck),
    expiryDate: check(expiry, expiryCheck),
    composite: check(line2.slice(0, 10) + line2.slice(13, 20) + line2.slice(21, 43), compositeCheck),
  };
  const birthDateCalendarValid = isCalendarDateValid(birth, referenceDate);
  const expiryResolved = resolveExpiryDate(expiry, referenceDate);
  const expiryDateCalendarValid = expiryResolved !== null;
  const referenceDay = Date.UTC(referenceDate.getUTCFullYear(), referenceDate.getUTCMonth(), referenceDate.getUTCDate());
  const expired = expiryResolved !== null && referenceDay > expiryResolved.getTime();
  const { surname, givenNames } = parseNames(line1.slice(5, 44));
  const sex = sexRaw === 'M' || sexRaw === 'F' || sexRaw === 'X' || sexRaw === '<' ? sexRaw : null;
  const normalizedDocumentNumber = docNumber.replace(/<+$/, '');
  if (!sex || !/^[A-Z]{3}$/.test(nationality) || !surname || !normalizedDocumentNumber ||
      !/^\d{6}$/.test(birth) || !/^\d{6}$/.test(expiry)) return null;
  return {
    documentCode: line1.slice(0, 2),
    issuingState: line1.slice(2, 5),
    surname,
    givenNames,
    documentNumber: normalizedDocumentNumber,
    nationality,
    birthDateYYMMDD: birth,
    sex,
    expiryDateYYMMDD: expiry,
    birthDateCalendarValid,
    expiryDateCalendarValid,
    expired,
    checks,
    valid: birthDateCalendarValid && expiryDateCalendarValid && !expired && Object.values(checks).every(Boolean),
  };
}
