import {
  clip, degrees, endPath, lineTo, LineCapStyle, LineJoinStyle, moveTo, PDFDocument,
  popGraphicsState, pushGraphicsState, rectangle, rgb, setDashPattern, setLineCap,
  setLineJoin, setLineWidth, setStrokingColor, StandardFonts, stroke,
} from 'pdf-lib';
import { sheet } from './layout.js';
import { guideStyle, sheetGuides } from './guides.js';
import { decodeImage } from './image.js';
import { jpegForPdf } from './jpeg.js';

const pt = 72 / 25.4;
const rasterTile = 2048;
const scanTile = 512;
// A near-white background can contain small RGB variations from the source image.
const paperWhite = 253;
async function yieldToBrowser(signal) {
  await new Promise(resolve => setTimeout(resolve, 0));
  signal?.throwIfAborted();
}
const inWorker = typeof document === 'undefined';

function createCanvas(size) {
  if (inWorker) return new OffscreenCanvas(size, size);
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  return canvas;
}

function hasInk(ctx, bitmap, x, y, width, height) {
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, width, height);
  ctx.drawImage(bitmap, x, y, width, height, 0, 0, width, height);
  const pixels = ctx.getImageData(0, 0, width, height).data;
  for (let i = 0; i < pixels.length; i += 4) {
    if (pixels[i] < paperWhite || pixels[i + 1] < paperWhite || pixels[i + 2] < paperWhite) return true;
  }
  return false;
}

async function sheetHasInk(ctx, bitmap, g, tile, yieldForProgress, signal) {
  const scale = g.drawn_w / bitmap.width;
  const m = g.margin;
  const epsilon = 1e-7;
  // Include any source pixel intersecting the printable area, including the overlap.
  const left = Math.max(0, Math.floor((m - tile.x) / scale + epsilon));
  const right = Math.min(bitmap.width, Math.ceil((m + g.tile_w - tile.x) / scale - epsilon));
  const top = Math.max(0, Math.floor((m - tile.y) / scale + epsilon));
  const bottom = Math.min(bitmap.height, Math.ceil((m + g.tile_h - tile.y) / scale - epsilon));
  if (right <= left || bottom <= top) return false;

  // Most photos can be classified with a single pixel. Scan the rest before discarding a sheet.
  if (hasInk(ctx, bitmap, Math.floor((left + right) / 2), Math.floor((top + bottom) / 2), 1, 1)) {
    return true;
  }
  let lastYield = performance.now();
  for (let y = top; y < bottom; y += scanTile) {
    for (let x = left; x < right; x += scanTile) {
      if (hasInk(ctx, bitmap, x, y, Math.min(scanTile, right - x), Math.min(scanTile, bottom - y))) {
        return true;
      }
      if (yieldForProgress && performance.now() - lastYield >= 16) {
        await yieldToBrowser(signal);
        lastYield = performance.now();
      }
    }
  }
  return false;
}

async function printableSheets(bitmap, g, sheets, onProgress, signal) {
  const canvas = createCanvas(scanTile);
  const ctx = canvas.getContext('2d', { alpha: false, willReadFrequently: true });
  if (!ctx) throw new Error('O navegador não conseguiu verificar as folhas em branco.');
  const total = sheets.length;
  const printable = [];
  const yieldForProgress = onProgress && !inWorker;
  try {
    for (const page of sheets) {
      const { index, tile } = page;
      if (await sheetHasInk(ctx, bitmap, g, tile, yieldForProgress, signal)) printable.push(page);
      onProgress?.(5 + Math.floor(15 * (index + 1) / total));
      if (yieldForProgress && ((index + 1) % 8 === 0 || index + 1 === total)) await yieldToBrowser(signal);
    }
  } finally {
    canvas.width = canvas.height = 0;
  }
  return printable;
}

async function embedArtwork(pdf, bitmap, g, onProgress, signal) {
  // Skip pixels outside the assembled poster, retaining the pixels that cross its edges.
  const scale = g.drawn_w / bitmap.width;
  const left = Math.max(0, Math.floor(-g.x / scale));
  const top = Math.max(0, Math.floor(-g.y / scale));
  const right = Math.min(bitmap.width, Math.ceil((g.width - g.x) / scale));
  const bottom = Math.min(bitmap.height, Math.ceil((g.height - g.y) / scale));
  const tileCount = Math.ceil((right - left) / rasterTile) * Math.ceil((bottom - top) / rasterTile);

  // Keep each temporary canvas small on devices with limited canvas memory.
  const canvas = createCanvas(1);
  const encodePng = inWorker
    ? () => canvas.convertToBlob({ type: 'image/png' })
    : () => new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
  const ctx = canvas.getContext('2d', { alpha: false });
  if (!ctx) throw new Error('O navegador não conseguiu preparar a imagem para impressão.');
  const tiles = [];
  try {
    for (let y = top; y < bottom; y += rasterTile) {
      for (let x = left; x < right; x += rasterTile) {
        const width = Math.min(rasterTile, right - x);
        const height = Math.min(rasterTile, bottom - y);
        if (canvas.width !== width) canvas.width = width;
        if (canvas.height !== height) canvas.height = height;
        ctx.fillStyle = '#fff';
        ctx.fillRect(0, 0, width, height);
        ctx.drawImage(bitmap, x, y, width, height, 0, 0, width, height);
        const png = await encodePng();
        signal?.throwIfAborted();
        if (!png) throw new Error('Não foi possível preparar a imagem para impressão.');
        tiles.push({
          x: x * scale, y: y * scale, w: width * scale, h: height * scale,
          image: await pdf.embedPng(await png.arrayBuffer()),
        });
        onProgress?.(20 + Math.floor(30 * tiles.length / tileCount));
      }
    }
  } finally {
    canvas.width = canvas.height = 0;
  }
  return tiles;
}

function drawGuides(page, font, guides, pdfY) {
  function pathOperators(paths) {
    return paths.flatMap(([[x, y], ...rest]) => [
      moveTo(x * pt, pdfY(y)),
      ...rest.map(([x, y]) => lineTo(x * pt, pdfY(y))),
    ]);
  }

  const cuts = pathOperators(guides.cuts);
  const ink = rgb(0.12, 0.15, 0.12);
  page.pushOperators(
    pushGraphicsState(),
    setLineCap(LineCapStyle.Round),
    setLineJoin(LineJoinStyle.Round),
    setDashPattern(guideStyle.dash.map(n => n * pt), 0),
    setStrokingColor(rgb(1, 1, 1)),
    setLineWidth(guideStyle.keyline * pt),
    ...cuts, stroke(),
    setStrokingColor(ink),
    setLineWidth(guideStyle.stroke * pt),
    ...cuts, stroke(),
    setDashPattern([], 0),
    ...pathOperators(guides.icons), stroke(),
    popGraphicsState(),
  );

  const size = guideStyle.labelSize * pt;
  for (const { text, x, y, angle } of guides.labels) {
    const offset = font.widthOfTextAtSize(text, size) / 2;
    const radians = angle * Math.PI / 180;
    page.drawText(text, {
      x: x * pt - offset * Math.cos(radians),
      y: pdfY(y) + offset * Math.sin(radians),
      rotate: degrees(-angle), size, font, color: ink,
    });
  }
}

async function prepareArtwork(pdf, source, g, excludeBlank, onProgress, signal) {
  const { file, format, width, height } = source;
  let bitmap = source.bitmap;
  let sheets = Array.from({ length: g.cols * g.rows }, (_, index) => ({ index, tile: sheet(g, index) }));
  try {
    if (excludeBlank) {
      bitmap ??= await decodeImage(file);
      signal?.throwIfAborted();
      sheets = await printableSheets(bitmap, g, sheets, onProgress, signal);
      if (sheets.length === 0) throw new Error('Todas as folhas estão em branco. Ajuste a imagem ou desmarque “Excluir folhas em branco”.');
    }
    if (format === 'jpeg' && !g.clipped) {
      const original = await file.arrayBuffer();
      signal?.throwIfAborted();
      const bytes = jpegForPdf(new Uint8Array(original), width, height);
      if (bytes) {
        const image = await pdf.embedJpg(bytes);
        onProgress?.(50);
        return { sheets, images: [{ x: 0, y: 0, w: g.drawn_w, h: g.drawn_h, image }] };
      }
    }
    bitmap ??= await decodeImage(file);
    signal?.throwIfAborted();
    return { sheets, images: await embedArtwork(pdf, bitmap, g, onProgress, signal) };
  } finally {
    if (!source.bitmap) bitmap?.close();
  }
}

export async function makePdf(source, g, { guides, excludeBlank = true }, onProgress, signal) {
  signal?.throwIfAborted();
  onProgress?.(5);
  const pdf = await PDFDocument.create();
  pdf.setTitle('Pôster A4');
  const { sheets, images } = await prepareArtwork(pdf, source, g, excludeBlank, onProgress, signal);
  const font = guides ? await pdf.embedFont(StandardFonts.Helvetica) : null;
  const m = g.margin;
  const pdfY = y => (g.page_h - y) * pt;
  const pageCount = sheets.length;
  const printedSheets = font && excludeBlank ? new Set(sheets.map(({ index }) => index)) : undefined;
  const yieldForProgress = onProgress && !inWorker;
  if (yieldForProgress) await yieldToBrowser(signal);

  for (let i = 0; i < pageCount; i++) {
    const { index, tile } = sheets[i];
    const page = pdf.addPage([g.page_w * pt, g.page_h * pt]);
    page.pushOperators(
      pushGraphicsState(), rectangle(m * pt, m * pt, g.tile_w * pt, g.tile_h * pt),
      clip(), endPath(),
    );
    for (const { image, x, y, w, h } of images) {
      const left = tile.x + x;
      const top = tile.y + y;
      if (left >= m + g.tile_w || left + w <= m ||
          top >= m + g.tile_h || top + h <= m) continue;
      page.drawImage(image, { x: left * pt, y: pdfY(top + h), width: w * pt, height: h * pt });
    }
    page.pushOperators(popGraphicsState());

    if (font) drawGuides(page, font, sheetGuides(g, index, tile, printedSheets), pdfY);
    const finished = i + 1;
    onProgress?.(50 + Math.floor(45 * finished / pageCount));
    if (yieldForProgress && (finished % 8 === 0 || finished === pageCount)) await yieldToBrowser(signal);
  }
  const bytes = await pdf.save();
  signal?.throwIfAborted();
  return {
    blob: new Blob([bytes], { type: 'application/pdf' }),
    skippedPages: g.cols * g.rows - pageCount,
  };
}
