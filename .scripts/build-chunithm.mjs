import fs from "node:fs";

const rawPath = process.argv[2];
if (!rawPath) {
  console.error("Usage: node .scripts/build-chunithm.mjs <chunithm-data.json>");
  process.exit(1);
}

const rawText = fs.readFileSync(rawPath, "utf8");
const raw = rawText.trimStart().startsWith("const chunithmdata = ")
  ? new Function(`${rawText}; return chunithmdata;`)()
  : JSON.parse(rawText);
const songs = raw.songs
  .map((song) => ({
    title: song.title,
    artist: song.artist,
    category: song.category,
    imageName: song.imageName,
    version: song.version,
    releaseDate: song.releaseDate,
    bpm: song.bpm,
    sheets: song.sheets
      .filter((sheet) => sheet.regions?.intl || !sheet.regions)
      .map((sheet) => ({
        type: sheet.type,
        difficulty: sheet.difficulty,
        level: sheet.level,
        levelValue: sheet.levelValue,
        internalLevel: sheet.internalLevel,
        internalLevelValue: sheet.internalLevelValue,
        noteDesigner: sheet.noteDesigner,
        noteCounts: sheet.noteCounts,
      })),
  }))
  .filter((song) => song.sheets.length > 0);

const dataset = {
  source: "https://arcade-songs.zetaraku.dev/chunithm/",
  region: "International",
  updateTime: raw.updateTime,
  songs,
};

const datasetJson = JSON.stringify(dataset).replaceAll("</script", "<\\/script");
fs.writeFileSync("chunithmdata.js", `const chunithmdata = ${datasetJson};\n`, "utf8");

const source = fs.readFileSync("index.html", "utf8");
const headEnd = source.indexOf("</head>");
const bodyStart = source.indexOf("<body>", headEnd);
const bodyEnd = source.indexOf("<script", bodyStart);
let head = source.slice(0, headEnd).trimEnd();
let body = source.slice(bodyStart, bodyEnd).trimEnd();
const logicStart = source.indexOf("const diffNames=", bodyEnd);
const scriptEnd = source.indexOf("</script>", logicStart);
let logic = source.slice(logicStart, scriptEnd);

head = head
  .replace(
    "<title>Mai Score · maimai 國際版譜面搜尋</title>",
    "<title>Chunithm Score · CHUNITHM 國際版譜面搜尋</title>"
  )
  .replace(
    "h1{margin:0;font-size:36px;background:linear-gradient(100deg,#fbbf24,#f472b6,#22d3ee)",
    "h1{margin:0;font-size:36px;background:linear-gradient(100deg,#fde047,#f3a607,#fb7185)"
  )
  .replace(
    ".master{color:#fbbf24}.remaster{color:#d8b4fe}.dx{color:#f472b6}",
    ".master{color:#fbbf24}.ultima{color:#fb7185}.we{color:#22d3ee}"
  )
  .replace(
    ".ocr-level-row.dx .ocr-level-label{color:#f472b6}",
    ".ocr-level-row.we .ocr-level-label{color:#22d3ee}"
  );

body = body
  .replace(
    `<header><h1>Mai Score</h1><p class="subtitle">maimai 國際版譜面搜尋</p><a class="game-switch" href="chunithm.html" title="切換至 CHUNITHM">⇄ CHUNITHM</a></header>`,
    `<header><h1>Chunithm Score</h1><p class="subtitle">CHUNITHM 國際版譜面搜尋</p><a class="game-switch" href="index.html" title="切換至 maimai">⇄ maimai</a></header>`
  )
  .replace(
    `<option value="std">Standard</option><option value="dx">DX</option>`,
    `<option value="std">STANDARD</option><option value="we">WORLD'S END</option>`
  )
  .replace(
    `<option value="master">MASTER</option><option value="remaster">Re:MASTER</option>`,
    `<option value="master">MASTER</option><option value="ultima">ULTIMA</option><option value="we">WORLD'S END</option>`
  );

const templateLogicStart = source.indexOf("function normalizeText(v)");
const templateLogicEnd = source.indexOf("</script>", templateLogicStart);
const templateLogic = source.slice(templateLogicStart, templateLogicEnd);

logic = logic
  .replace(/let ocrWorker=null;async function getOcrWorker\(\).*?\n(?=function\* uploadTitleCrops)/s,
    `${templateLogic.slice(templateLogic.indexOf("let ocrProvider="), templateLogic.indexOf("function* uploadTitleCrops"))}\n`)
  .replace(/async function runRecognition\(images\) \{.*?\n\}/s,
    templateLogic.slice(templateLogic.indexOf("async function runRecognition("), templateLogic.indexOf("function renderCandidates")))
  .replace(/function renderCandidates\(matches\).*?async function scanTitle\(/s,
    `${templateLogic.slice(templateLogic.indexOf("function renderCandidates("), templateLogic.indexOf("async function scanTitle("))}async function scanTitle(`)
  .replace(/requestAnimationFrame\(scanFrame\);function stop\(\).*?(?=<\/script>)/s,
    templateLogic.slice(templateLogic.indexOf("requestAnimationFrame(scanFrame);function stop()")));

logic = logic
  .replaceAll("maidata", "chunithmdata")
  .replace(
    /^function populateVersionOptions\(\) \{[\s\S]*?^\}/m,
    `function populateVersionOptions() {
  const versions = [...new Set(chunithmdata.songs.map(song => song.version))];
  const firstRelease = version => chunithmdata.songs.filter(song => song.version === version)
    .map(song => song.releaseDate || "9999-12-31").sort()[0];
  versions.sort((left, right) => firstRelease(left).localeCompare(firstRelease(right)) || left.localeCompare(right));
  options("version", versions);
}`
  )
  .replaceAll("https://dp4p6x0xfi5o9.cloudfront.net/maimai/img/cover/", "https://dp4p6x0xfi5o9.cloudfront.net/chunithm/img/cover/")
  .replace(
    `const diffNames={basic:"BASIC",advanced:"ADVANCED",expert:"EXPERT",master:"MASTER",remaster:"Re:MASTER"},typeNames={std:"Standard",dx:"DX",utage:"Utage"};`,
    `const diffNames={basic:"BASIC",advanced:"ADVANCED",expert:"EXPERT",master:"MASTER",ultima:"ULTIMA"},typeNames={std:"STANDARD",we:"WORLD'S END"};`
  )
  .replace(
    `function exactLevel(c){return c.internalLevelValue!=null?Number(c.internalLevelValue):Number(c.levelValue)};`,
    `function exactLevel(c){if(c.type==="we")return Number(c.levelValue);return c.internalLevelValue!=null?Number(c.internalLevelValue):Number(c.levelValue)};function displayLevel(c){return c.type==="we"?c.level:exactLevel(c).toFixed(1)}`
  )
  .replace(
    `function opt(chart){return (typeNames[chart.type]||chart.type)+" · "+diffNames[chart.difficulty]+" · "+exactLevel(chart).toFixed(1)}`,
    `function opt(chart){return (typeNames[chart.type]||chart.type)+" · "+diffNames[chart.difficulty]+" · "+displayLevel(chart)}`
  )
  .replace(
    `(!els.difficulty.value||c.difficulty===els.difficulty.value)`,
    `(!els.difficulty.value||(els.difficulty.value==="we"?c.type==="we":c.difficulty===els.difficulty.value))`
  )
  .replace(
    `s.sheets.map(c=>exactLevel(c))`,
    `s.sheets.filter(c=>c.type!=="we").map(c=>exactLevel(c))`
  )
  .replace(
    `function levelInRange(chart) {`,
    `function levelInRange(chart) {
  if (chart.type === "we") return els.levelMin.value === els.levelMin.min && els.levelMax.value === els.levelMax.max;`
  )
  .replace(
    `x.className="badge "+c.type+(c.difficulty==="master"?" master":c.difficulty==="remaster"?" remaster":"");x.textContent=diffNames[c.difficulty]+" "+exactLevel(c).toFixed(1)`,
    `x.className="badge "+c.type+(c.difficulty==="master"?" master":c.difficulty==="ultima"?" ultima":"");x.textContent=diffNames[c.difficulty]+" "+displayLevel(c)`
  )
  .replace(
    `row.querySelector("span").textContent=[c.version?"Version: "+c.version:null,n.total?"Notes: "+n.total:null].filter(Boolean).join(" · ")`,
    `row.querySelector("span").textContent=chartDetails(c)`
  )
  .replace(
    `function openModal(song){`,
    `function chartDetails(c){const n=c.noteCounts||{};const parts=[c.version?"Version: "+c.version:null,c.noteDesigner&&c.noteDesigner!=="-"?"Designer: "+c.noteDesigner:null,n.total!=null?"Notes: "+n.total:null];if(n.total!=null)parts.push("Tap "+(n.tap??0)+" · Hold "+(n.hold??0)+" · Slide "+(n.slide??0)+" · Air "+(n.air??0)+" · Flick "+(n.flick??0));return parts.filter(Boolean).join(" · ")}function openModal(song){`
  )
  .replace(
    `const groups=[["Standard","std"],["DX","dx"]]`,
    `const groups=[["STANDARD","std"],["WORLD'S END","we"]]`
  )
  .replace(
    `value.textContent=diffNames[chart.difficulty]+" "+exactLevel(chart).toFixed(1)`,
    `value.textContent=diffNames[chart.difficulty]+" "+displayLevel(chart)`
  );

const html = `${head}\n</head>\n${body}\n<script>const chunithmdata = ${datasetJson};\n${logic}</script></body></html>\n`;
const generatedHtml = html.replace(
  `function exactLevel(c){return c.internalLevelValue!=null?Number(c.internalLevelValue):Number(c.levelValue)};`,
  `function exactLevel(c){if(c.type==="we")return Number(c.levelValue);return c.internalLevelValue!=null?Number(c.internalLevelValue):Number(c.levelValue)};function displayLevel(c){return c.type==="we"?c.level:exactLevel(c).toFixed(1)}`
);
fs.writeFileSync("chunithm.html", generatedHtml, "utf8");

console.log(`songs=${songs.length}`);
console.log(`charts=${songs.reduce((total, song) => total + song.sheets.length, 0)}`);
