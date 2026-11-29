import assert from 'node:assert/strict';
import { test } from 'node:test';
import { jpegForPdf } from '../../src/jpeg.js';
import { exifOrientation, jpegHeader, jpegSegment } from '../image-fixtures.js';

const frame = jpegHeader(120, 80, { frame: 0xc2 }).subarray(2, -2);
const scan = Buffer.from([0xff, 0xda, 0, 8, 1, 1, 0, 0, 0, 0, 12, 0xff, 0, 0xff, 0xd0, 13]);
const soi = Buffer.from([0xff, 0xd8]);
const eoi = Buffer.from([0xff, 0xd9]);
const jfif = jpegSegment(0xe0, Buffer.from('JFIF\0'));

test('remove metadados antes, entre e depois dos dados da imagem', () => {
  const privateData = Buffer.from('private-metadata');
  const file = Buffer.concat([
    soi, jpegSegment(0xe0, Buffer.concat([Buffer.from('JFIF\0'), privateData])),
    exifOrientation(1), frame, scan, jpegSegment(0xfe, privateData), scan,
    jpegSegment(0xe1, privateData), eoi, privateData,
  ]);
  const clean = Buffer.from(jpegForPdf(file, 120, 80));
  assert(clean.subarray(0, 2).equals(soi));
  assert(clean.subarray(-2).equals(eoi));
  assert(clean.includes(Buffer.concat([frame, scan, scan])));
  assert(!clean.includes(privateData));
  assert(!clean.includes(Buffer.from('Exif\0\0')));
});

test('reserva JPEGs rotacionados, com perfil de cor ou estrutura incompatível para o raster', () => {
  for (const marker of [exifOrientation(6), jpegSegment(0xe2, Buffer.from('ICC_PROFILE'))]) {
    assert.equal(jpegForPdf(Buffer.concat([soi, jfif, marker, frame, scan, eoi]), 120, 80), null);
  }
  assert.equal(jpegForPdf(Buffer.concat([soi, jfif, frame, scan, eoi]), 80, 120), null);
  assert.equal(jpegForPdf(Buffer.concat([soi, jfif, frame, scan]), 120, 80), null);
});
