const MODEL_CONFIG = {
  'ppocr-v6-small': {
    det: 'https://huggingface.co/PaddlePaddle/PP-OCRv6_small_det_onnx/resolve/28fe5895c24fd108c19eb3e8479f4ab385fbfc62/inference.onnx',
    rec: 'https://huggingface.co/PaddlePaddle/PP-OCRv6_small_rec_onnx/resolve/b8f84f0b80c529de40b4fbb3544b84fa7233a513/inference.onnx',
    yaml: 'https://huggingface.co/PaddlePaddle/PP-OCRv6_small_rec_onnx/resolve/b8f84f0b80c529de40b4fbb3544b84fa7233a513/inference.yml',
  },
  'ppocr-v5-mobile': {
    det: 'https://huggingface.co/PaddlePaddle/PP-OCRv5_mobile_det_onnx/resolve/e6f4fa85f00e168c862bc462aebca69eef9b3d3d/inference.onnx',
    rec: 'https://huggingface.co/PaddlePaddle/PP-OCRv5_mobile_rec_onnx/resolve/ed152b8b495f84de93cda5709d768548a9127622/inference.onnx',
    yaml: 'https://huggingface.co/PaddlePaddle/PP-OCRv5_mobile_rec_onnx/resolve/ed152b8b495f84de93cda5709d768548a9127622/inference.yml',
  },
};

const CACHE_NAME = 'maichuni-ocr-models-v1';
let service = null;
let ortModule = null;

self.onmessage = async ({ data }) => {
  try {
    if (data.cmd === 'init') await initialize(data);
    else if (data.cmd === 'recognize') await recognize(data);
    else if (data.cmd === 'dispose') await dispose(data.id);
  } catch (error) {
    self.postMessage({ cmd: 'error', id: data.id, error: error.message || String(error) });
  }
};

async function download(url, label) {
  const cache = await caches.open(CACHE_NAME);
  const cached = await cache.match(url);
  if (cached) {
    self.postMessage({ cmd: 'progress', stage: `Cache: ${label}`, progress: 1 });
    return cached.arrayBuffer();
  }
  self.postMessage({ cmd: 'progress', stage: `Downloading ${label}`, progress: null });
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Download failed (${response.status}): ${url}`);
  const size = Number(response.headers.get('content-length'));
  const reader = response.body.getReader();
  const chunks = [];
  let received = 0;
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    chunks.push(value);
    received += value.length;
    self.postMessage({ cmd: 'progress', stage: `Downloading ${label}`, progress: size ? received / size : null });
  }
  const bytes = new Uint8Array(received);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.length; }
  const buffer = bytes.buffer;
  await cache.put(url, new Response(buffer.slice(0)));
  return buffer;
}

async function initialize({ engine, id }) {
  await dispose();
  const started = performance.now();
  const config = MODEL_CONFIG[engine];
  if (!config) throw new Error(`Unsupported PP-OCR engine: ${engine}`);
  if (!ortModule) {
    const ortUrl = 'https://esm.sh/onnxruntime-web@1.24.3?target=es2022';
    ortModule = await import(ortUrl);
  }
  const ort = ortModule.default || ortModule;
  if (!self.crossOriginIsolated) ort.env.wasm.numThreads = 1;
  ort.env.wasm.wasmPaths = 'https://cdn.jsdelivr.net/npm/onnxruntime-web@1.24.3/dist/';
  const det = await download(config.det, `${engine} detector`);
  const rec = await download(config.rec, `${engine} recognizer`);
  const yaml = await download(config.yaml, `${engine} dictionary config`);
  const yamlText = new TextDecoder().decode(yaml);
  self.postMessage({ cmd: 'progress', stage: 'Initializing multilingual OCR engine', progress: null });
  const moduleUrl = 'https://esm.sh/ppu-paddle-ocr@6.8.0/web?bundle&target=es2022&deps=onnxruntime-web@1.24.3';
  const Paddle = await import(moduleUrl);
  const characters = parseCharacterDictionary(yamlText);
  if (!characters.length) throw new Error('Recognizer dictionary is missing from inference.yml');
  const dictionary = new TextEncoder().encode(`${characters.join('\n')}\n `).buffer;
  service = new Paddle.PaddleOcrService({
    model: { detection: det, recognition: rec, charactersDictionary: dictionary },
    processing: { engine: 'canvas-native' },
    session: { executionProviders: ['wasm'] },
  });
  await service.initialize();
  self.postMessage({ cmd: 'init-complete', id, loadTimeMs: performance.now() - started, backend: 'WASM' });
}

function parseCharacterDictionary(yaml) {
  const start = yaml.indexOf('  character_dict:');
  if (start < 0) throw new Error('PostProcess.character_dict not found in model inference.yml');
  const lines = yaml.slice(start).split(/\r?\n/).slice(1);
  const characters = [];
  for (const line of lines) {
    if (!/^\s{2,}-\s?/.test(line)) break;
    const raw = line.replace(/^\s*-\s?/, '');
    if (raw === 'null' || raw === '~') continue;
    if (raw.startsWith("'") && raw.endsWith("'")) characters.push(raw.slice(1, -1).replaceAll("''", "'"));
    else if (raw.startsWith('"') && raw.endsWith('"')) characters.push(JSON.parse(raw));
    else characters.push(raw.trim());
  }
  return characters;
}

async function recognize({ image, id }) {
  if (!service) throw new Error('PP-OCR is not initialized');
  const started = performance.now();
  let canvas = null;
  try {
    if (typeof OffscreenCanvas === 'undefined') {
      throw new Error('此瀏覽器不支援 OCR Worker 的 OffscreenCanvas，請改用最新版 Chrome、Edge 或 Firefox。');
    }
    canvas = new OffscreenCanvas(image.width, image.height);
    const context = canvas.getContext('2d', { willReadFrequently: true });
    if (!context) throw new Error('無法建立 OCR 畫布內容；請改用最新版瀏覽器。');
    context.drawImage(image, 0, 0);
    const result = await service.recognize(canvas, { flatten: true });
    const lines = (result.results || []).map((line) => ({
      text: String(line.text || '').trim(),
      confidence: Number(line.confidence ?? 0),
      bbox: { x: line.box?.x ?? 0, y: line.box?.y ?? 0, width: line.box?.width ?? 0, height: line.box?.height ?? 0 },
    })).filter((line) => line.text);
    self.postMessage({ cmd: 'recognize-complete', id, result: { lines, inferenceMs: performance.now() - started, backend: 'WASM' } });
  } finally {
    image.close?.();
  }
}

async function dispose(id) {
  if (service) await service.destroy();
  service = null;
  self.postMessage({ cmd: 'dispose-complete', id });
}
