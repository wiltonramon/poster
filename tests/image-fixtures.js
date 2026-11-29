export function pngHeader(width, height) {
  const header = Buffer.alloc(33);
  header.set([137, 80, 78, 71, 13, 10, 26, 10]);
  header.writeUInt32BE(13, 8);
  header.write('IHDR', 12);
  header.writeUInt32BE(width, 16);
  header.writeUInt32BE(height, 20);
  return header;
}

export function jpegHeader(width, height, { frame = 0xc0, metadataLengths = [] } = {}) {
  const metadata = metadataLengths.map(length => {
    const segment = Buffer.alloc(length + 2, 0xff);
    segment.set([0xff, 0xe1]);
    segment.writeUInt16BE(length, 2);
    return segment;
  });
  const sof = Buffer.from([0xff, frame, 0, 11, 8, 0, 0, 0, 0, 1, 1, 0x11, 0]);
  sof.writeUInt16BE(height, 5);
  sof.writeUInt16BE(width, 7);
  return Buffer.concat([Buffer.from([0xff, 0xd8]), ...metadata, sof, Buffer.from([0xff, 0xd9])]);
}
