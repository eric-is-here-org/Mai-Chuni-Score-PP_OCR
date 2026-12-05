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
  if (engine === 'ndlocr-lite') await initializeNdl();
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

async function initializeNdl() {
  const ort = await getOrt();
  const detUrl = 'https://huggingface.co/nakamura196/ndlocr-lite-onnx/resolve/b17a1f47e8059fc307f7b30c331324dd8399d98d/2026-04/deim-s-1024x1024.onnx';
  const recUrl = 'https://huggingface.co/nakamura196/ndlocr-lite-onnx/resolve/b17a1f47e8059fc307f7b30c331324dd8399d98d/2026-04/parseq-ndl-24x768-100-tiny-153epoch-tegaki3-r8data-202604.onnx';
  const charsetUrl = 'https://huggingface.co/u-haru/NDLOCR-Lite-HF/resolve/eed6e0c2fa73f3131f9e152915658672a0c9c57c/config/NDLmoji.yaml';
  const [detBytes, recBytes, yaml] = await Promise.all([
    download(detUrl, 'NDLOCR-Lite layout detector'),
    download(recUrl, 'NDLOCR-Lite recognizer'),
    download(charsetUrl, 'NDLOCR-Lite Japanese character set'),
  ]);
  const charList = parseNdlCharset(new TextDecoder().decode(yaml));
  if (!charList.length) throw new Error('NDLOCR-Lite character set could not be parsed');
  self.postMessage({ cmd: 'progress', stage: 'Preparing NDLOCR-Lite sessions', progress: null });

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
    const inputShape = [1, 3, 24, 768];
    const modelShape = recognizer.inputMetadata?.[0]?.shape;
    if (modelShape && (modelShape[2] !== inputShape[2] || modelShape[3] !== inputShape[3])) {
      throw new Error(`NDLOCR-Lite recognizer shape mismatch: expected 24x768, received ${modelShape[2]}x${modelShape[3]}`);
    }
    service = { type: 'ndl', detector, recognizer, charList, backend, inputShape };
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

function parseNdlCharset(yaml) {
  const match = yaml.match(/^\s+charset_train:\s*("(?:\\.|[^"\\])*")\s*$/m);
  if (!match) throw new Error('charset_train not found in NDLOCR-Lite NDLmoji.yaml');
  return Array.from(JSON.parse(match[1]));
}

async function recognize({ image, id }) {
  if (!service) throw new Error('OCR engine is not initialized');
  const started = performance.now();
  try {
    const lines = service.type === 'ndl'
      ? await recognizeNdl(await bitmapToImageData(image))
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

async function bitmapToImageData(image) {
  if (typeof OffscreenCanvas === 'undefined') throw new Error('This browser does not support OffscreenCanvas in OCR workers.');
  const canvas = new OffscreenCanvas(image.width, image.height);
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (!context) throw new Error('Could not create OCR image canvas.');
  context.drawImage(image, 0, 0);
  return context.getImageData(0, 0, image.width, image.height);
}

async function recognizeNdl(image) {
  const { detector, recognizer, charList, inputShape } = service;
  const width = image.width;
  const height = image.height;
  const size = 800;
  const maxSide = Math.max(width, height);
  const square = new OffscreenCanvas(size, size);
  const squareContext = square.getContext('2d', { willReadFrequently: true });
  if (!squareContext) throw new Error('Could not prepare NDLOCR-Lite layout input.');
  squareContext.fillStyle = '#000';
  squareContext.fillRect(0, 0, size, size);
  squareContext.drawImage(imageDataToCanvas(image), 0, 0, width * size / maxSide, height * size / maxSide);
  const rgba = squareContext.getImageData(0, 0, size, size).data;
  const plane = size * size;
  const data = new Float32Array(3 * plane);
  const means = [0.485, 0.456, 0.406];
  const stds = [0.229, 0.224, 0.225];
  for (let i = 0; i < plane; i++) for (let channel = 0; channel < 3; channel++) data[channel * plane + i] = (rgba[i * 4 + channel] / 255 - means[channel]) / stds[channel];
  const ort = await getOrt();
  const inputs = { [detector.inputNames[0]]: new ort.Tensor('float32', data, [1, 3, size, size]) };
  if (detector.inputNames.length > 1) inputs[detector.inputNames[1]] = new ort.Tensor('int64', BigInt64Array.from([BigInt(size), BigInt(size)]), [1, 2]);
  const output = await detector.run(inputs);
  const names = detector.outputNames;
  const ids = output[names[0]].data;
  const boxes = output[names[1]].data;
  const scores = output[names[2]].data;
  const lines = [];
  const scale = maxSide / size;
  const sourceCanvas = imageDataToCanvas(image);
  const sourceContext = sourceCanvas.getContext('2d', { willReadFrequently: true });
  if (!sourceContext) throw new Error('Could not read NDLOCR-Lite image regions.');
  for (let i = 0; i < scores.length; i++) {
    const confidence = Number(scores[i]);
    if (confidence < 0.25 || ![1, 2, 3, 4, 5, 16].includes(Number(ids[i]) - 1)) continue;
    const x = clamp(Math.trunc(boxes[i * 4] * scale), 0, width);
    const y = clamp(Math.trunc(boxes[i * 4 + 1] * scale), 0, height);
    const right = clamp(Math.trunc(boxes[i * 4 + 2] * scale), 0, width);
    const bottom = clamp(Math.trunc(boxes[i * 4 + 3] * scale), 0, height);
    if (right - x < 10 || bottom - y < 10) continue;
    const crop = sourceContext.getImageData(x, y, right - x, bottom - y);
    const text = await recognizeNdlCrop(crop, recognizer, inputShape, charList);
    if (text) lines.push({ text, confidence, bbox: { x, y, width: right - x, height: bottom - y } });
  }
  return lines.sort((a, b) => Math.abs(a.bbox.y - b.bbox.y) > 10 ? a.bbox.y - b.bbox.y : a.bbox.x - b.bbox.x);
}

async function recognizeNdlCrop(imageData, session, inputShape, charList) {
  const [, , height, width] = inputShape;
  const source = imageData.height > imageData.width * 0.8 ? rotateImageDataCCW(imageData) : imageData;
  const canvas = new OffscreenCanvas(width, height);
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (!context) throw new Error('Could not resize NDLOCR-Lite text region.');
  context.imageSmoothingEnabled = true;
  context.drawImage(imageDataToCanvas(source), 0, 0, width, height);
  const rgba = context.getImageData(0, 0, width, height).data;
  const plane = width * height;
  const data = new Float32Array(3 * plane);
  for (let i = 0; i < plane; i++) {
    data[i] = rgba[i * 4 + 2] / 127.5 - 1;
    data[plane + i] = rgba[i * 4 + 1] / 127.5 - 1;
    data[2 * plane + i] = rgba[i * 4] / 127.5 - 1;
  }
  const ort = await getOrt();
  const output = await session.run({ [session.inputNames[0]]: new ort.Tensor('float32', data, [1, 3, height, width]) });
  const logits = output[session.outputNames[0]];
  const [, sequenceLength, vocabSize] = logits.dims;
  let text = '';
  for (let step = 0; step < sequenceLength; step++) {
    let best = 0;
    let bestValue = -Infinity;
    for (let token = 0; token < vocabSize; token++) {
      const value = logits.data[step * vocabSize + token];
      if (value > bestValue) { best = token; bestValue = value; }
    }
    if (best === 0) break;
    text += charList[best - 1] || '';
  }
  return text.trim().split(' 、').join('、').split('、 ').join(' ').split(' 。').join('。');
}

function parseNdlCharset(yaml) {
  const match = yaml.match(/^\s+charset_train:\s*("(?:\\.|[^"\\])*")\s*$/m);
  if (!match) throw new Error('charset_train not found in NDLOCR-Lite NDLmoji.yaml');
  return Array.from(JSON.parse(match[1]));
}

function imageDataToCanvas(imageData) {
  const canvas = new OffscreenCanvas(imageData.width, imageData.height);
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Could not prepare image crop.');
  context.putImageData(imageData, 0, 0);
  return canvas;
}

function rotateImageDataCCW(imageData) {
  const canvas = new OffscreenCanvas(imageData.height, imageData.width);
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Could not rotate NDLOCR-Lite text.');
  context.translate(0, canvas.height);
  context.rotate(-Math.PI / 2);
  context.drawImage(imageDataToCanvas(imageData), 0, 0);
  return context.getImageData(0, 0, canvas.width, canvas.height);
}

function clamp(value, min, max) { return Math.min(max, Math.max(min, value)); }

async function dispose(id) {
  if (service?.type === 'paddle') await service.instance.destroy();
  if (service?.type === 'ndl') {
    await service.detector?.release();
    await service.recognizer?.release();
  }
  service = null;
  self.postMessage({ cmd: 'dispose-complete', id });
}
