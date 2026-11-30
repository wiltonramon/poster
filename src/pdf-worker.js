import { makePdf } from './pdf.js';

self.addEventListener('message', async ({ data: { source, geometry, guides } }) => {
  try {
    const { blob, skippedPages } = await makePdf(source, geometry, guides, percent => {
      self.postMessage({ type: 'progress', percent });
    });
    self.postMessage({ type: 'done', blob, skippedPages });
  } catch (error) {
    self.postMessage({ type: 'error', message: error.message });
  }
}, { once: true });

self.postMessage({
  type: 'ready',
  supported: typeof OffscreenCanvas !== 'undefined' &&
    typeof OffscreenCanvas.prototype.convertToBlob === 'function' &&
    typeof createImageBitmap === 'function',
});
