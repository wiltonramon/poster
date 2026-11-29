import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validateImageFile } from '../../src/image.js';
import { jpegHeader, pngHeader } from '../image-fixtures.js';

test('aceita PNG e JPEG no limite de 50 megapixels', async () => {
  await validateImageFile(new Blob([pngHeader(10_000, 5_000)]));
  await validateImageFile(new Blob([jpegHeader(5_000, 10_000)]));
});

test('lê as dimensões de JPEG progressivo após metadados extensos', async () => {
  const options = { frame: 0xc2, metadataLengths: [65_530, 65_535] };
  await validateImageFile(new Blob([jpegHeader(900, 600, options)]));
  await assert.rejects(validateImageFile(new Blob([jpegHeader(10_001, 5_000, options)])), /50 megapixels/);
});

test('rejeita dimensões acima do limite antes de pedir a decodificação', async () => {
  await assert.rejects(validateImageFile(new Blob([pngHeader(10_001, 5_000)])), /50 megapixels/);
  await assert.rejects(validateImageFile(new Blob([jpegHeader(10_001, 5_000)])), /50 megapixels/);
});

test('rejeita cabeçalhos truncados, dimensões zero e formato incorreto', async () => {
  const buffers = [
    pngHeader(0, 100),
    pngHeader(10, 10).subarray(0, 24),
    jpegHeader(100, 0),
    jpegHeader(10, 10).subarray(0, 9),
    Buffer.from('outro formato'),
  ];
  for (const bytes of buffers) {
    await assert.rejects(validateImageFile(new Blob([bytes])), /PNG ou JPEG válido/);
  }
});

test('rejeita arquivos acima de 50 MB sem ler o cabeçalho', async () => {
  const file = {
    size: 50 * 1024 * 1024 + 1,
    slice() { assert.fail('O arquivo excede o limite de tamanho.'); },
  };
  await assert.rejects(validateImageFile(file), /50 MB/);
});
