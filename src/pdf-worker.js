import { makePdf } from './pdf.js';

self.addEventListener('message', async ({ data: { source, geometry, guides, excludeBlank } }) => {
  try {
    const { blob, skippedPages } = await makePdf(source, geometry, { guides, excludeBlank }, percent => {
      self.postMessage({ type: 'progress', percent });
    });
    self.postMessage({ type: 'done', blob, skippedPages });
  } catch (error) {
    self.postMessage({ type: 'error', message: error.message });
  }
}, { once: true });

self.postMessage({
  type: 'ready',
  blankPagesOption: true,
  neighborGuides: true,
  supported: typeof OffscreenCanvas !== 'undefined' &&
    typeof OffscreenCanvas.prototype.convertToBlob === 'function' &&
    typeof createImageBitmap === 'function',
});
