const ENGINE_LABELS = {
  'ppocr-v6-small': 'PP-OCRv6 Small',
  'ndlocr-lite': 'NDLOCR-Lite',
  rapidocr: 'RapidOCR · Japanese PP-OCR',
};

export function createOcrProvider(engine) {
  if (engine === 'tesseract') return new TesseractProvider();
  if (!ENGINE_LABELS[engine]) throw new Error(`Unknown OCR engine: ${engine}`);
  return new PaddleProvider(engine);
}

class PaddleProvider {
  constructor(engine) {
    this.engine = engine;
    this.worker = null;
    this.requestId = 0;
    this.pending = new Map();
    this.loadTimeMs = 0;
    this.backend = 'WASM';
    this.onProgress = () => {};
  }

  getName() { return ENGINE_LABELS[this.engine]; }

  init(onProgress) {
    const started = performance.now();
    this.onProgress = onProgress;
    this.worker = new Worker(new URL('./ocr-worker.js', import.meta.url), { type: 'module' });
    this.worker.onmessage = ({ data }) => {
      if (data.cmd === 'progress') { this.onProgress(data); return; }
      const pending = this.pending.get(data.id);
      if (!pending) return;
      this.pending.delete(data.id);
      if (data.cmd === 'error') pending.reject(new Error(data.error));
      else {
        if (data.loadTimeMs != null) this.loadTimeMs = data.loadTimeMs;
        if (data.backend) this.backend = data.backend;
        pending.resolve(data);
      }
    };
    this.worker.onerror = (error) => {
      const failure = new Error(error.message || 'OCR worker failed to load.');
      for (const pending of this.pending.values()) pending.reject(failure);
      this.pending.clear();
    };
    return this.send('init', { engine: this.engine }).then((result) => {
      this.loadTimeMs = result.loadTimeMs ?? performance.now() - started;
      this.backend = result.backend || this.backend;
    });
  }

  send(cmd, payload = {}, transfer = []) {
    const id = ++this.requestId;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.worker.postMessage({ cmd, id, ...payload }, transfer);
    });
  }

  async recognize(imageSource) {
    const canvas = imageSource instanceof HTMLCanvasElement ? imageSource : imageSource;
    this.onProgress({ stage: 'Recognizing screenshot…', progress: null });
    const bitmap = await createImageBitmap(canvas);
    const result = await this.send('recognize', { image: bitmap }, [bitmap]);
    return result.result;
  }

  async dispose() {
    if (!this.worker) return;
    try { await this.send('dispose'); } finally {
      this.worker.terminate();
      this.worker = null;
      for (const pending of this.pending.values()) pending.reject(new Error('OCR provider disposed'));
      this.pending.clear();
    }
  }
}

class TesseractProvider {
  async init(onProgress) {
    const started = performance.now();
    onProgress({ stage: 'Loading Tesseract.js module…', progress: null });
    const module = await import('https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/+esm');
    this.worker = await module.createWorker('jpn+chi_sim+chi_tra+eng', 1, {
      logger: (message) => onProgress({ stage: message.status, progress: message.progress ?? null }),
    });
    this.loadTimeMs = performance.now() - started;
    this.backend = 'WASM (Tesseract)';
    onProgress({ stage: 'Tesseract.js ready', progress: 1 });
  }

  getName() { return 'Tesseract.js · legacy/baseline'; }

  async recognize(image) {
    const started = performance.now();
    const { data } = await this.worker.recognize(image);
    return {
      lines: (data.lines || []).map((line) => ({
        text: line.text.trim(), confidence: line.confidence / 100,
        bbox: { x: line.bbox.x0, y: line.bbox.y0, width: line.bbox.x1 - line.bbox.x0, height: line.bbox.y1 - line.bbox.y0 },
      })),
      inferenceMs: performance.now() - started,
      backend: this.backend,
    };
  }

  async dispose() { await this.worker?.terminate(); this.worker = null; }
}
