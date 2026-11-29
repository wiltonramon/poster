import assert from 'node:assert/strict';
import { test } from 'node:test';
import { layout, sheet } from '../../src/layout.js';
import { sheetGuides } from '../../src/guides.js';

const options = { cols: 3, rows: 2, margin: 10, overlap: 5, orientation: 'auto', fit: 'contain', scale: 100 };

test('divide a imagem na ordem das folhas e repete a faixa de sobreposição', () => {
  const g = layout({ ...options, orientation: 'portrait' }, 1600, 900);
  assert.deepEqual([g.page_w, g.page_h, g.width, g.height], [210, 297, 560, 549]);
  assert.deepEqual(
    Array.from({ length: 6 }, (_, index) => {
      const tile = sheet(g, index);
      return [tile.row, tile.col, Math.round(sheet(g, 0).x - tile.x), Math.round(sheet(g, 0).y - tile.y)];
    }),
    [[0, 0, 0, 0], [0, 1, 185, 0], [0, 2, 370, 0], [1, 0, 0, 272], [1, 1, 185, 272], [1, 2, 370, 272]],
  );
});

test('calcula a orientação automática e respeita a orientação manual', () => {
  const squareGrid = { ...options, cols: 2 };
  assert.equal(layout(squareGrid, 1600, 900).orientation, 'landscape');
  assert.equal(layout(squareGrid, 900, 1600).orientation, 'portrait');
  assert.equal(layout({ ...squareGrid, orientation: 'portrait' }, 1600, 900).orientation, 'portrait');
});

test('detecta o recorte fora da área montada em uma ou várias folhas', () => {
  for (const [cols, rows] of [[1, 1], [2, 2]]) {
    const config = { ...options, cols, rows, margin: 10.2 };
    assert.equal(layout(config, 1600, 900).clipped, false);
    assert.equal(layout({ ...config, scale: 101 }, 1600, 900).clipped, true);
    assert.equal(layout({ ...config, scale: 101 }, 900, 1600).clipped, true);
    assert.equal(layout({ ...config, fit: 'cover' }, 1600, 900).clipped, true);
    assert.equal(layout({ ...config, fit: 'cover', scale: 50 }, 1600, 900).clipped, false);
  }
});

test('marca os cortes externos e preserva abas à direita e abaixo nas emendas', () => {
  for (const overlap of [0, 5]) {
    for (const [cols, rows] of [[1, 1], [1, 3], [3, 1], [2, 2]]) {
      const g = layout({ ...options, cols, rows, overlap }, 1600, 900);
      const { margin, page_w, page_h } = g;
      for (let i = 0; i < cols * rows; i++) {
        const tile = sheet(g, i);
        const { cuts, labels } = sheetGuides(g, i, tile);
        const lastCol = tile.col === cols - 1;
        const lastRow = tile.row === rows - 1;
        const vertical = cuts.filter(([[x], [endX]]) => x === endX).map(([[x]]) => x);
        const horizontal = cuts.filter(([[, y], [, endY]]) => y === endY).map(([[, y]]) => y);
        assert.deepEqual(vertical, lastCol ? [margin, page_w - margin] : [margin]);
        assert.deepEqual(horizontal, lastRow ? [margin, page_h - margin] : [margin]);
        assert.deepEqual(
          labels.filter(label => label.text === 'ABA DE COLAGEM').map(label => label.angle),
          [...(lastCol ? [] : [90]), ...(lastRow ? [] : [0])],
        );
      }
    }
  }
});
