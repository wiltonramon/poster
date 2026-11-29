const pageSizes = { portrait: [210, 297], landscape: [297, 210] };

function paperGeometry(options, orientation) {
  const { cols, rows, margin, overlap } = options;
  const [page_w, page_h] = pageSizes[orientation];
  const tile_w = page_w - 2 * margin;
  const tile_h = page_h - 2 * margin;
  const step_x = tile_w - overlap;
  const step_y = tile_h - overlap;
  return {
    cols, rows, margin, overlap, page_w, page_h, tile_w, tile_h, step_x, step_y,
    width: tile_w + (cols - 1) * step_x,
    height: tile_h + (rows - 1) * step_y,
  };
}

function recommendedOrientation(portrait, landscape, imageWidth, imageHeight) {
  function fitRatio({ width, height }) {
    const x = width / imageWidth;
    const y = height / imageHeight;
    // At 100%, this is the area filled in contain mode or retained in cover mode.
    return Math.min(x, y) / Math.max(x, y);
  }
  const advantage = fitRatio(landscape) - fitRatio(portrait);
  return advantage > 1e-12 ? 'landscape' : 'portrait';
}

export function layout(options, imageWidth, imageHeight) {
  const papers = {
    portrait: paperGeometry(options, 'portrait'),
    landscape: paperGeometry(options, 'landscape'),
  };
  const recommendation = recommendedOrientation(papers.portrait, papers.landscape, imageWidth, imageHeight);
  const orientation = options.orientation === 'auto' ? recommendation : options.orientation;
  const paper = papers[orientation];
  const { width, height } = paper;
  const fitScale = options.fit === 'contain' ? Math.min : Math.max;
  const imageScale = fitScale(width / imageWidth, height / imageHeight) * options.scale / 100;
  const drawn_w = imageWidth * imageScale;
  const drawn_h = imageHeight * imageScale;
  // Ignore floating-point noise when the image fits exactly.
  const clipped = drawn_w - width > 1e-7 || drawn_h - height > 1e-7;
  return {
    ...paper, orientation, recommendation, drawn_w, drawn_h, clipped,
    x: (width - drawn_w) / 2, y: (height - drawn_h) / 2,
    ppi: 25.4 / imageScale,
  };
}

// Coordinates are millimeters from the top left of the printed sheet.
export function sheet(g, index) {
  const row = Math.floor(index / g.cols);
  const col = index % g.cols;
  return {
    row, col,
    x: g.margin + g.x - col * g.step_x,
    y: g.margin + g.y - row * g.step_y,
  };
}
