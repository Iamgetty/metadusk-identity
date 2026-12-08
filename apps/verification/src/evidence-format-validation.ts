import { inflateSync } from 'node:zlib';

const MAX_IMAGE_PIXELS = 12_000_000;
const MAX_PNG_DECOMPRESSED_BYTES = 64 * 1024 * 1024;
const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

function crc32(buffer: Buffer): number {
  let crc = 0xffffffff;
  for (const byte of buffer) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit += 1) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function validatePng(data: Buffer): boolean {
  if (data.length < 45 || !data.subarray(0, 8).equals(PNG_SIGNATURE)) return false;
  let offset = 8;
  let width = 0;
  let height = 0;
  let bitDepth = 0;
  let colorType = -1;
  let interlace = -1;
  let seenHeader = false;
  let seenPalette = false;
  let paletteEntries = 0;
  let seenData = false;
  let endedData = false;
  let seenEnd = false;
  const compressed: Buffer[] = [];
  let compressedBytes = 0;

  while (offset + 12 <= data.length) {
    const length = data.readUInt32BE(offset);
    if (length > data.length - offset - 12) return false;
    const typeBytes = data.subarray(offset + 4, offset + 8);
    const type = typeBytes.toString('ascii');
    if (!/^[A-Za-z]{4}$/.test(type) || (typeBytes[2]! < 65 || typeBytes[2]! > 90)) return false;
    const chunkData = data.subarray(offset + 8, offset + 8 + length);
    const expectedCrc = data.readUInt32BE(offset + 8 + length);
    if (crc32(data.subarray(offset + 4, offset + 8 + length)) !== expectedCrc) return false;

    if (!seenHeader && type !== 'IHDR') return false;
    if (type === 'IHDR') {
      if (seenHeader || length !== 13) return false;
      width = chunkData.readUInt32BE(0);
      height = chunkData.readUInt32BE(4);
      bitDepth = chunkData[8]!;
      colorType = chunkData[9]!;
      const compression = chunkData[10]!;
      const filter = chunkData[11]!;
      interlace = chunkData[12]!;
      const validDepths: Record<number, number[]> = {
        0: [1, 2, 4, 8, 16], 2: [8, 16], 3: [1, 2, 4, 8], 4: [8, 16], 6: [8, 16],
      };
      if (!width || !height || width * height > MAX_IMAGE_PIXELS ||
          !validDepths[colorType]?.includes(bitDepth) || compression !== 0 || filter !== 0 || interlace !== 0) return false;
      seenHeader = true;
    } else if (type === 'PLTE') {
      if (seenData || seenPalette || length === 0 || length > 768 || length % 3 !== 0 || colorType === 0 || colorType === 4 ||
          (colorType === 3 && length / 3 > 2 ** bitDepth)) return false;
      seenPalette = true;
      paletteEntries = length / 3;
    } else if (type === 'IDAT') {
      if (endedData || (colorType === 3 && !seenPalette)) return false;
      seenData = true;
      compressedBytes += length;
      if (compressedBytes > 5 * 1024 * 1024) return false;
      compressed.push(chunkData);
    } else if (type === 'IEND') {
      if (length !== 0 || !seenData || seenEnd) return false;
      seenEnd = true;
      offset += 12;
      break;
    } else {
      if (seenData) endedData = true;
      // Ignore unknown ancillary chunks on either side of IDAT, but never
      // allow another IDAT chunk after the contiguous image-data sequence.
      if ((typeBytes[0]! & 0x20) === 0) return false;
    }
    if (type !== 'IDAT' && seenData) endedData = true;
    offset += length + 12;
  }

  if (!seenEnd || offset !== data.length || !seenHeader || !seenData) return false;
  try {
    const channels = colorType === 0 ? 1 : colorType === 2 ? 3 : colorType === 3 ? 1 : colorType === 4 ? 2 : 4;
    const rowBytes = Math.ceil(width * channels * bitDepth / 8);
    const expectedBytes = height * (rowBytes + 1);
    if (expectedBytes > MAX_PNG_DECOMPRESSED_BYTES) return false;
    const compressedData = Buffer.concat(compressed);
    let raw: Buffer;
    try {
      raw = inflateSync(compressedData, { maxOutputLength: MAX_PNG_DECOMPRESSED_BYTES });
    } finally {
      compressedData.fill(0);
    }
    if (raw.length !== expectedBytes) {
      raw.fill(0);
      return false;
    }

    // Reconstruct every scanline according to PNG filters. Merely checking the
    // filter byte accepts streams that inflate but are not valid PNG pixels.
    const bytesPerPixel = Math.max(1, Math.ceil(channels * bitDepth / 8));
    const previous = Buffer.alloc(rowBytes);
    const current = Buffer.alloc(rowBytes);
    let valid = true;
    const paeth = (left: number, above: number, upperLeft: number): number => {
      const estimate = left + above - upperLeft;
      const leftDistance = Math.abs(estimate - left);
      const aboveDistance = Math.abs(estimate - above);
      const upperLeftDistance = Math.abs(estimate - upperLeft);
      return leftDistance <= aboveDistance && leftDistance <= upperLeftDistance
        ? left
        : aboveDistance <= upperLeftDistance ? above : upperLeft;
    };

    for (let row = 0; row < height && valid; row += 1) {
      const rowOffset = row * (rowBytes + 1);
      const filterType = raw[rowOffset]!;
      if (filterType > 4) { valid = false; break; }
      for (let column = 0; column < rowBytes; column += 1) {
        const encoded = raw[rowOffset + 1 + column]!;
        const left = column >= bytesPerPixel ? current[column - bytesPerPixel]! : 0;
        const above = previous[column]!;
        const upperLeft = column >= bytesPerPixel ? previous[column - bytesPerPixel]! : 0;
        let predictor = 0;
        if (filterType === 1) predictor = left;
        else if (filterType === 2) predictor = above;
        else if (filterType === 3) predictor = Math.floor((left + above) / 2);
        else if (filterType === 4) predictor = paeth(left, above, upperLeft);
        current[column] = (encoded + predictor) & 0xff;
      }
      if (colorType === 3) {
        const mask = (1 << bitDepth) - 1;
        for (let pixel = 0; pixel < width; pixel += 1) {
          const bitOffset = pixel * bitDepth;
          const packed = current[bitOffset >> 3]!;
          const shift = 8 - bitDepth - (bitOffset & 7);
          if (((packed >> shift) & mask) >= paletteEntries) {
            valid = false;
            break;
          }
        }
      }
      current.copy(previous);
    }
    previous.fill(0);
    current.fill(0);
    raw.fill(0);
    return valid;
  } catch {
    return false;
  }
}

function validateJpeg(data: Buffer): boolean {
  if (data.length < 16 || data[0] !== 0xff || data[1] !== 0xd8) return false;
  let offset = 2;
  let width = 0;
  let height = 0;
  let sawFrame = false;
  let frameComponents = 0;
  const frameComponentIds = new Set<number>();
  let sawScan = false;

  while (offset < data.length) {
    if (data[offset] !== 0xff) return false;
    while (offset < data.length && data[offset] === 0xff) offset += 1;
    if (offset >= data.length) return false;
    const marker = data[offset++]!;
    if (marker === 0xd9) return sawFrame && sawScan && offset === data.length;
    if (marker === 0x00 || marker === 0xd8 || (marker >= 0xd0 && marker <= 0xd7) || marker === 0x01) return false;
    if (offset + 2 > data.length) return false;
    const segmentLength = data.readUInt16BE(offset);
    if (segmentLength < 2 || offset + segmentLength > data.length) return false;
    const payload = data.subarray(offset + 2, offset + segmentLength);
    if (marker === 0xc0 || marker === 0xc2) {
      if (sawFrame || payload.length < 6) return false;
      const precision = payload[0]!;
      height = payload.readUInt16BE(1);
      width = payload.readUInt16BE(3);
      const components = payload[5]!;
      if (precision !== 8 || !width || !height || width * height > MAX_IMAGE_PIXELS ||
          ![1, 3, 4].includes(components) || payload.length !== 6 + components * 3) return false;
      for (let index = 0; index < components; index += 1) {
        const componentOffset = 6 + index * 3;
        const componentId = payload[componentOffset]!;
        const sampling = payload[componentOffset + 1]!;
        const quantizationTable = payload[componentOffset + 2]!;
        const horizontalSampling = sampling >> 4;
        const verticalSampling = sampling & 0x0f;
        if (frameComponentIds.has(componentId) || horizontalSampling < 1 || horizontalSampling > 4 ||
            verticalSampling < 1 || verticalSampling > 4 || quantizationTable > 3) return false;
        frameComponentIds.add(componentId);
      }
      frameComponents = components;
      sawFrame = true;
    } else if ((marker >= 0xc0 && marker <= 0xcf) && ![0xc4, 0xc8, 0xcc].includes(marker)) {
      // Arithmetic-coded, differential and lossless JPEG modes are not accepted.
      return false;
    }
    offset += segmentLength;
    if (marker === 0xda) {
      const scanComponents = payload[0]!;
      if (!sawFrame || scanComponents < 1 || scanComponents > frameComponents ||
          payload.length !== 1 + scanComponents * 2 + 3) return false;
      const scanComponentIds = new Set<number>();
      for (let index = 0; index < scanComponents; index += 1) {
        const componentOffset = 1 + index * 2;
        const componentId = payload[componentOffset]!;
        const tableSelectors = payload[componentOffset + 1]!;
        const dcTable = tableSelectors >> 4;
        const acTable = tableSelectors & 0x0f;
        if (!frameComponentIds.has(componentId) || scanComponentIds.has(componentId) ||
            dcTable > 3 || acTable > 3) return false;
        scanComponentIds.add(componentId);
      }
      sawScan = true;
      let foundMarker = false;
      while (offset < data.length) {
        if (data[offset] !== 0xff) { offset += 1; continue; }
        let cursor = offset + 1;
        while (cursor < data.length && data[cursor] === 0xff) cursor += 1;
        if (cursor >= data.length) return false;
        const next = data[cursor]!;
        if (next === 0x00 || (next >= 0xd0 && next <= 0xd7)) { offset = cursor + 1; continue; }
        offset = cursor - 1;
        foundMarker = true;
        break;
      }
      if (!foundMarker) return false;
    }
  }
  return false;
}

/**
 * Performs bounded container-level checks for JPEG/PNG. This is not a full
 * image decoder or authenticity check; approved adapters still perform their
 * own strict parsing, malware/polyglot and policy validation before provider use.
 */
export function hasValidImageContainer(data: Buffer, mediaType: string): boolean {
  if (!Buffer.isBuffer(data) || data.length < 1 || data.length > 5 * 1024 * 1024) return false;
  if (mediaType === 'image/png') return validatePng(data);
  if (mediaType === 'image/jpeg') return validateJpeg(data);
  return false;
}
