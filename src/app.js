import { layout, sheet } from './layout.js';
import { makePdf } from './pdf.js';

const byId = id => document.getElementById(id);
const form = byId('config');
const view = byId('view');
const canvas = byId('preview');
const ctx = canvas.getContext('2d');
const download = byId('export');
const imageScale = byId('image-scale');
const numberFormat = new Intl.NumberFormat('pt-BR', {maximumFractionDigits: 2});
let source = null;
let geometry = null;
let loadVersion = 0;
let exporting = false;

function dimensions(width, height) {
  return numberFormat.format(width / 10) + ' × ' + numberFormat.format(height / 10) + ' cm';
}

function status(message = '', isError = false) {
  const el = byId('status');
  el.textContent = message;
  el.hidden = !message;
  el.classList.toggle('error', isError);
}

function settings() {
  const values = new FormData(form);
  return {
    cols: Number(values.get('cols')),
    rows: Number(values.get('rows')),
    margin: Number(values.get('margin')),
    overlap: Number(values.get('overlap')),
    orientation: values.get('orientation'),
    fit: values.get('fit'),
    scale: Number(values.get('scale')),
  };
}

function validate() {
  const margin = form.elements.margin;
  margin.setCustomValidity(form.elements.guides.checked && margin.value !== '' && Number(margin.value) < 5
    ? 'Use margem de pelo menos 5 mm ou desative as marcas de corte e a numeração.' : '');
  return form.checkValidity();
}

async function openImage(file) {
  if (!file || exporting) return;
  const version = ++loadVersion;
  source?.bitmap.close();
  source = geometry = null;
  download.disabled = true;
  canvas.hidden = view.hidden = byId('stats').hidden = true;
  byId('empty').hidden = false;
  byId('empty').textContent = 'Selecione uma imagem para ver como ela será dividida entre as folhas.';
  byId('filename').textContent = file.name;
  status('Carregando imagem…');
  try {
    if (file.size > 50 * 1024 * 1024) throw new Error('Selecione uma imagem de até 50 MB.');
    const header = new Uint8Array(await file.slice(0, 8).arrayBuffer());
    const png = [137, 80, 78, 71, 13, 10, 26, 10].every((byte, i) => header[i] === byte);
    const jpeg = header[0] === 255 && header[1] === 216 && header[2] === 255;
    if (!png && !jpeg) throw new Error('Selecione um arquivo PNG ou JPEG válido.');
    const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' }).catch(() => {
      throw new Error('Não foi possível abrir a imagem. Selecione um PNG ou JPEG válido.');
    });
    if (version !== loadVersion || bitmap.width * bitmap.height > 50_000_000) {
      bitmap.close();
      if (version !== loadVersion) return;
      throw new Error('Selecione uma imagem de até 50 megapixels.');
    }
    source = { file, bitmap };
    refresh();
  } catch (error) {
    if (version === loadVersion) status(error.message, true);
  }
}

function refresh() {
  if (!source) return;
  geometry = null;
  download.disabled = true;
  if (!validate()) {
    canvas.hidden = view.hidden = byId('stats').hidden = true;
    byId('empty').hidden = false;
    byId('empty').textContent = 'Ajuste os campos para atualizar a prévia.';
    const field = form.querySelector('input:invalid');
    status(field?.validationMessage || 'Verifique a configuração das folhas.', true);
    return;
  }
  if (!exporting) status();
  const data = layout(settings(), source.bitmap.width, source.bitmap.height);
  geometry = data;
  const selection = view.value;
  const total = data.cols * data.rows;
  if (view.dataset.cols !== String(data.cols) || view.options.length !== total + 1) {
    view.replaceChildren(new Option('Pôster montado', ''));
    for (let i = 0; i < total; i++) {
      const row = Math.floor(i / data.cols) + 1;
      const col = i % data.cols + 1;
      view.add(new Option('Folha ' + (i + 1) + ' · Linha ' + row + ', coluna ' + col, i));
    }
    if (selection !== '' && Number(selection) < total) view.value = selection;
    view.dataset.cols = data.cols;
  }
  byId('pages').textContent = total + ' · ' + data.cols + ' × ' + data.rows;
  byId('dimensions').textContent = dimensions(data.width, data.height);
  byId('image-dimensions').textContent = dimensions(data.drawn_w, data.drawn_h);
  byId('ppi').textContent = numberFormat.format(data.ppi) + ' ppi';
  byId('empty').hidden = true;
  canvas.hidden = view.hidden = byId('stats').hidden = false;
  draw();
  download.disabled = exporting;
}

function draw() {
  if (!geometry || !source) return;
  const g = geometry;
  const showSheet = view.value !== '';
  const width = showSheet ? g.page_w : g.width;
  const height = showSheet ? g.page_h : g.height;
  const scale = Math.min(1_100 / width, 900 / height);
  canvas.width = Math.ceil(width * scale);
  canvas.height = Math.ceil(height * scale);
  canvas.style.width = (canvas.width / 2) + 'px';
  ctx.setTransform(scale, 0, 0, scale, 0, 0);

  if (showSheet) {
    const tile = sheet(g, Number(view.value));
    const m = g.margin;
    ctx.save();
    ctx.beginPath();
    ctx.rect(m, m, g.tile_w, g.tile_h);
    ctx.clip();
    ctx.drawImage(source.bitmap, tile.x, tile.y, g.drawn_w, g.drawn_h);
    ctx.restore();
    if (form.elements.guides.checked) {
      ctx.lineWidth = 0.18;
      ctx.strokeStyle = '#202620';
      ctx.beginPath();
      for (const [x1, y1, x2, y2] of tile.marks) {
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, y2);
      }
      ctx.stroke();
      ctx.font = '2.5px Arial';
      ctx.textAlign = 'center';
      ctx.fillText(tile.label, width / 2, m - 1.2);
    }
    return;
  }

  ctx.drawImage(source.bitmap, g.x, g.y, g.drawn_w, g.drawn_h);
  ctx.fillStyle = '#e77a3638';
  ctx.strokeStyle = '#b04b28';
  ctx.lineWidth = 2 / scale;
  ctx.setLineDash([7 / scale, 5 / scale]);
  ctx.beginPath();
  for (let i = 1; i < g.cols; i++) {
    const x = i * g.step_x;
    ctx.fillRect(x, 0, g.overlap, height);
    ctx.moveTo(x, 0); ctx.lineTo(x, height);
  }
  for (let i = 1; i < g.rows; i++) {
    const y = i * g.step_y;
    ctx.fillRect(0, y, width, g.overlap);
    ctx.moveTo(0, y); ctx.lineTo(width, y);
  }
  ctx.stroke();
}

byId('file').addEventListener('change', event => {
  openImage(event.target.files[0]);
  event.target.value = '';
});
const drop = byId('drop');
drop.addEventListener('dragover', event => {
  event.preventDefault();
  drop.classList.add('drag');
});
drop.addEventListener('dragleave', () => drop.classList.remove('drag'));
drop.addEventListener('drop', event => {
  event.preventDefault();
  drop.classList.remove('drag');
  openImage(event.dataTransfer.files[0]);
});
form.addEventListener('input', event => {
  if (event.target === imageScale) {
    const percent = imageScale.value + '%';
    byId('scale-value').textContent = percent;
    imageScale.setAttribute('aria-valuetext', percent);
  }
  if (event.target.type !== 'file') refresh();
});
view.addEventListener('change', draw);
form.addEventListener('submit', async event => {
  event.preventDefault();
  if (!source || !geometry || exporting || !validate()) return;
  exporting = true;
  download.disabled = byId('file').disabled = true;
  status('Gerando PDF…');
  try {
    const file = source.file;
    const blob = await makePdf(source.bitmap, geometry, form.elements.guides.checked);
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = file.name.replace(/\.(png|jpe?g)$/i, '') + '-A4.pdf';
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 30_000);
    status('PDF gerado.');
  } catch (error) {
    status(error.message, true);
  } finally {
    exporting = false;
    byId('file').disabled = false;
    download.disabled = !source || !geometry;
  }
});
