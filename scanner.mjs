const pdfBase = new URL('./vendor/pdfjs-5.6.205/', import.meta.url).href;
const maxBytes = 50 * 1024 * 1024;
const maxPages = 200;
let pdfLoader;

async function loadPdf() {
  pdfLoader ??= import(pdfBase + 'legacy/build/pdf.min.mjs').then(pdf => {
    pdf.GlobalWorkerOptions.workerSrc = pdfBase + 'legacy/build/pdf.worker.min.mjs';
    return pdf;
  }).catch(error => { pdfLoader = undefined; throw error; });
  return pdfLoader;
}

async function fileType(file) {
  if (!file.size || file.size > maxBytes) throw new Error('sizeError');
  const bytes = new Uint8Array(await file.slice(0, 8).arrayBuffer());
  if ([37, 80, 68, 70, 45].every((byte, index) => byte === bytes[index])) return 'pdf';
  if ([137, 80, 78, 71, 13, 10, 26, 10].every((byte, index) => byte === bytes[index])) return 'image';
  if ([255, 216, 255].every((byte, index) => byte === bytes[index])) return 'image';
  throw new Error('formatError');
}

async function rasterize(page) {
  const unscaled = page.getViewport({ scale: 1 });
  if (Math.min(unscaled.width, unscaled.height) < 100 || Math.max(unscaled.width, unscaled.height) > 1500) {
    throw new Error('pdfSizeError');
  }
  const scale = Math.min(230 / 72, 3200 / Math.max(unscaled.width, unscaled.height));
  const viewport = page.getViewport({ scale });
  const canvas = document.createElement('canvas');
  canvas.width = Math.ceil(viewport.width);
  canvas.height = Math.ceil(viewport.height);
  try {
    const canvasContext = canvas.getContext('2d', { alpha: false });
    await page.render({ canvasContext, viewport, canvas }).promise;
    const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
    if (!blob) throw new Error('rasterError');
    return blob.arrayBuffer();
  } finally {
    canvas.width = 0;
    canvas.height = 0;
  }
}

export async function* scanFile(file, worker, signal, progress) {
  const type = await fileType(file);
  if (type === 'image') {
    signal.throwIfAborted();
    yield { page: 1, rows: await worker.scan(await file.arrayBuffer(), signal) };
    return;
  }
  const pdf = await loadPdf();
  signal.throwIfAborted();
  const task = pdf.getDocument({
    data: new Uint8Array(await file.arrayBuffer()),
    isEvalSupported: false,
    maxImageSize: 25_000_000,
    cMapUrl: pdfBase + 'cmaps/',
    standardFontDataUrl: pdfBase + 'standard_fonts/',
    wasmUrl: pdfBase + 'wasm/',
    iccUrl: pdfBase + 'iccs/',
  });
  try {
    const document = await task.promise;
    if (document.numPages > maxPages) throw new Error('pdfPageError');
    for (let index = 1; index <= document.numPages; index += 1) {
      signal.throwIfAborted();
      progress(index, document.numPages);
      const page = await document.getPage(index);
      try {
        yield { page: index, rows: await worker.scan(await rasterize(page), signal) };
      } finally {
        page.cleanup();
      }
    }
  } finally {
    await task.destroy();
  }
}

export class ScanWorker {
  #worker;

  close() {
    this.#worker?.terminate();
    this.#worker = undefined;
  }

  scan(buffer, signal) {
    signal.throwIfAborted();
    this.#worker ??= new Worker(new URL('./scan-worker.js?v=4', import.meta.url), { type: 'module' });
    return new Promise((resolve, reject) => {
      const worker = this.#worker;
      const finish = (error, rows) => {
        clearTimeout(timeout);
        signal.removeEventListener('abort', abort);
        worker.onmessage = null;
        worker.onerror = null;
        if (error) {
          this.close();
          reject(error);
        } else {
          resolve(rows);
        }
      };
      const abort = () => finish(signal.reason);
      const timeout = setTimeout(() => finish(new Error('timeout')), 120_000);
      signal.addEventListener('abort', abort, { once: true });
      worker.onerror = () => finish(new Error('workerError'));
      worker.onmessage = ({ data }) => {
        if (data.error) {
          console.warn('Avan scanner (' + data.stage + '): ' + data.detail);
          finish(new Error('scanError'));
        } else {
          finish(null, data.rows);
        }
      };
      worker.postMessage(buffer, [buffer]);
    });
  }
}
