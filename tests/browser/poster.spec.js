import { expect, test } from '@playwright/test';
import { decodePDFRawStream, PDFDocument, PDFName, PDFNumber, PDFRawStream } from 'pdf-lib';
import { buffer } from 'node:stream/consumers';
import { exifOrientation, jpegHeader, jpegSegment, pngHeader } from '../image-fixtures.js';

function pdfImages(pdf) {
  return pdf.context.enumerateIndirectObjects()
    .map(([, object]) => object)
    .filter(object => object instanceof PDFRawStream && object.dict.get(PDFName.of('Subtype')) === PDFName.of('Image'));
}

function pdfPageCommands(pdf, index) {
  const content = pdf.getPage(index).node.Contents().lookup(0, PDFRawStream);
  return Buffer.from(decodePDFRawStream(content).decode()).toString('ascii');
}

const glueTab = Buffer.from('ABA DE COLAGEM').toString('hex').toUpperCase();

async function downloadPdf(page) {
  const pending = page.waitForEvent('download');
  await page.locator('#export').click();
  return PDFDocument.load(await buffer(await (await pending).createReadStream()));
}

async function makeJpeg(page) {
  const jpeg = await page.evaluate(() => {
    const canvas = document.createElement('canvas');
    canvas.width = 300;
    canvas.height = 150;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#173f73';
    ctx.fillRect(0, 0, 300, 150);
    ctx.fillStyle = '#e9a759';
    ctx.fillRect(150, 0, 150, 150);
    return canvas.toDataURL('image/jpeg').split(',')[1];
  });
  const bytes = Buffer.from(jpeg, 'base64');
  // Chromium can add an sRGB ICC segment after JFIF. Use a fixture without a profile.
  const next = 4 + bytes.readUInt16BE(4);
  if (bytes[next] === 0xff && bytes[next + 1] === 0xe2) {
    return Buffer.concat([bytes.subarray(0, next), bytes.subarray(next + 2 + bytes.readUInt16BE(next + 2))]);
  }
  return bytes;
}

test('exporta um PDF A4 com a escala escolhida junto à prévia móvel', async ({ page }) => {
  await page.addInitScript(() => {
    window.mainCanvasEncodes = 0;
    const encode = HTMLCanvasElement.prototype.toBlob;
    HTMLCanvasElement.prototype.toBlob = function (...args) {
      window.mainCanvasEncodes++;
      return encode.apply(this, args);
    };
  });
  await page.goto('/');
  await expect(page.locator('input[name="margin"]')).toHaveValue('5');
  const png = await page.evaluate(() => {
    const canvas = document.createElement('canvas');
    canvas.width = 1600;
    canvas.height = 700;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#17664e';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/png').split(',')[1];
  });
  await page.locator('#file').setInputFiles({
    name: 'poster.png',
    mimeType: 'image/png',
    buffer: Buffer.from(png, 'base64'),
  });
  await expect(page.locator('#pages')).toHaveText('4 · 2 × 2');
  const slider = page.locator('#mobile-scale-slot').getByRole('slider', { name: 'Escala da imagem' });
  const scaleHelp = page.locator('#mobile-scale-slot #scale-help');
  await expect(scaleHelp).toHaveText('100% segue o ajuste escolhido.');
  const dimensions = await page.locator('#image-dimensions').textContent();
  await slider.fill('160');
  await expect(page.locator('#scale-value')).toHaveText('160%');
  await expect(page.locator('#image-dimensions')).not.toHaveText(dimensions);
  await expect(scaleHelp).toHaveText(/ultrapassa a área útil/);

  const progress = page.locator('#pdf-progress');
  await expect(progress).toBeHidden();
  await page.evaluate(() => {
    const bar = document.getElementById('pdf-progress-bar');
    window.pdfProgressValues = [];
    new MutationObserver(records => {
      window.pdfProgressValues.push(...records.map(record => Number(record.oldValue)));
    }).observe(bar, { attributeFilter: ['value'], attributeOldValue: true });
  });
  let resumePdf;
  const pdfPaused = new Promise(resolve => { resumePdf = resolve; });
  await page.context().route('**/generated/pdf-worker.js', async route => {
    await pdfPaused;
    await route.continue();
  });
  const pending = page.waitForEvent('download');
  const exportButton = page.getByRole('button', { name: 'Baixar PDF para impressão' });
  const columns = page.locator('input[name="cols"]');
  try {
    await exportButton.click();
    await expect(progress).toBeVisible();
    await expect(columns).toBeDisabled();
    await expect(slider).toBeDisabled();
    await expect(page.locator('#file')).toBeDisabled();
    await expect(exportButton).toBeDisabled();
    await expect(page.locator('#pages')).toHaveText('4 · 2 × 2');
  } finally {
    resumePdf();
  }
  const download = await pending;
  expect(await page.evaluate(() => window.mainCanvasEncodes)).toBe(0);
  await expect(progress).toContainText('100%');
  await expect(progress.getByRole('progressbar', { name: 'PDF gerado.' })).toHaveAttribute('value', '100');
  const values = await page.evaluate(() => window.pdfProgressValues);
  expect(values).toEqual(expect.arrayContaining([0, 5, 50, 95]));
  expect(values).toEqual([...values].sort((a, b) => a - b));
  const pdf = await PDFDocument.load(await buffer(await download.createReadStream()));
  expect(pdf.getPageCount()).toBe(4);
  for (const sheet of pdf.getPages()) {
    expect(sheet.getWidth() * 25.4 / 72).toBeCloseTo(297, 5);
    expect(sheet.getHeight() * 25.4 / 72).toBeCloseTo(210, 5);
  }
  const imageWidths = pdfImages(pdf)
    .map(object => object.dict.lookup(PDFName.of('Width'), PDFNumber).asNumber());
  // Scaling to 160% leaves the central 1000 of the original 1600 pixels in the PDF.
  expect(imageWidths).toEqual([1000]);
  await expect(columns).toBeEnabled();
  await expect(slider).toBeEnabled();
  await expect(page.locator('#file')).toBeEnabled();
  await expect(exportButton).toBeEnabled();
  await slider.fill('100');
  await expect(scaleHelp).toHaveText('100% segue o ajuste escolhido.');
  await expect(progress).toBeHidden();
});

test('transfere o foco de Linhas para a escala ao arrastar com toque', async ({ page }) => {
  await page.goto('/');
  const jpeg = await makeJpeg(page);
  await page.locator('#file').setInputFiles({ name: 'escala.jpg', mimeType: 'image/jpeg', buffer: jpeg });
  await expect(page.locator('#preview')).toBeVisible();
  const rows = page.locator('input[name="rows"]');
  await rows.tap();
  await expect(rows).toBeFocused();
  const slider = page.locator('#mobile-scale-slot #image-scale');
  await slider.scrollIntoViewIfNeeded();
  const { x, y, width, height } = await slider.boundingBox();
  const cdp = await page.context().newCDPSession(page);
  function point(fraction) {
    return { x: x + fraction * width, y: y + height / 2 };
  }
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [point(0.31)] });
  await expect(slider).toBeFocused();
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [point(0.68)] });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await expect(slider).toBeFocused();
  expect(Number(await slider.inputValue())).toBeGreaterThan(150);
  await expect(rows).toHaveValue('2');
});

test('usa a compressão JPEG original, exclui metadados e recorta pelo raster quando necessário', async ({ page }) => {
  await page.goto('/');
  const jpeg = await makeJpeg(page);
  const tag = Buffer.from('private-poster-metadata');
  const marked = Buffer.concat([
    jpeg.subarray(0, 2), exifOrientation(1), jpegSegment(0xfe, tag), jpeg.subarray(2), tag,
  ]);
  await page.locator('#file').setInputFiles({ name: 'foto.jpg', mimeType: 'image/jpeg', buffer: marked });
  const direct = await downloadPdf(page);
  expect(direct.getPageCount()).toBe(4);
  const [image, ...others] = pdfImages(direct);
  expect(others).toHaveLength(0);
  expect(image.dict.get(PDFName.of('Filter'))).toBe(PDFName.of('DCTDecode'));
  expect(Buffer.from(image.getContents()).includes(tag)).toBe(false);
  expect(Buffer.from(image.getContents()).includes(Buffer.from('Exif\0\0'))).toBe(false);

  await page.locator('#image-scale').fill('160');
  const cropped = await downloadPdf(page);
  const [croppedImage] = pdfImages(cropped);
  expect(croppedImage.dict.get(PDFName.of('Filter'))).toBe(PDFName.of('FlateDecode'));
  expect(croppedImage.dict.lookup(PDFName.of('Width'), PDFNumber).asNumber()).toBe(188);
});

test('preserva a rotação EXIF na exportação sem OffscreenCanvas', async ({ page }) => {
  await page.addInitScript(() => { window.OffscreenCanvas = undefined; });
  await page.goto('/');
  const jpeg = await makeJpeg(page);
  const rotated = Buffer.concat([jpeg.subarray(0, 2), exifOrientation(6), jpeg.subarray(2)]);
  await page.locator('#file').setInputFiles({ name: 'gira.jpg', mimeType: 'image/jpeg', buffer: rotated });
  await expect(page.locator('select[name="orientation"] option:checked')).toHaveText('Automática · Retrato');
  const pdf = await downloadPdf(page);
  const [image] = pdfImages(pdf);
  expect(image.dict.get(PDFName.of('Filter'))).toBe(PDFName.of('FlateDecode'));
  expect(image.dict.lookup(PDFName.of('Width'), PDFNumber).asNumber()).toBe(150);
  expect(image.dict.lookup(PDFName.of('Height'), PDFNumber).asNumber()).toBe(300);
});

test('exclui fundos quase brancos e preserva detalhes leves e a sobreposição', async ({ page }) => {
  await page.goto('/');
  await page.locator('select[name="orientation"]').selectOption('landscape');
  const image = await page.evaluate(() => {
    const canvas = document.createElement('canvas');
    canvas.width = 569;
    canvas.height = 395;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#fdfefe';
    ctx.fillRect(0, 195, 282, 200);
    ctx.fillStyle = '#fefefd';
    ctx.fillRect(0, 195, 20, 20);
    ctx.fillStyle = '#173f73';
    ctx.fillRect(284, 50, 1, 1); // The overlap puts this mark on both top sheets.
    ctx.fillStyle = '#fcfffc';
    ctx.fillRect(500, 310, 1, 1); // Keep a pale pixel outside the paper-white tolerance.
    return canvas.toDataURL('image/png').split(',')[1];
  });
  await page.locator('#file').setInputFiles({
    name: 'folhas.png', mimeType: 'image/png', buffer: Buffer.from(image, 'base64'),
  });
  const excludeBlank = page.getByRole('checkbox', { name: 'Excluir folhas em branco' });
  await expect(excludeBlank).toBeChecked();
  const pdf = await downloadPdf(page);
  expect(pdf.getPageCount()).toBe(3);
  await expect(page.locator('#status')).toHaveText('1 folha em branco excluída.');
  const labels = ['1/4  |  Linha 1, coluna 1', '2/4  |  Linha 1, coluna 2', '4/4  |  Linha 2, coluna 2'];
  for (const [index, label] of labels.entries()) {
    const text = pdfPageCommands(pdf, index);
    expect(text).toContain(Buffer.from(label).toString('hex').toUpperCase());
    expect(text.split(glueTab).length - 1).toBe([1, 1, 0][index]);
  }
  await excludeBlank.uncheck();
  const fullPdf = await downloadPdf(page);
  expect(fullPdf.getPageCount()).toBe(4);
  expect(pdfPageCommands(fullPdf, 0).split(glueTab).length - 1).toBe(2);
  await expect(page.locator('#status')).toBeHidden();
  await excludeBlank.check();
  expect((await downloadPdf(page)).getPageCount()).toBe(3);
});

test('omite as folhas fora da imagem reduzida também sem OffscreenCanvas', async ({ page }) => {
  await page.addInitScript(() => { window.OffscreenCanvas = undefined; });
  await page.goto('/');
  const jpeg = await makeJpeg(page);
  await page.locator('#file').setInputFiles({ name: 'foto.jpg', mimeType: 'image/jpeg', buffer: jpeg });
  await page.locator('input[name="cols"]').fill('3');
  await page.locator('input[name="rows"]').fill('3');
  await page.locator('#image-scale').fill('25');
  const pdf = await downloadPdf(page);
  expect(pdf.getPageCount()).toBe(1);
  expect(pdfPageCommands(pdf, 0)).not.toContain(glueTab);
  await expect(page.locator('#status')).toHaveText('8 folhas em branco excluídas.');
  expect(pdfImages(pdf)[0].dict.get(PDFName.of('Filter'))).toBe(PDFName.of('DCTDecode'));
  await page.getByRole('checkbox', { name: 'Excluir folhas em branco' }).uncheck();
  expect((await downloadPdf(page)).getPageCount()).toBe(9);
});

test('avisa quando todas as folhas estão transparentes sem iniciar download', async ({ page }) => {
  await page.goto('/');
  const data = await page.evaluate(() => document.createElement('canvas').toDataURL().split(',')[1]);
  let downloaded = false;
  page.on('download', () => { downloaded = true; });
  await page.locator('#file').setInputFiles({
    name: 'transparente.png', mimeType: 'image/png', buffer: Buffer.from(data, 'base64'),
  });
  await page.locator('#export').click();
  await expect(page.locator('#status')).toHaveText(/Todas as folhas estão em branco/);
  await expect(page.locator('#export')).toBeEnabled();
  expect(downloaded).toBe(false);
  await page.getByRole('checkbox', { name: 'Excluir folhas em branco' }).uncheck();
  expect((await downloadPdf(page)).getPageCount()).toBe(4);
});

test('cancela um Worker sem resposta e permite uma nova exportação', async ({ page }) => {
  const workerUrl = '**/generated/pdf-worker.js';
  await page.context().route(workerUrl, route => route.fulfill({
    contentType: 'text/javascript',
    body: `self.postMessage({type:'ready',supported:true,blankPagesOption:true,neighborGuides:true});
           self.onmessage = () => self.postMessage({type:'progress',percent:20});`,
  }));
  await page.goto('/');
  await page.locator('#file').setInputFiles({ name: 'cancelar.jpg', mimeType: 'image/jpeg', buffer: await makeJpeg(page) });
  const exportButton = page.locator('#export');
  const cancelButton = page.getByRole('button', { name: 'Cancelar', exact: true });
  let downloads = 0;
  page.on('download', () => { downloads++; });
  const pendingWorker = page.waitForEvent('worker');
  await exportButton.click();
  const worker = await pendingWorker;
  await expect(page.locator('#pdf-progress-value')).toHaveText('20%');
  const closed = new Promise(resolve => worker.once('close', resolve));
  await cancelButton.click();
  await closed;
  await expect(page.locator('#status')).toHaveText('Geração do PDF cancelada.');
  await expect(cancelButton).toBeHidden();
  await expect(exportButton).toBeEnabled();
  await expect(page.locator('input[name="rows"]')).toBeEnabled();
  expect(downloads).toBe(0);

  await page.context().unroute(workerUrl);
  expect((await downloadPdf(page)).getPageCount()).toBe(4);
  expect(downloads).toBe(1);
});

test('descarta uma exportação cancelada mesmo se o navegador terminar a imagem depois', async ({ page }) => {
  await page.addInitScript(() => {
    window.OffscreenCanvas = undefined;
    const encode = HTMLCanvasElement.prototype.toBlob;
    HTMLCanvasElement.prototype.toBlob = function (...args) {
      window.finishEncoding = () => encode.apply(this, args);
      HTMLCanvasElement.prototype.toBlob = encode;
    };
  });
  await page.goto('/');
  const png = await page.evaluate(() => {
    const canvas = document.createElement('canvas');
    canvas.getContext('2d').fillRect(0, 0, canvas.width, canvas.height);
    return canvas.toDataURL().split(',')[1];
  });
  await page.locator('#file').setInputFiles({
    name: 'cancelar.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64'),
  });
  let downloads = 0;
  page.on('download', () => { downloads++; });
  await page.locator('#export').click();
  await page.waitForFunction(() => typeof window.finishEncoding === 'function');
  await page.getByRole('button', { name: 'Cancelar', exact: true }).click();
  await expect(page.locator('#status')).toHaveText('Geração do PDF cancelada.');
  await expect(page.locator('#export')).toBeEnabled();
  await page.evaluate(() => window.finishEncoding());
  expect((await downloadPdf(page)).getPageCount()).toBe(4);
  expect(downloads).toBe(1);
});

test('delimita as margens na prévia montada e na folha individual', async ({ page }) => {
  await page.goto('/');
  const png = await page.evaluate(() => {
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#193244';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/png').split(',')[1];
  });
  await page.locator('select[name="fit"]').selectOption('cover');
  await page.getByRole('checkbox', { name: 'Marcas de corte e numeração' }).uncheck();
  await page.locator('#file').setInputFiles({
    name: 'margens.png',
    mimeType: 'image/png',
    buffer: Buffer.from(png, 'base64'),
  });

  const preview = page.locator('#preview');
  const legend = page.locator('#margin-legend');
  const colors = () => preview.evaluate(canvas => {
    const ctx = canvas.getContext('2d');
    const y = Math.floor(canvas.height / 4);
    return [2, Math.floor(canvas.width / 4)].map(x => [...ctx.getImageData(x, y, 1, 1).data]);
  });
  const marginColor = [229, 238, 232, 255];
  const imageColor = [25, 50, 68, 255];
  await expect(legend).toBeVisible();
  await expect.poll(colors).toEqual([marginColor, imageColor]);
  await page.locator('#view').selectOption('0');
  await expect.poll(colors).toEqual([marginColor, imageColor]);

  await page.locator('input[name="margin"]').fill('0');
  await expect(legend).toBeHidden();
  await expect.poll(colors).toEqual([imageColor, imageColor]);
});

test('bloqueia PNG e JPEG grandes antes de chamar o decodificador do navegador', async ({ page }) => {
  await page.addInitScript(() => {
    window.decodeAttempts = 0;
    const decode = window.createImageBitmap.bind(window);
    window.createImageBitmap = (...args) => {
      window.decodeAttempts++;
      return decode(...args);
    };
  });
  await page.goto('/');
  for (const [name, mimeType, bytes] of [
    ['grande.png', 'image/png', pngHeader(10_001, 5_000)],
    ['grande.jpg', 'image/jpeg', jpegHeader(10_001, 5_000)],
  ]) {
    await page.locator('#file').setInputFiles({ name, mimeType, buffer: bytes });
    await expect(page.locator('#status')).toHaveText('Selecione uma imagem de até 50 megapixels.');
    expect(await page.evaluate(() => window.decodeAttempts)).toBe(0);
    await expect(page.getByRole('button', { name: 'Baixar PDF para impressão' })).toBeDisabled();
  }
});

test('abre um JPEG válido após conferir as dimensões do cabeçalho', async ({ page }) => {
  await page.goto('/');
  const jpeg = await page.evaluate(() => {
    const canvas = document.createElement('canvas');
    canvas.width = 100;
    canvas.height = 200;
    return canvas.toDataURL('image/jpeg').split(',')[1];
  });
  await page.locator('#file').setInputFiles({
    name: 'retrato.jpg',
    mimeType: 'image/jpeg',
    buffer: Buffer.from(jpeg, 'base64'),
  });
  await expect(page.locator('select[name="orientation"] option:checked')).toHaveText('Automática · Retrato');
  await expect(page.locator('#preview')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Baixar PDF para impressão' })).toBeEnabled();
});
