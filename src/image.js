const maxPixels = 50_000_000;
const pngSignature = [137, 80, 78, 71, 13, 10, 26, 10];
const jpegWindowBytes = 64 * 1024;
const invalidImage = 'Não foi possível abrir a imagem. Selecione um PNG ou JPEG válido.';

function validateDimensions(width, height) {
  if (!width || !height) throw new Error(invalidImage);
  if (width * height > maxPixels) throw new Error('Selecione uma imagem de até 50 megapixels.');
}

async function jpegDimensions(file) {
  let offset = 2;
  let chunkStart = 0;
  let chunk = new DataView(new ArrayBuffer(0));
  let readingMarker = false;

  while (offset < file.size) {
    if (Math.min(offset + 9, file.size) > chunkStart + chunk.byteLength) {
      chunkStart = offset;
      chunk = new DataView(await file.slice(offset, offset + jpegWindowBytes).arrayBuffer());
    }
    const index = offset - chunkStart;
    const byte = chunk.getUint8(index);
    if (byte === 0xff) {
      readingMarker = true;
      offset++;
      continue;
    }
    if (!readingMarker || byte === 0 || byte === 0xd9 || byte === 0xda) break;
    readingMarker = false;
    offset++;
    if (byte === 0x01) continue; // TEM has no segment length.
    if (offset + 2 > file.size) break;
    const length = chunk.getUint16(index + 1);
    if (length < 2 || offset + length > file.size) break;
    // SOF markers carry frame dimensions. C4, C8 and CC are not frame headers.
    if (byte >= 0xc0 && byte <= 0xcf && byte !== 0xc4 && byte !== 0xc8 && byte !== 0xcc) {
      if (length < 11) break;
      return [chunk.getUint16(index + 6), chunk.getUint16(index + 4)];
    }
    offset += length;
  }
  throw new Error(invalidImage);
}

export async function validateImageFile(file) {
  if (file.size > 50 * 1024 * 1024) throw new Error('Selecione uma imagem de até 50 MB.');
  const header = new Uint8Array(await file.slice(0, 33).arrayBuffer());
  if (pngSignature.every((byte, index) => header[index] === byte)) {
    const png = new DataView(header.buffer);
    // The first PNG chunk must be the 13-byte IHDR.
    if (header.length !== 33 || png.getUint32(8) !== 13 || png.getUint32(12) !== 0x49484452) {
      throw new Error(invalidImage);
    }
    validateDimensions(png.getUint32(16), png.getUint32(20));
    return 'png';
  }
  if (header[0] === 0xff && header[1] === 0xd8 && header[2] === 0xff) {
    validateDimensions(...await jpegDimensions(file));
    return 'jpeg';
  }
  throw new Error('Selecione um arquivo PNG ou JPEG válido.');
}

export async function decodeImage(file) {
  const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' }).catch(() => {
    throw new Error(invalidImage);
  });
  try {
    validateDimensions(bitmap.width, bitmap.height);
    return bitmap;
  } catch (error) {
    bitmap.close();
    throw error;
  }
}
