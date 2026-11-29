import {
  clip, endPath, PDFDocument, popGraphicsState, pushGraphicsState, rectangle, StandardFonts,
} from 'pdf-lib';
import { sheet } from './layout.js';

const pt = 72 / 25.4;
const rasterTile = 2048;

async function embedArtwork(pdf, bitmap, g) {
  // Keep each temporary canvas small on devices with limited canvas memory.
  const canvas = document.createElement('canvas');
  const tiles = [];
  const scale = g.drawn_w / bitmap.width;

  try {
    for (let y = 0; y < bitmap.height; y += rasterTile) {
      for (let x = 0; x < bitmap.width; x += rasterTile) {
        const width = Math.min(rasterTile, bitmap.width - x);
        const height = Math.min(rasterTile, bitmap.height - y);
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d', { alpha: false });
        if (!ctx) throw new Error('O navegador não conseguiu preparar a imagem para impressão.');
        ctx.fillStyle = '#fff';
        ctx.fillRect(0, 0, width, height);
        ctx.drawImage(bitmap, x, y, width, height, 0, 0, width, height);
        const png = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
        if (!png) throw new Error('Não foi possível preparar a imagem para impressão.');
        tiles.push({
          x: x * scale, y: y * scale, w: width * scale, h: height * scale,
          image: await pdf.embedPng(await png.arrayBuffer()),
        });
      }
    }
  } finally {
    canvas.width = canvas.height = 0;
  }
  return tiles;
}

export async function makePdf(bitmap, g, guides) {
  const pdf = await PDFDocument.create();
  pdf.setTitle('Pôster A4');
  const images = await embedArtwork(pdf, bitmap, g);
  const font = guides ? await pdf.embedFont(StandardFonts.Helvetica) : null;
  const m = g.margin;
  const pdfY = y => (g.page_h - y) * pt;

  for (let i = 0; i < g.cols * g.rows; i++) {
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

    if (font) {
      for (const [x1, y1, x2, y2] of tile.marks) {
        page.drawLine({
          start: { x: x1 * pt, y: pdfY(y1) },
          end: { x: x2 * pt, y: pdfY(y2) },
          thickness: 0.45,
        });
      }
      page.drawText(tile.label, {
        x: (g.page_w * pt - font.widthOfTextAtSize(tile.label, 7)) / 2,
        y: pdfY(m - 1.2), size: 7, font,
      });
    }
  }
  return new Blob([await pdf.save()], { type: 'application/pdf' });
}
