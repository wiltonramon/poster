async function exportInWorker(source, geometry, guides, onProgress) {
  if (typeof Worker === 'undefined' || typeof OffscreenCanvas === 'undefined') return null;
  let worker;
  try {
    worker = new Worker(new URL('./pdf-worker.js', import.meta.url), { type: 'module' });
  } catch {
    return null;
  }

  try {
    return await new Promise((resolve, reject) => {
      let started = false;
      function workerFailed(event) {
        event.preventDefault();
        if (started) reject(new Error('O navegador interrompeu a geração do PDF.'));
        else resolve(null);
      }
      worker.onerror = workerFailed;
      worker.onmessageerror = workerFailed;
      worker.onmessage = ({ data }) => {
        switch (data.type) {
          case 'ready': {
            if (!data.supported) {
              resolve(null);
              break;
            }
            // The preview keeps its own bitmap. Send only the original file and dimensions.
            const { file, format, width, height } = source;
            try {
              worker.postMessage({ source: { file, format, width, height }, geometry, guides });
              started = true;
            } catch {
              resolve(null);
            }
            break;
          }
          case 'progress':
            onProgress(data.percent);
            break;
          case 'done':
            resolve({ blob: data.blob, skippedPages: data.skippedPages ?? 0 });
            break;
          case 'error':
            reject(new Error(data.message));
            break;
        }
      };
    });
  } finally {
    worker.terminate();
  }
}

export async function exportPdf(source, geometry, guides, onProgress) {
  const result = await exportInWorker(source, geometry, guides, onProgress);
  if (result) return result;

  const { makePdf } = await import('./pdf.js');
  return makePdf(source, geometry, guides, onProgress);
}
