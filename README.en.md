# Mai Chuni Score

[繁體中文](README.md) · [English](README.en.md)

Mai Score is a fully static website for searching **maimai International** songs and exact chart constants. It also supports continuous live-camera OCR for recognizing song titles.

**Live site:** <https://eric-is-here.github.io/Mai-Score/>

## Features

- Search songs by title, artist, genre, or version
- Filter by genre, version, chart type, difficulty, and exact constant
- Show all Standard/DX charts with exact internal constants
- Show chart version and note counts
- Search-result cards use official cover art as full-card backgrounds
- Live-camera OCR with continuous scanning and an inline matched-song card
- Optional screenshot upload to compare OCR engines on the same image
- Fully static deployment; no backend, database, or account required

## Current Dataset

- Source: [ArcadeSongs maimai](https://arcade-songs.zetaraku.dev/maimai/)
- Region: International
- Dataset update time in Hong Kong time: `2026-10-09 09:57:42` (`Asia/Hong_Kong`)
- Songs: `1,491`
- Charts: `6,128`
- Genres: `7`
- Versions: `28`
- Distinct exact constants: `87`, from `1.0` to `15.0`

Genres are kept in their official English/Japanese form:

- `maimai`
- `POPS＆アニメ`
- `ゲーム＆バラエティ`
- `niconico＆ボーカロイド`
- `東方Project`
- `オンゲキ＆CHUNITHM`
- `宴会場`

## Files

| File | Purpose |
|---|---|
| `index.html` | Complete single-file application: HTML, CSS, JavaScript, and embedded dataset |
| `ocr-provider.js` | OCR provider lifecycle and normalized engine-independent line results |
| `ocr-worker.js` | PP-OCR ONNX inference worker and lazy model/config cache |
| `maidata.js` | Standalone JavaScript dataset used as the source for the embedded data |
| `.scripts/refresh-data.mjs` | Downloads and regenerates the ArcadeSongs maimai and CHUNITHM datasets |
| `.scripts/verify-refresh.mjs` | Validates both generated datasets and their embedded HTML copies |
| `.github/workflows/refresh-data.yml` | Scheduled GitHub Actions workflow for automatic dataset updates |
| `README.md` | Primary Traditional Chinese technical and usage documentation |
| `README.en.md` | English technical and usage documentation |

The deployed site only requires `index.html`. `maidata.js` remains in the repository as a convenient, reusable copy of the dataset.

## Architecture

The application is intentionally dependency-light at runtime:

- No frontend framework or build step
- No backend
- No database
- No server-side processing
- Browser-loaded ONNX Runtime Web for PP-OCR, with Tesseract.js as the legacy/baseline engine
- Official cover images are loaded directly from ArcadeSongs' public CDN

The game interface and data remain embedded in each page, while the OCR provider and worker are separate static files that must be published beside the HTML pages.

## Song Data Schema

Each song contains:

```json
{
  "title": "string",
  "artist": "string",
  "category": "official genre",
  "imageName": "cover file name",
  "version": "release version",
  "releaseDate": "YYYY-MM-DD",
  "bpm": 120,
  "sheets": []
}
```

Each sheet/chart contains:

```json
{
  "type": "std | dx | utage",
  "difficulty": "basic | advanced | expert | master | remaster",
  "level": "nominal level such as 14+",
  "levelValue": "nominal numeric mapping",
  "internalLevel": "exact constant string",
  "internalLevelValue": 14.8,
  "version": "chart version",
  "noteCounts": {
    "tap": 0,
    "hold": 0,
    "slide": 0,
    "touch": 0,
    "break": 0,
    "total": 0
  }
}
```

## Exact Chart Constants

Mai Score displays **exact internal constants**, not nominal level mappings.

The precedence is:

```js
function exactLevel(chart) {
  return chart.internalLevelValue != null
    ? Number(chart.internalLevelValue)
    : Number(chart.levelValue);
}
```

This matters because nominal `+` levels are not always `.6`, and non-plus levels are not always `.0`.

Examples:

| Nominal level | Exact constant |
|---:|---:|
| `6` | `7.5` |
| `9+` | `9.8` |
| `10+` | `10.7` |
| `12` | `12.4` |
| `14+` | `14.8` |

The level filter is built from `internalLevelValue` and includes exact values such as `7.1`, `9.8`, `13.8`, and `14.1`.

## Version Ordering

Versions are sorted by the earliest `releaseDate` among songs in each version:

```js
const firstDate = version => maidata.songs
  .filter(song => song.version === version)
  .map(song => song.releaseDate || "9999-12-31")
  .sort()[0];
```

Alphabetical order is used only as a tie-breaker.

## Search and Filtering

Search is case-insensitive and token-based. Every whitespace-separated query token must match the combined searchable text:

- Song title
- Artist
- Genre/category
- Version

Chart filters require at least one chart to satisfy all selected conditions:

- Genre
- Version
- Chart type (`Standard` or `DX`)
- Difficulty
- Exact constant

## Cover Art

Cover images are loaded on demand from:

```text
https://dp4p6x0xfi5o9.cloudfront.net/maimai/img/cover/{imageName}
```

Cards use:

- Full-card background image
- `object-fit: cover`
- Dark gradient overlay for readable text
- `loading="lazy"`
- `decoding="async"`

No cover files are bundled in this repository.

## OCR Implementation

### Live Camera Mode

Live OCR uses:

```js
navigator.mediaDevices.getUserMedia({
  video: {
    facingMode: "environment",
    width: { ideal: 960 },
    height: { ideal: 540 }
  }
});
```

The scanner:

1. Opens a rear/environment camera when available
2. Shows a dashed box to help you frame the full song title
3. Captures only the area inside the box to an offscreen canvas
4. Runs one OCR pass per capture while the camera is open
5. Matches recognized text against the song database
6. Shows the best match as an inline card under the camera
7. Shows Standard chart levels first and DX chart levels beneath them
8. Automatically updates when another song is recognized
9. Keeps the last recognized result card until a different song is recognized
10. Closes with the centered **關閉** button

### Image Upload Mode

Image upload mode is useful when live-camera OCR is unreliable.

It:

1. Accepts a captured photo or screenshot
2. Creates an `ImageBitmap`
3. Checks up to two title-focused crops
4. Shows up to five candidate songs
5. Lets the user select the intended match

### OCR engines and comparison

The OCR engine selector is available on both maimai and CHUNITHM pages. For A/B testing, upload a screenshot, then switch engines in the open preview dialog; each selection automatically re-runs on the retained image. The **Re-run OCR** button below the search field repeats the current image with the selected engine. Live camera scanning also supports engine switching while it is open.

- `ppocr-v6-small` — PP-OCRv6 Small, multilingual default (Japanese, Chinese, and English)
- `meikiocr` — MeikiOCR text detection and per-character recognition trained on Japanese game screens (horizontal text only)
- `rapidocr` — RapidOCR inference flow using a PP-OCRv5 detector and PP-OCRv3 Japanese recognizer
- `tesseract` — Tesseract.js `jpn+eng`, legacy/baseline

ONNX inference runs in `ocr-worker.js`. PP-OCR and RapidOCR use `ppu-paddle-ocr/web`; MeikiOCR uses `onnxruntime-web` directly, ported from the reference Python pipeline. Model weights are downloaded lazily and cached in the browser Cache API; they are not committed to Git. PP-OCR dictionaries are loaded from each model's matching `inference.yml`; MeikiOCR outputs Unicode code points and needs no dictionary. Switching engines disposes the active worker and sessions.

MeikiOCR and RapidOCR use Japanese recognizers in this setup and are not general Japanese/Chinese/English models. PP-OCRv6 Small and Tesseract remain multilingual choices. RapidOCR uses a PP-OCRv5 ONNX-converted detector and PP-OCRv3 Japanese recognition model.

Model artifacts are not committed to the repository. Downloaded model/config files are cached with the browser Cache API. PP-OCR needs an internet connection when a model is first downloaded; subsequent inference can use the cached weights. The screenshot comparison view retains the selected image and lets you switch engines and re-run OCR without uploading it again. Results show model-load time, per-image inference time, the active WASM backend, and an expandable list of recognized lines with confidence and bounding boxes. Tesseract.js remains available as the existing legacy/baseline option.

GitHub Pages does not provide COOP/COEP headers, so the ONNX worker sets WASM to one thread when cross-origin isolation is unavailable and uses CDN-relative runtime assets; application workers and modules use paths relative to the current page, which works under a project subpath. The implementation currently selects WASM even when WebGPU is available to keep behavior consistent across Pages deployments and browsers.

Pinned model revisions used by the worker:

- PP-OCRv6 Small det `28fe5895c24fd108c19eb3e8479f4ab385fbfc62`, rec `b8f84f0b80c529de40b4fbb3544b84fa7233a513`
- MeikiOCR detector `a9cffa4f60cbf72ddb87edf19c6f98a01cd042e6`, recognizer `a28cf5874dc2438ebb1c86336be26bcec51e3375`
- RapidOCR PP-OCRv5 detector `d19f569c677b3b883276a901a2cefe1aaf0e36a6`, Japanese recognizer `1c772b3dd782e6ac4e61aba8bfe9683bee3334fc`

The live scanner keeps the selected OCR provider while scanning and disposes it when the scanner closes or the engine changes. The scan box covers the center 72% of the preview width and 20% of its height. The crop follows the box even when the camera and preview have different aspect ratios.

### Text Normalization

Recognized text is normalized before matching:

```js
function normalizeText(value) {
  return Array.from(String(value || "").toLowerCase())
    .filter(character => /[\p{L}\p{N}]/u.test(character))
    .join("");
}
```

This preserves Unicode letters and numbers while removing spaces, punctuation, and symbols.
The normalizer also maps common OCR-confused characters such as `ø` to `o`, `æ` to `ae`, `œ` to `oe`, and `ß` to `ss`.

### Song Matching

Matching supports:

- Exact normalized song title match
- Song title substring match
- Song title prefix match
- Bounded Levenshtein distance

The title-only bounded threshold is:

```js
Math.max(1, Math.floor(title.length * 0.15))
```

A result is accepted only when its normalized score is at least `0.75`.

For image upload mode, the top five accepted candidates are shown. Live mode uses the highest-confidence candidate.

## Browser Requirements

Mai Score requires a modern browser supporting:

- ES2017+
- `dialog`
- `fetch`
- `ImageBitmap`
- `MediaDevices.getUserMedia`
- `AsyncFunction`
- `Worker`, `OffscreenCanvas`, and `createImageBitmap` for PP-OCR
- `Cache` API for persistent model caching (without it, models are fetched again)

Camera OCR additionally requires:

- A secure HTTPS context or localhost
- Browser camera permission
- A camera device

## Local Development

The site remains static and requires no build step. Serve it from localhost or HTTPS for the OCR module and Web Worker; opening it directly with `file://` can block workers:

```powershell
python -m http.server 8000
```

Then open either game page:

```text
http://localhost:8000
```

Run `node .scripts/verify-complete.mjs` to check embedded datasets, inline app syntax, OCR assets, and the game switch links.

## GitHub Pages Deployment

The site is deployed at:

```text
https://eric-is-here.github.io/Mai-Score/
```

Current Pages configuration:

- Repository: `eric-is-here/Mai-Score`
- Branch: `main`
- Source path: `/ (root)`
- Published files: `index.html`, `chunithm.html`, `ocr-provider.js`, and `ocr-worker.js` (plus the existing data and documentation files)

Any push to `main` triggers a new GitHub Pages deployment.

## Automatic Data Refresh

The `Refresh song data` GitHub Actions workflow checks both games for updates:

1. Runs daily at 10:00 Hong Kong time (`02:00 UTC`)
2. Downloads the current ArcadeSongs data for maimai and CHUNITHM
3. Filters to International songs and charts
4. Regenerates the embedded dataset and standalone JavaScript copy for each game
5. Validates the dataset metadata, chart types, embedded/standalone consistency, and inline JavaScript syntax
6. Commits and pushes the generated files only when the data has changed
7. Requests a GitHub Pages build when the refreshed branch is the Pages source

Scheduled workflows run from the GitHub default branch. Use that branch as the Pages source so scheduled refreshes update the published site. The dates shown on the site come from ArcadeSongs and advance when the source publishes new data.

The workflow can also be run manually from the repository Actions tab using the `workflow_dispatch` trigger.

To refresh the dataset locally, run:

```powershell
node .scripts/refresh-data.mjs
node .scripts/verify-refresh.mjs
```

## Known Limitations

- OCR accuracy depends on lighting, camera focus, font, and screen glare.
- Song covers require internet access and availability of the ArcadeSongs CDN.
- First use of an OCR model downloads ONNX weights; browser cache speeds up later use.
- PP-OCR currently uses single-threaded WASM on GitHub Pages. Performance depends on the device and screenshot size.
- The dataset refreshes automatically once per day through the scheduled GitHub Actions workflow.
- Some official source data may include null chart versions or note counts.

## Data and Attribution

- Song, chart, cover, and constant data: [ArcadeSongs maimai](https://arcade-songs.zetaraku.dev/maimai/)
- OCR runtime: [ONNX Runtime Web](https://onnxruntime.ai/docs/tutorials/web/) and optional [Tesseract.js](https://tesseract.projectnaptha.com/)
- PP-OCRv6 Small detector and recognizer: [detector](https://huggingface.co/PaddlePaddle/PP-OCRv6_small_det_onnx) · [recognizer](https://huggingface.co/PaddlePaddle/PP-OCRv6_small_rec_onnx)
- MeikiOCR (Apache-2.0): [source](https://github.com/rtr46/meikiocr) · [detector](https://huggingface.co/rtr46/meiki.text.detect.v0) · [recognizer](https://huggingface.co/rtr46/meiki.txt.recognition.v0)
- RapidOCR browser model sources: [PP-OCRv5 detector and dictionary](https://huggingface.co/opticsWolf/rapidocr-ppocrv5-onnx) · [Japanese recognizer](https://huggingface.co/tobiichioriguchi/japan_PP-OCRv3_mobile_rec_onnx)
- The dataset and cover images belong to their respective sources and rights holders.
- This project is intended for personal reference and educational use.
