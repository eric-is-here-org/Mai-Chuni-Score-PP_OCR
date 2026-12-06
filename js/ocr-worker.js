const MODEL_CONFIG = {
  'ppocr-v6-small': {
    det: 'https://huggingface.co/PaddlePaddle/PP-OCRv6_small_det_onnx/resolve/28fe5895c24fd108c19eb3e8479f4ab385fbfc62/inference.onnx',
    rec: 'https://huggingface.co/PaddlePaddle/PP-OCRv6_small_rec_onnx/resolve/b8f84f0b80c529de40b4fbb3544b84fa7233a513/inference.onnx',
    yaml: 'https://huggingface.co/PaddlePaddle/PP-OCRv6_small_rec_onnx/resolve/b8f84f0b80c529de40b4fbb3544b84fa7233a513/inference.yml',
  },
  rapidocr: {
    det: 'https://huggingface.co/opticsWolf/rapidocr-ppocrv5-onnx/resolve/d19f569c677b3b883276a901a2cefe1aaf0e36a6/ppocrv5_det_infer.onnx',
    rec: 'https://huggingface.co/tobiichioriguchi/japan_PP-OCRv3_mobile_rec_onnx/resolve/1c772b3dd782e6ac4e61aba8bfe9683bee3334fc/inference.onnx',
    yaml: 'https://huggingface.co/tobiichioriguchi/japan_PP-OCRv3_mobile_rec_onnx/resolve/1c772b3dd782e6ac4e61aba8bfe9683bee3334fc/inference.yml',
  },
};

const CACHE_NAME = 'maichuni-ocr-models-v2';
const ORT_VERSION = '1.26.0';
const MEIKI_DET_URL = 'https://huggingface.co/rtr46/meiki.text.detect.v0/resolve/a9cffa4f60cbf72ddb87edf19c6f98a01cd042e6/meiki.text.detect.v0.1.960x544.onnx';
const MEIKI_REC_URL = 'https://huggingface.co/rtr46/meiki.txt.recognition.v0/resolve/a28cf5874dc2438ebb1c86336be26bcec51e3375/meiki.text.rec.v0.960x32.onnx';
const MEIKI_SWAPPED_PAIRS = { 儡傀: '傀儡', 談冗: '冗談', 汰淘: '淘汰', 沱滂: '滂沱', 攣痙: '痙攣', 酊酩: '酩酊', 麭麺: '麺麭', 哭慟: '慟哭' };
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
  await cache.put(url, new Response(bytes.buffer.slice(0)));
  return bytes.buffer;
}

async function getOrt() {
  if (!ortModule) ortModule = await import(`https://esm.sh/onnxruntime-web@${ORT_VERSION}?target=es2022`);
  const ort = ortModule.default || ortModule;
  if (!self.crossOriginIsolated) ort.env.wasm.numThreads = 1;
  ort.env.wasm.wasmPaths = `https://cdn.jsdelivr.net/npm/onnxruntime-web@${ORT_VERSION}/dist/`;
  return ort;
}

async function initialize({ engine, id }) {
  await dispose();
  const started = performance.now();
  if (engine === 'tesseract') throw new Error('Tesseract does not use the ONNX worker');
  if (engine === 'meikiocr') await initializeMeiki();
  else if (MODEL_CONFIG[engine]) await initializePaddle(engine);
  else throw new Error(`Unsupported OCR engine: ${engine}`);
  self.postMessage({ cmd: 'init-complete', id, loadTimeMs: performance.now() - started, backend: service.backend });
}

async function initializePaddle(engine) {
  const config = MODEL_CONFIG[engine];
  const [det, rec, yaml] = await Promise.all([
    download(config.det, `${engine} detector`),
    download(config.rec, `${engine} recognizer`),
    download(config.yaml, `${engine} dictionary config`),
  ]);
  const characters = parseCharacterDictionary(new TextDecoder().decode(yaml));
  if (!characters.length) throw new Error('Recognizer dictionary is missing from inference.yml');
  self.postMessage({ cmd: 'progress', stage: 'Preparing multilingual OCR engine', progress: null });
  const { PaddleOcrService } = await import('https://esm.sh/ppu-paddle-ocr@6.8.0/web?bundle&target=es2022&deps=onnxruntime-web@1.24.3');
  const paddle = new PaddleOcrService({
    model: { detection: det, recognition: rec, charactersDictionary: new TextEncoder().encode(`${characters.join('\n')}\n `).buffer },
    processing: { engine: 'canvas-native' },
    session: { executionProviders: ['wasm'] },
  });
  try {
    await paddle.initialize();
    service = { type: 'paddle', instance: paddle, backend: 'WASM' };
  } catch (error) {
    await paddle.destroy();
    throw error;
  }
}

async function initializeMeiki() {
  const ort = await getOrt();
  const [detBytes, recBytes] = await Promise.all([
    download(MEIKI_DET_URL, 'MeikiOCR text detector'),
    download(MEIKI_REC_URL, 'MeikiOCR recognizer'),
  ]);
  self.postMessage({ cmd: 'progress', stage: 'Preparing MeikiOCR sessions', progress: null });

  let detector = null;
  let recognizer = null;
  let backend = 'WASM';
  try {
    if (navigator.gpu && typeof navigator.gpu.requestAdapter === 'function') {
      try {
        detector = await ort.InferenceSession.create(detBytes, { executionProviders: ['webgpu'] });
        recognizer = await ort.InferenceSession.create(recBytes, { executionProviders: ['webgpu'] });
        backend = 'WebGPU';
      } catch {
        await detector?.release();
        await recognizer?.release();
        detector = null;
        recognizer = null;
      }
    }
    if (!detector) {
      detector = await ort.InferenceSession.create(detBytes, { executionProviders: ['wasm'] });
      recognizer = await ort.InferenceSession.create(recBytes, { executionProviders: ['wasm'] });
    }
    service = { type: 'meiki', detector, recognizer, backend };
  } catch (error) {
    await detector?.release();
    await recognizer?.release();
    throw error;
  }
}

function parseCharacterDictionary(yaml) {
  const match = yaml.match(/^  character_dict:\s*\r?\n((?:\s+-.*\r?\n?)+)/m);
  if (!match) throw new Error('PostProcess.character_dict not found in inference.yml');
  const characters = [];
  for (const line of match[1].split(/\r?\n/)) {
    const item = line.match(/^\s+-\s?(.*)$/);
    if (!item || item[1] === 'null' || item[1] === '~') continue;
    const raw = item[1];
    if (raw === "''") characters.push("'");
    else if (raw.startsWith("'") && raw.endsWith("'")) characters.push(raw.slice(1, -1).replaceAll("''", "'"));
    else if (raw.startsWith('"') && raw.endsWith('"')) characters.push(JSON.parse(raw));
    else characters.push(raw.trim());
  }
  return characters;
}

async function recognize({ image, id }) {
  if (!service) throw new Error('OCR engine is not initialized');
  const started = performance.now();
  try {
    const lines = service.type === 'meiki'
      ? await recognizeMeiki(image)
      : await recognizePaddle(image);
    self.postMessage({ cmd: 'recognize-complete', id, result: { lines, inferenceMs: performance.now() - started, backend: service.backend } });
  } finally {
    image.close?.();
  }
}

async function recognizePaddle(image) {
  if (typeof OffscreenCanvas === 'undefined') throw new Error('This browser does not support OffscreenCanvas in OCR workers.');
  const canvas = new OffscreenCanvas(image.width, image.height);
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Could not create OCR image canvas.');
  context.drawImage(image, 0, 0);
  const png = await (await canvas.convertToBlob({ type: 'image/png' })).arrayBuffer();
  const result = await service.instance.recognize(png, { flatten: true });
  return (result.results || []).map((line) => ({
    text: String(line.text || '').trim(), confidence: Number(line.confidence ?? 0),
    bbox: { x: line.box?.x ?? 0, y: line.box?.y ?? 0, width: line.box?.width ?? 0, height: line.box?.height ?? 0 },
  })).filter((line) => line.text);
}

function meikiCanvas(width, height) {
  if (typeof OffscreenCanvas === 'undefined') throw new Error('This browser does not support OffscreenCanvas in OCR workers.');
  const canvas = new OffscreenCanvas(width, height);
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (!context) throw new Error('Could not create MeikiOCR input canvas.');
  return context;
}

function meikiTensor(ort, context) {
  const { width, height } = context.canvas;
  const rgba = context.getImageData(0, 0, width, height).data;
  const plane = width * height;
  const data = new Float32Array(3 * plane);
  // MeikiOCR feeds OpenCV BGR frames straight into both models.
  for (let i = 0; i < plane; i++) {
    data[i] = rgba[i * 4 + 2] / 255;
    data[plane + i] = rgba[i * 4 + 1] / 255;
    data[2 * plane + i] = rgba[i * 4] / 255;
  }
  return new ort.Tensor('float32', data, [1, 3, height, width]);
}

function sizeTensor(ort, width, height) {
  return new ort.Tensor('int64', BigInt64Array.from([BigInt(width), BigInt(height)]), [1, 2]);
}

async function recognizeMeiki(image) {
  const ort = await getOrt();
  const { detector } = service;
  const { width, height } = image;
  const scale = Math.min(960 / width, 544 / height);
  const detContext = meikiCanvas(960, 544);
  detContext.drawImage(image, 0, 0, Math.trunc(width * scale), Math.trunc(height * scale));
  const output = await detector.run({
    [detector.inputNames[0]]: meikiTensor(ort, detContext),
    [detector.inputNames[1]]: sizeTensor(ort, Math.trunc(960 / scale), Math.trunc(544 / scale)),
  });
  const boxes = output[detector.outputNames[1]].data;
  const scores = output[detector.outputNames[2]].data;
  const lines = [];
  for (let i = 0; i < scores.length; i++) {
    if (scores[i] <= 0.5) continue;
    const x = Math.trunc(clamp(boxes[i * 4], 0, width));
    const y = Math.trunc(clamp(boxes[i * 4 + 1], 0, height));
    const boxWidth = Math.trunc(clamp(boxes[i * 4 + 2], 0, width)) - x;
    const boxHeight = Math.trunc(clamp(boxes[i * 4 + 3], 0, height)) - y;
    // shortcut: vertical boxes are skipped because song titles are horizontal; add meiki.text.rec.v0.vertical.32x480.onnx if vertical text matters.
    if (boxWidth <= 0 || boxHeight <= 0 || boxHeight > boxWidth) continue;
    const line = await recognizeMeikiLine(ort, image, x, y, boxWidth, boxHeight);
    if (line.text) lines.push({ text: line.text, confidence: line.confidence ?? Number(scores[i]), bbox: { x, y, width: boxWidth, height: boxHeight } });
  }
  return lines.sort((a, b) => a.bbox.y - b.bbox.y);
}

async function recognizeMeikiLine(ort, image, x, y, width, height) {
  const { recognizer } = service;
  let lineHeight = 32;
  let lineWidth = Math.round(width * 32 / height);
  if (lineWidth > 960) { lineHeight = Math.max(1, Math.round(32 * 960 / lineWidth)); lineWidth = 960; }
  const context = meikiCanvas(960, 32);
  context.drawImage(image, x, y, width, height, 0, 0, lineWidth, lineHeight);
  const output = await recognizer.run({ images: meikiTensor(ort, context), orig_target_sizes: sizeTensor(ort, 960, 32) });
  const [labels, boxes, scores] = recognizer.outputNames.map((name) => output[name].data);
  const candidates = [];
  for (let i = 0; i < scores.length; i++) {
    const confidence = Number(scores[i]);
    if (confidence < 0.1 || boxes[i * 4] >= lineWidth) continue;
    const start = x + Math.trunc(Math.min(boxes[i * 4], lineWidth) / lineWidth * width);
    const end = x + Math.trunc(Math.min(boxes[i * 4 + 2], lineWidth) / lineWidth * width);
    candidates.push({ char: String.fromCodePoint(Number(labels[i])), confidence, start, end });
  }
  const accepted = meikiSuppressOverlaps(candidates);
  let text = accepted.map((candidate) => candidate.char).join('');
  for (const [wrong, correct] of Object.entries(MEIKI_SWAPPED_PAIRS)) text = text.replace(wrong, correct);
  const confidence = accepted.length ? accepted.reduce((sum, candidate) => sum + candidate.confidence, 0) / accepted.length : null;
  return { text, confidence };
}

export function meikiSuppressOverlaps(candidates) {
  const accepted = [];
  for (const candidate of [...candidates].sort((a, b) => b.confidence - a.confidence)) {
    const overlaps = accepted.some((kept) => {
      if (candidate.start >= kept.end || kept.start >= candidate.end) return false;
      const intersection = Math.min(candidate.end, kept.end) - Math.max(candidate.start, kept.start);
      return intersection / Math.min(candidate.end - candidate.start + 1e-6, kept.end - kept.start + 1e-6) > 0.3;
    });
    if (!overlaps) accepted.push(candidate);
  }
  return accepted.sort((a, b) => a.start - b.start);
}

function clamp(value, min, max) { return Math.min(max, Math.max(min, value)); }

async function dispose(id) {
  if (service?.type === 'paddle') await service.instance.destroy();
  if (service?.type === 'meiki') {
    await service.detector?.release();
    await service.recognizer?.release();
  }
  service = null;
  self.postMessage({ cmd: 'dispose-complete', id });
}
