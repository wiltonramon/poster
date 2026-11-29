import { expect, test } from '@playwright/test';
import { PDFDocument, PDFName, PDFNumber, PDFRawStream } from 'pdf-lib';
import { buffer } from 'node:stream/consumers';
import { jpegHeader, pngHeader } from '../image-fixtures.js';

test('exporta um PDF A4 com a escala escolhida junto à prévia móvel', async ({ page }) => {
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
  await page.route('**/generated/pdf-*.js', async route => {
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
  const imageWidths = pdf.context.enumerateIndirectObjects()
    .map(([, object]) => object)
    .filter(object => object instanceof PDFRawStream && object.dict.get(PDFName.of('Subtype')) === PDFName.of('Image'))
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
