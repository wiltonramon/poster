import { sheet } from './layout.js';
import { guideStyle, sheetGuides } from './guides.js';

function strokePaths(ctx, paths) {
  ctx.beginPath();
  for (const [first, ...points] of paths) {
    ctx.moveTo(...first);
    for (const point of points) ctx.lineTo(...point);
  }
  ctx.stroke();
}

function drawGuides(ctx, guides) {
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.setLineDash(guideStyle.dash);
  ctx.strokeStyle = '#fff';
  ctx.lineWidth = guideStyle.keyline;
  strokePaths(ctx, guides.cuts);
  ctx.strokeStyle = '#202620';
  ctx.lineWidth = guideStyle.stroke;
  strokePaths(ctx, guides.cuts);
  ctx.setLineDash([]);
  strokePaths(ctx, guides.icons);

  ctx.fillStyle = '#202620';
  ctx.font = guideStyle.labelSize + 'px Arial';
  ctx.textAlign = 'center';
  for (const { text, x, y, angle } of guides.labels) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angle * Math.PI / 180);
    ctx.fillText(text, 0, 0);
    ctx.restore();
  }
  ctx.restore();
}

function drawMargins(ctx, width, height, margin, scale) {
  if (margin <= 0) return;
  const innerWidth = width - 2 * margin;
  const innerHeight = height - 2 * margin;
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 0, width, height);
  ctx.rect(margin, margin, innerWidth, innerHeight);
  ctx.fillStyle = '#e5eee8';
  ctx.fill('evenodd');
  ctx.lineWidth = 2.5 / scale;
  ctx.strokeStyle = '#fff';
  ctx.strokeRect(margin, margin, innerWidth, innerHeight);
  ctx.lineWidth = 1.25 / scale;
  ctx.strokeStyle = '#39765d';
  ctx.strokeRect(margin, margin, innerWidth, innerHeight);
  ctx.restore();
}

export function drawPreview(ctx, bitmap, g, pageIndex, guides) {
  const { canvas } = ctx;
  const individual = pageIndex !== null;
  // In the assembled view, the internal margins are hidden by the adjacent sheets.
  const { margin } = g;
  const width = individual ? g.page_w : g.width + 2 * margin;
  const height = individual ? g.page_h : g.height + 2 * margin;
  const scale = Math.min(1_100 / width, 900 / height);
  const pixelsWide = Math.ceil(width * scale);
  const pixelsHigh = Math.ceil(height * scale);
  if (canvas.width !== pixelsWide) canvas.width = pixelsWide;
  if (canvas.height !== pixelsHigh) canvas.height = pixelsHigh;
  const displayWidth = pixelsWide / 2 + 'px';
  if (canvas.style.width !== displayWidth) canvas.style.width = displayWidth;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, pixelsWide, pixelsHigh);
  ctx.setTransform(scale, 0, 0, scale, 0, 0);

  ctx.save();
  if (individual) {
    const tile = sheet(g, pageIndex);
    ctx.beginPath();
    ctx.rect(margin, margin, g.tile_w, g.tile_h);
    ctx.clip();
    ctx.drawImage(bitmap, tile.x, tile.y, g.drawn_w, g.drawn_h);
    ctx.restore();
    drawMargins(ctx, width, height, margin, scale);
    if (guides) drawGuides(ctx, sheetGuides(g, pageIndex, tile));
    return;
  }

  ctx.translate(margin, margin);
  ctx.beginPath();
  ctx.rect(0, 0, g.width, g.height);
  ctx.clip();
  ctx.drawImage(bitmap, g.x, g.y, g.drawn_w, g.drawn_h);
  ctx.fillStyle = '#e77a3638';
  ctx.strokeStyle = '#b04b28';
  ctx.lineWidth = 2 / scale;
  ctx.setLineDash([7 / scale, 5 / scale]);
  ctx.beginPath();
  for (let i = 1; i < g.cols; i++) {
    const x = i * g.step_x;
    ctx.fillRect(x, 0, g.overlap, g.height);
    ctx.moveTo(x, 0);
    ctx.lineTo(x, g.height);
  }
  for (let i = 1; i < g.rows; i++) {
    const y = i * g.step_y;
    ctx.fillRect(0, y, g.width, g.overlap);
    ctx.moveTo(0, y);
    ctx.lineTo(g.width, y);
  }
  ctx.stroke();
  ctx.restore();
  drawMargins(ctx, width, height, margin, scale);
}
