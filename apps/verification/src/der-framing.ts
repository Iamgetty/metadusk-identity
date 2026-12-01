const MAX_DER_DEPTH = 32;
const MAX_DER_NODES = 20_000;

export function validateDefiniteDerFraming(input: Uint8Array): boolean {
  let nodeCount = 0;

  function scan(start: number, end: number, depth: number): boolean {
    if (depth > MAX_DER_DEPTH) return false;
    let offset = start;

    while (offset < end) {
      if (++nodeCount > MAX_DER_NODES) return false;

      const firstTag = input[offset++];
      if (firstTag === undefined) return false;
      const tagClass = firstTag >>> 6;
      const constructed = (firstTag & 0x20) !== 0;
      let tagNumber = firstTag & 0x1f;

      if (tagNumber === 0x1f) {
        tagNumber = 0;
        let tagOctets = 0;
        let current: number | undefined;
        do {
          current = input[offset++];
          if (current === undefined || ++tagOctets > 5) return false;
          if (tagOctets === 1 && (current & 0x7f) === 0) return false;
          tagNumber = tagNumber * 128 + (current & 0x7f);
          if (!Number.isSafeInteger(tagNumber)) return false;
        } while ((current & 0x80) !== 0);
        if (tagNumber < 31) return false;
      }

      // End-of-contents is forbidden in DER.
      if (tagClass === 0 && tagNumber === 0) return false;

      const firstLength = input[offset++];
      if (firstLength === undefined) return false;
      let length: number;

      if ((firstLength & 0x80) === 0) {
        length = firstLength;
      } else {
        const lengthOctets = firstLength & 0x7f;
        if (lengthOctets === 0 || lengthOctets > 4 || offset + lengthOctets > end) return false;
        if (input[offset] === 0) return false;
        length = 0;
        for (let index = 0; index < lengthOctets; index++) {
          const octet = input[offset++];
          if (octet === undefined) return false;
          length = length * 256 + octet;
        }
        if (length < 128 || !Number.isSafeInteger(length)) return false;
      }

      const contentStart = offset;
      const contentEnd = contentStart + length;
      if (contentEnd > end || contentEnd < contentStart) return false;

      if (constructed && !scan(contentStart, contentEnd, depth + 1)) return false;
      offset = contentEnd;
    }

    return offset === end;
  }

  // Exactly one top-level DER value is accepted.
  if (input.length < 2) return false;
  const first = input[0];
  if (first === undefined) return false;

  let offset = 1;
  let tagNumber = first & 0x1f;
  if (tagNumber === 0x1f) {
    tagNumber = 0;
    let tagOctets = 0;
    let current: number | undefined;
    do {
      current = input[offset++];
      if (current === undefined || ++tagOctets > 5) return false;
      if (tagOctets === 1 && (current & 0x7f) === 0) return false;
      tagNumber = tagNumber * 128 + (current & 0x7f);
    } while ((current & 0x80) !== 0);
    if (tagNumber < 31) return false;
  }

  const firstLength = input[offset++];
  if (firstLength === undefined) return false;
  let rootLength: number;
  if ((firstLength & 0x80) === 0) {
    rootLength = firstLength;
  } else {
    const count = firstLength & 0x7f;
    if (count === 0 || count > 4 || offset + count > input.length || input[offset] === 0) return false;
    rootLength = 0;
    for (let index = 0; index < count; index++) {
      const octet = input[offset++];
      if (octet === undefined) return false;
      rootLength = rootLength * 256 + octet;
    }
    if (rootLength < 128 || !Number.isSafeInteger(rootLength)) return false;
  }
  const rootEnd = offset + rootLength;
  if (rootEnd !== input.length) return false;
  nodeCount = 1;
  if ((first & 0x20) !== 0 && !scan(offset, rootEnd, 1)) return false;
  return true;
}

