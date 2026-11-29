export function layout(options, imageWidth, imageHeight) {
  const { cols, rows, margin, overlap, orientation, fit, scale } = options;
  const [page_w, page_h] = orientation === 'portrait' ? [210, 297] : [297, 210];
  const tile_w = page_w - 2 * margin;
  const tile_h = page_h - 2 * margin;
  const step_x = tile_w - overlap;
  const step_y = tile_h - overlap;
  const width = tile_w + (cols - 1) * step_x;
  const height = tile_h + (rows - 1) * step_y;
  const fitScale = fit === 'contain' ? Math.min : Math.max;
  const imageScale = fitScale(width / imageWidth, height / imageHeight) * scale / 100;
  const drawn_w = imageWidth * imageScale;
  const drawn_h = imageHeight * imageScale;

  return {
    cols, rows, margin, overlap, page_w, page_h, tile_w, tile_h,
    step_x, step_y, width, height, drawn_w, drawn_h,
    x: (width - drawn_w) / 2, y: (height - drawn_h) / 2,
    ppi: 25.4 / imageScale,
  };
}

// Coordinates are millimeters from the top left of the printed sheet.
export function sheet(g, index) {
  const row = Math.floor(index / g.cols);
  const col = index % g.cols;
  const left = g.margin;
  const right = left + g.tile_w;
  const bottom = left + g.tile_h;
  // The next sheet covers the flap to its left or above it.
  const keepRight = col + 1 < g.cols;
  const keepBottom = row + 1 < g.rows;
  const cuts = ['superior', 'esquerda'];
  const flaps = [];
  (keepRight ? flaps : cuts).push('direita');
  (keepBottom ? flaps : cuts).push('inferior');
  const cutLabel = 'Cortar: ' + cuts.join(', ');
  const flapLabel = flaps.length ? '  |  Abas: ' + flaps.join(', ') : '';
  return {
    x: left + g.x - col * g.step_x,
    y: left + g.y - row * g.step_y,
    label: `${index + 1}/${g.cols * g.rows}  |  Linha ${row + 1}, coluna ${col + 1}  |  ${cutLabel}${flapLabel}`,
    marks: [
      ...(keepRight ? [left] : [left, right]).flatMap(x => [
        [x, left - 3.5, x, left - 0.5],
        [x, bottom + 0.5, x, bottom + 3.5],
      ]),
      ...(keepBottom ? [left] : [left, bottom]).flatMap(y => [
        [left - 3.5, y, left - 0.5, y],
        [right + 0.5, y, right + 3.5, y],
      ]),
    ],
  };
}
