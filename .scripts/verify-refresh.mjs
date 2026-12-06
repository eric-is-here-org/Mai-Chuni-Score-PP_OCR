import fs from "node:fs";

const datasets = [
  {
    file: "maidata.js",
    variable: "maidata",
    html: "index.html",
    source: "https://arcade-songs.zetaraku.dev/maimai/",
    chartTypes: ["std", "dx", "utage"],
    logic: "const diffNames",
  },
  {
    file: "chunithmdata.js",
    variable: "chunithmdata",
    html: "chunithm.html",
    source: "https://arcade-songs.zetaraku.dev/chunithm/",
    chartTypes: ["std", "we"],
    logic: "const diffNames",
  },
];

for (const dataset of datasets) {
  const standalone = fs.readFileSync(dataset.file, "utf8");
  const data = new Function(`${standalone}; return ${dataset.variable};`)();

  if (data.source !== dataset.source || data.region !== "International") {
    throw new Error(`${dataset.file}: invalid metadata`);
  }
  if (!Array.isArray(data.songs) || data.songs.length === 0) throw new Error(`${dataset.file}: empty song list`);
  if (!data.updateTime || Number.isNaN(Date.parse(data.updateTime))) throw new Error(`${dataset.file}: invalid update time`);

  const charts = data.songs.flatMap((song) => song.sheets);
  if (charts.length === 0) throw new Error(`${dataset.file}: empty chart list`);
  if (charts.some((chart) => !dataset.chartTypes.includes(chart.type))) throw new Error(`${dataset.file}: invalid chart type`);
  if (data.songs.some((song) => !song.title || !song.imageName)) throw new Error(`${dataset.file}: song missing required fields`);

  const html = fs.readFileSync(dataset.html, "utf8");
  const marker = `const ${dataset.variable} = `;
  const start = html.indexOf(marker);
  const logicStart = html.indexOf(dataset.logic, start);
  const end = html.lastIndexOf(";", logicStart);
  if (start < 0 || end < 0) throw new Error(`${dataset.html}: embedded dataset not found`);

  const embedded = html.slice(start + marker.length, end + 1).trim();
  const expected = `${JSON.stringify(data).replaceAll("</script", "<\\/script")};`;
  if (embedded !== expected) throw new Error(`${dataset.html}: embedded dataset does not match standalone dataset`);

  const inline = html.slice(html.lastIndexOf("<script>", start) + "<script>".length, html.indexOf("</script>", end + 1));
  new Function(inline);
  if (!/function render\(|render\(\)/.test(inline)) throw new Error(`${dataset.html}: application logic missing`);
  if (!html.includes('id="ocrEngine"') || !html.includes('value="ppocr-v6-small"') || !html.includes('value="meikiocr"') || !html.includes('value="rapidocr"')) {
    throw new Error(`${dataset.html}: OCR engine selector missing`);
  }
  if (!html.includes('import("./js/ocr-provider.js")')) throw new Error(`${dataset.html}: shared OCR provider import path is incorrect`);
  console.log(`${dataset.file} and ${dataset.html}: ${data.songs.length} songs, ${charts.length} charts`);
}

for (const file of ["ocr-provider.js", "ocr-worker.js"]) {
  fs.accessSync(`js/${file}`);
}
const worker = fs.readFileSync("js/ocr-worker.js", "utf8");
for (const engine of ["meikiocr", "rapidocr", "ppocr-v6-small"]) {
  if (!worker.includes(engine)) throw new Error(`ocr-worker.js: ${engine} config missing`);
}
if (!worker.includes("parseCharacterDictionary") || !worker.includes("character_dict")) {
  throw new Error("ocr-worker.js: model dictionary parsing missing");
}
if (!worker.includes("crossOriginIsolated") || !worker.includes("numThreads")) {
  throw new Error("ocr-worker.js: GitHub Pages WASM thread fallback missing");
}
for (const host of ["huggingface.co/PaddlePaddle", "huggingface.co/opticsWolf", "huggingface.co/rtr46"]) {
  if (!worker.includes(host)) throw new Error(`ocr-worker.js: model URL missing for ${host}`);
}
globalThis.self ??= {};
const { meikiSuppressOverlaps } = await import("../js/ocr-worker.js");
const kept = meikiSuppressOverlaps([
  { char: "B", confidence: 0.9, start: 10, end: 20 },
  { char: "x", confidence: 0.5, start: 12, end: 19 },
  { char: "A", confidence: 0.8, start: 0, end: 9 },
]).map((candidate) => candidate.char).join("");
if (kept !== "AB") throw new Error(`MeikiOCR overlap suppression returned ${kept}`);
console.log("Shared OCR provider and worker assets ok");
