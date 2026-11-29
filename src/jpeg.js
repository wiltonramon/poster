const jfifHeader = Uint8Array.of(0xff, 0xe0, 0, 16, 0x4a, 0x46, 0x49, 0x46, 0, 1, 1, 0, 0, 1, 0, 1, 0, 0);
const jpegTables = [0xc4, 0xdb, 0xdd]; // Huffman, quantization, and restart interval.

function startsWith(bytes, signature) {
  return signature.every((byte, index) => bytes[index] === byte);
}

function isUnrotatedExif(bytes) {
  if (bytes.length < 14) return false;
  const tiff = new DataView(bytes.buffer, bytes.byteOffset + 6, bytes.length - 6);
  const byteOrder = tiff.getUint16(0);
  if (byteOrder !== 0x4949 && byteOrder !== 0x4d4d) return false;
  const little = byteOrder === 0x4949;
  if (tiff.getUint16(2, little) !== 42) return false;
  const directory = tiff.getUint32(4, little);
  if (directory < 8 || directory + 2 > tiff.byteLength) return false;
  const entries = tiff.getUint16(directory, little);
  const end = directory + 2 + 12 * entries;
  if (end + 4 > tiff.byteLength) return false;
  for (let entry = directory + 2; entry < end; entry += 12) {
    if (tiff.getUint16(entry, little) !== 0x0112) continue;
    if (tiff.getUint16(entry + 2, little) !== 3 || tiff.getUint32(entry + 4, little) !== 1 ||
        tiff.getUint16(entry + 8, little) !== 1) return false;
  }
  return true;
}

function endOfScan(bytes, offset) {
  while (offset < bytes.length) {
    const marker = bytes.indexOf(0xff, offset);
    if (marker === -1) break;
    offset = marker + 1;
    while (bytes[offset] === 0xff) offset++;
    const code = bytes[offset];
    if (code !== 0 && !(code >= 0xd0 && code <= 0xd7)) return marker;
    offset++;
  }
  return bytes.length;
}

function combine(parts) {
  const clean = new Uint8Array(parts.reduce((size, part) => size + part.length, 0));
  let offset = 0;
  for (const part of parts) {
    clean.set(part, offset);
    offset += part.length;
  }
  return clean;
}

// Keep only the JPEG coding data. Replace JFIF to omit its thumbnail and density fields.
// JPEGs requiring orientation or nonstandard color handling use the decoded raster instead.
export function jpegForPdf(bytes, width, height) {
  if (!startsWith(bytes, [0xff, 0xd8])) return null;
  const input = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const parts = [bytes.subarray(0, 2), jfifHeader];
  let offset = 2;
  let hasColorConvention = false;
  let hasFrame = false;
  let hasScan = false;

  while (offset < bytes.length) {
    if (bytes[offset++] !== 0xff) return null;
    while (bytes[offset] === 0xff) offset++;
    const marker = bytes[offset++];
    const start = offset - 2;
    if (marker === 0xd9) {
      if (!hasFrame || !hasScan || !hasColorConvention) return null;
      parts.push(bytes.subarray(start, offset));
      return combine(parts);
    }
    if (offset + 2 > bytes.length) return null;
    const length = input.getUint16(offset);
    const end = offset + length;
    if (length < 2 || end > bytes.length) return null;
    const payload = bytes.subarray(offset + 2, end);

    if (marker === 0xc0 || marker === 0xc2) {
      const components = payload[5];
      if (hasFrame || (components !== 1 && components !== 3) ||
          payload.length !== 6 + 3 * components || payload[0] !== 8 ||
          input.getUint16(offset + 3) !== height || input.getUint16(offset + 5) !== width) return null;
      for (let i = 0; i < components; i++) {
        if (payload[6 + 3 * i] !== i + 1) return null;
      }
      hasFrame = true;
      parts.push(bytes.subarray(start, end));
    } else if (marker === 0xda) {
      if (!hasFrame) return null;
      offset = endOfScan(bytes, end);
      hasScan = true;
      parts.push(bytes.subarray(start, offset));
      continue;
    } else if (jpegTables.includes(marker)) {
      parts.push(bytes.subarray(start, end));
    } else if (marker === 0xe0 && startsWith(payload, [0x4a, 0x46, 0x49, 0x46, 0])) {
      hasColorConvention = true;
    } else if (marker === 0xe1 && startsWith(payload, [0x45, 0x78, 0x69, 0x66, 0, 0])) {
      if (!isUnrotatedExif(payload)) return null;
      hasColorConvention = true;
    } else if (marker === 0xe2 || marker === 0xeb || marker === 0xee) {
      // ICC profiles, alternative images, and Adobe color transforms need browser decoding.
      return null;
    } else if (!(marker >= 0xe0 && marker <= 0xef) && marker !== 0xfe) {
      return null;
    }
    offset = end;
  }
  return null;
}
