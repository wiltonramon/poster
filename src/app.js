import { layout, sheet } from './layout.js';
import { drawPreview } from './preview.js';
import { decodeImage, validateImageFile } from './image.js';
import { exportPdf } from './export-pdf.js';

const byId = id => document.getElementById(id);
const form = byId('config');
const settingsFields = byId('poster-settings');
const view = byId('view');
const canvas = byId('preview');
const ctx = canvas.getContext('2d');
const download = byId('export');
const cancelExport = byId('cancel-export');
const pdfProgress = byId('pdf-progress');
const pdfProgressLabel = byId('pdf-progress-label');
const pdfProgressBar = byId('pdf-progress-bar');
const pdfProgressValue = byId('pdf-progress-value');
const fileInput = byId('file');
const empty = byId('empty');
const previewDetails = [canvas, view, byId('stats')];
const { orientation } = form.elements;
const autoOption = orientation.options[0];
const imageScale = byId('image-scale');
const scaleHelp = byId('scale-help');
const defaultScaleHelp = scaleHelp.textContent;
const scaleControl = byId('scale-control');
const mobile = window.matchMedia('(max-width: 740px)');
const numberFormat = new Intl.NumberFormat('pt-BR', {maximumFractionDigits: 2});
let source = null;
let geometry = null;
let loadVersion = 0;
let exportController = null;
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

function showPdfProgress(percent) {
  if (percent === 0) pdfProgressLabel.textContent = 'Gerando PDF…';
  if (percent === 100) pdfProgressLabel.textContent = 'PDF gerado.';
  pdfProgressBar.value = percent;
  pdfProgressValue.textContent = percent + '%';
  pdfProgress.hidden = false;
}

function setExporting(controller) {
  exportController = controller;
  const active = controller !== null;
  settingsFields.disabled = active;
  // On mobile, the slider is moved outside the fieldset.
  imageScale.disabled = active;
  fileInput.disabled = active;
  download.disabled = active || !geometry;
  cancelExport.hidden = !active;
  cancelExport.disabled = !active;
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
  byId('margin-legend').hidden = !visible || geometry.margin === 0;
  empty.hidden = visible;
  if (!visible) {
    empty.textContent = message;
    updateScaleHelp(false);
  }
}

function updateScaleHelp(clipped) {
  const message = clipped
    ? 'A imagem ultrapassa a área útil. O excedente será cortado no PDF.'
    : defaultScaleHelp;
  if (scaleHelp.textContent !== message) scaleHelp.textContent = message;
  scaleHelp.classList.toggle('scale-warning', clipped);
}

async function openImage(file) {
  if (!file || exportController) return;
  const version = ++loadVersion;
  source?.bitmap.close();
  source = geometry = null;
  download.disabled = true;
  pdfProgress.hidden = true;
  setPreview(false, 'Selecione uma imagem para ver como ela será dividida entre as folhas.');
  autoOption.textContent = 'Automática';
  byId('filename').textContent = file.name;
  status('Carregando imagem…');
  try {
    const format = await validateImageFile(file);
    if (version !== loadVersion) return;
    const bitmap = await decodeImage(file);
    if (version !== loadVersion) {
      bitmap.close();
      return;
    }
    source = { file, format, bitmap, width: bitmap.width, height: bitmap.height };
    refresh();
  } catch (error) {
    if (version === loadVersion) status(error.message, true);
  }
}

function refresh() {
  if (!source || exportController) return;
  pdfProgress.hidden = true;
  geometry = null;
  download.disabled = true;
  if (!validate()) {
    setPreview(false, 'Ajuste os campos para atualizar a prévia.');
    const field = form.querySelector('input:invalid');
    status(field?.validationMessage || 'Verifique a configuração das folhas.', true);
    return;
  }
  status();
  const data = layout(settings(), source.width, source.height);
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
  updateScaleHelp(data.clipped);
  setPreview(true);
  scheduleDraw();
  download.disabled = false;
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
  if (!exportController) drop.classList.add('drag');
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

imageScale.addEventListener('pointerdown', event => {
  const active = document.activeElement;
  // A touch drag can change a range input without moving focus away from a number field.
  if (event.pointerType === 'touch' && event.isPrimary && active?.form === form && active.type === 'number') {
    imageScale.focus({ preventScroll: true });
  }
});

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
cancelExport.addEventListener('click', () => {
  cancelExport.disabled = true;
  exportController?.abort();
});
form.addEventListener('submit', async event => {
  event.preventDefault();
  if (!source || !geometry || exportController || !validate()) return;
  const controller = new AbortController();
  const { signal } = controller;
  setExporting(controller);
  status();
  showPdfProgress(0);
  try {
    const { file } = source;
    const options = {
      guides: form.elements.guides.checked,
      excludeBlank: form.elements.excludeBlank.checked,
    };
    const { blob, skippedPages } = await exportPdf(source, geometry, options, showPdfProgress, signal);
    signal.throwIfAborted();
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = file.name.replace(/\.(png|jpe?g)$/i, '') + '-A4.pdf';
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 30_000);
    showPdfProgress(100);
    if (skippedPages > 0) {
      status(skippedPages === 1 ? '1 folha em branco excluída.' : `${skippedPages} folhas em branco excluídas.`);
    }
  } catch (error) {
    pdfProgress.hidden = true;
    if (signal.aborted) status('Geração do PDF cancelada.');
    else status(error.message, true);
  } finally {
    setExporting(null);
    if (signal.aborted) download.focus({ preventScroll: true });
  }
});
