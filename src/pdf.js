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
const yieldToBrowser = () => new Promise(resolve => setTimeout(resolve, 0));

async function embedArtwork(pdf, bitmap, g, onProgress) {
  // Skip pixels outside the assembled poster, retaining the pixels that cross its edges.
  const scale = g.drawn_w / bitmap.width;
  const left = Math.max(0, Math.floor(-g.x / scale));
  const top = Math.max(0, Math.floor(-g.y / scale));
  const right = Math.min(bitmap.width, Math.ceil((g.width - g.x) / scale));
  const bottom = Math.min(bitmap.height, Math.ceil((g.height - g.y) / scale));
  const tileCount = Math.ceil((right - left) / rasterTile) * Math.ceil((bottom - top) / rasterTile);

  // Keep each temporary canvas small on devices with limited canvas memory.
  const inWorker = typeof document === 'undefined';
  const canvas = inWorker ? new OffscreenCanvas(1, 1) : document.createElement('canvas');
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
        if (!png) throw new Error('Não foi possível preparar a imagem para impressão.');
        tiles.push({
          x: x * scale, y: y * scale, w: width * scale, h: height * scale,
          image: await pdf.embedPng(await png.arrayBuffer()),
        });
        onProgress?.(5 + Math.floor(45 * tiles.length / tileCount));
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

async function prepareArtwork(pdf, source, g, onProgress) {
  const { file, format, width, height } = source;
  if (format === 'jpeg' && !g.clipped) {
    const bytes = jpegForPdf(new Uint8Array(await file.arrayBuffer()), width, height);
    if (bytes) {
      const image = await pdf.embedJpg(bytes);
      onProgress?.(50);
      return [{ x: 0, y: 0, w: g.drawn_w, h: g.drawn_h, image }];
    }
  }
  const bitmap = source.bitmap ?? await decodeImage(file);
  try {
    return await embedArtwork(pdf, bitmap, g, onProgress);
  } finally {
    if (!source.bitmap) bitmap.close();
  }
}

export async function makePdf(source, g, guides, onProgress) {
  onProgress?.(5);
  const pdf = await PDFDocument.create();
  pdf.setTitle('Pôster A4');
  const images = await prepareArtwork(pdf, source, g, onProgress);
  const font = guides ? await pdf.embedFont(StandardFonts.Helvetica) : null;
  const m = g.margin;
  const pdfY = y => (g.page_h - y) * pt;
  const pageCount = g.cols * g.rows;
  const yieldForProgress = onProgress && typeof document !== 'undefined';
  if (yieldForProgress) await yieldToBrowser();

  for (let i = 0; i < pageCount; i++) {
    const tile = sheet(g, i);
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

    if (font) drawGuides(page, font, sheetGuides(g, i, tile), pdfY);
    const finished = i + 1;
    onProgress?.(50 + Math.floor(45 * finished / pageCount));
    if (yieldForProgress && (finished % 8 === 0 || finished === pageCount)) await yieldToBrowser();
  }
  return new Blob([await pdf.save()], { type: 'application/pdf' });
}
