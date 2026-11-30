// All measurements are in millimeters. PDF and canvas use the same artwork.
export const guideStyle = {
  dash: [2.2, 1.35],
  keyline: 0.65,
  stroke: 0.23,
  labelSize: 2.45,
};

const scissors = [
  [[-1, 1.45], [0.95, 2.55], [3.15, 3.6]],
  [[-1, 3.25], [0.95, 2.55], [3.15, 1.05]],
  [[-1, 1.45], [-1.55, 0.8], [-2.6, 0.75], [-3.1, 1.25], [-2.7, 1.95], [-1.7, 2.05], [-1, 1.45]],
  [[-1, 3.25], [-1.65, 2.75], [-2.65, 2.75], [-3.1, 3.35], [-2.55, 3.95], [-1.55, 3.95], [-1, 3.25]],
];

export function sheetGuides(g, index, { row, col }, printedSheets) {
  const m = g.margin;
  const right = g.page_w - m;
  const bottom = g.page_h - m;
  const hasRightNeighbor = col + 1 < g.cols && (!printedSheets || printedSheets.has(index + 1));
  const hasBottomNeighbor = row + 1 < g.rows && (!printedSheets || printedSheets.has(index + g.cols));
  const inset = Math.min(4, m - 0.5);
  const cuts = [];
  const icons = [];
  const labels = [];

  // Compass moves the icon into the paper strip that will be discarded.
  function cut(a, b, origin, along, outward) {
    cuts.push([a, b]);
    icons.push(...scissors.map(path => path.map(([x, y]) => [
      origin[0] + x * along[0] + y * outward[0],
      origin[1] + x * along[1] + y * outward[1],
    ])));
  }

  cut([inset, m], [g.page_w - inset, m], [m + 11, m], [1, 0], [0, -1]);
  cut([m, inset], [m, g.page_h - inset], [m, m + 11], [0, 1], [-1, 0]);
  if (!hasRightNeighbor) {
    cut([right, inset], [right, g.page_h - inset], [right, m + 11], [0, 1], [1, 0]);
  } else {
    labels.push({ text: 'ABA DE COLAGEM', x: right + m / 2 - 0.7, y: g.page_h / 2, angle: 90 });
  }
  if (!hasBottomNeighbor) {
    cut([inset, bottom], [g.page_w - inset, bottom], [m + 11, bottom], [1, 0], [0, 1]);
  } else {
    labels.push({ text: 'ABA DE COLAGEM', x: g.page_w / 2, y: bottom + m / 2 + 0.7, angle: 0 });
  }

  labels.push({
    text: `${index + 1}/${g.cols * g.rows}  |  Linha ${row + 1}, coluna ${col + 1}`,
    x: g.page_w / 2, y: m - 1.2, angle: 0,
  });
  return { cuts, icons, labels };
}
