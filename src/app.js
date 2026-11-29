import { layout, sheet } from './layout.js';
import { drawPreview } from './preview.js';

const byId = id => document.getElementById(id);
const form = byId('config');
const view = byId('view');
const canvas = byId('preview');
const ctx = canvas.getContext('2d');
const download = byId('export');
const fileInput = byId('file');
const empty = byId('empty');
const previewDetails = [canvas, view, byId('stats')];
const { orientation } = form.elements;
const autoOption = orientation.options[0];
const imageScale = byId('image-scale');
const scaleControl = byId('scale-control');
const mobile = window.matchMedia('(max-width: 740px)');
const numberFormat = new Intl.NumberFormat('pt-BR', {maximumFractionDigits: 2});
let source = null;
let geometry = null;
let loadVersion = 0;
let exporting = false;
let frame = null;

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

function setPreview(visible, message) {
  for (const element of previewDetails) element.hidden = !visible;
  empty.hidden = visible;
  if (!visible) empty.textContent = message;
}

async function openImage(file) {
  if (!file || exporting) return;
  const version = ++loadVersion;
  source?.bitmap.close();
  source = geometry = null;
  download.disabled = true;
  setPreview(false, 'Selecione uma imagem para ver como ela será dividida entre as folhas.');
  autoOption.textContent = 'Automática';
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
    setPreview(false, 'Ajuste os campos para atualizar a prévia.');
    const field = form.querySelector('input:invalid');
    status(field?.validationMessage || 'Verifique a configuração das folhas.', true);
    return;
  }
  if (!exporting) status();
  const data = layout(settings(), source.bitmap.width, source.bitmap.height);
  geometry = data;
  autoOption.textContent = data.recommendation === 'portrait'
    ? 'Automática · Retrato' : 'Automática · Paisagem';
  const selection = view.value;
  const total = data.cols * data.rows;
  if (view.dataset.cols !== String(data.cols) || view.options.length !== total + 1) {
    view.replaceChildren(new Option('Pôster montado', ''));
    for (let i = 0; i < total; i++) {
      const { row, col } = sheet(data, i);
      view.add(new Option(`Folha ${i + 1} · Linha ${row + 1}, coluna ${col + 1}`, i));
    }
    if (selection !== '' && Number(selection) < total) view.value = selection;
    view.dataset.cols = data.cols;
  }
  byId('pages').textContent = total + ' · ' + data.cols + ' × ' + data.rows;
  byId('dimensions').textContent = dimensions(data.width, data.height);
  byId('image-dimensions').textContent = dimensions(data.drawn_w, data.drawn_h);
  byId('ppi').textContent = numberFormat.format(data.ppi) + ' ppi';
  setPreview(true);
  scheduleDraw();
  download.disabled = exporting;
}

function scheduleDraw() {
  if (frame !== null) return;
  frame = requestAnimationFrame(() => {
    frame = null;
    if (!geometry || !source) return;
    const page = view.value === '' ? null : Number(view.value);
    drawPreview(ctx, source.bitmap, geometry, page, form.elements.guides.checked);
  });
}

fileInput.addEventListener('change', event => {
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
function placeScaleControl() {
  const slot = byId(mobile.matches ? 'mobile-scale-slot' : 'desktop-scale-slot');
  slot.append(scaleControl);
}

mobile.addEventListener('change', placeScaleControl);
placeScaleControl();

imageScale.addEventListener('input', () => {
  const percent = imageScale.value + '%';
  byId('scale-value').textContent = percent;
  imageScale.setAttribute('aria-valuetext', percent);
  refresh();
});
form.addEventListener('input', event => {
  if (event.target !== fileInput && event.target !== imageScale) refresh();
});
view.addEventListener('change', scheduleDraw);
form.addEventListener('submit', async event => {
  event.preventDefault();
  if (!source || !geometry || exporting || !validate()) return;
  exporting = true;
  download.disabled = fileInput.disabled = true;
  status('Gerando PDF…');
  try {
    const { file, bitmap } = source;
    const currentLayout = geometry;
    const guides = form.elements.guides.checked;
    const { makePdf } = await import('./pdf.js');
    const blob = await makePdf(bitmap, currentLayout, guides);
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
    fileInput.disabled = false;
    download.disabled = !source || !geometry;
  }
});
