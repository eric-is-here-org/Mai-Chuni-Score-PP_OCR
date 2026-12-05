# Mai Chuni Score

[繁體中文](README.md) · [English](README.en.md)

這是一個以瀏覽器執行的靜態網站，用來搜尋 **maimai 國際版**與 **CHUNITHM 國際版**歌曲、譜面與精確定數。網站也提供相機掃描及圖片上傳 OCR，方便從遊戲截圖尋找歌曲。

儲存庫：<https://github.com/eric-is-here-org/Mai-Chuni-Score-PP_OCR>

## 功能

- 在 maimai 與 CHUNITHM 頁面搜尋歌名、藝術家、分類及版本
- 依譜面類型、難度與精確定數篩選
- 顯示譜面版本、音符數、封面及詳細資料
- 使用裝置相機連續掃描歌名
- 上傳截圖並保留圖片，在不同 OCR 引擎之間重新辨識
- 顯示 OCR 模型載入時間、推論時間、執行後端、信心度與偵測框
- 不需要後端、資料庫或前端建置工具

## 網站頁面

| 頁面 | 用途 |
|---|---|
| `index.html` | maimai 國際版歌曲與譜面搜尋 |
| `chunithm.html` | CHUNITHM 國際版歌曲與譜面搜尋 |

兩個頁面都包含搜尋、篩選、相機 OCR、圖片上傳及引擎比較功能，並可互相切換。

## 技術架構

本專案是 vanilla HTML、CSS 與 JavaScript，沒有 bundler，也沒有 build step。歌曲資料直接嵌入各頁面的 `<script>`，並另存為可重用的資料檔案。

| 檔案 | 用途 |
|---|---|
| `index.html` | maimai 完整單頁應用程式與內嵌資料 |
| `chunithm.html` | CHUNITHM 完整單頁應用程式與內嵌資料 |
| `maidata.js` | maimai 獨立資料集 |
| `chunithmdata.js` | CHUNITHM 獨立資料集 |
| `js/ocr-provider.js` | 統一 OCR provider 介面與引擎生命週期 |
| `js/ocr-worker.js` | PP-OCR Web Worker、ONNX Runtime 初始化、模型下載與快取 |
| `.scripts/refresh-data.mjs` | 從 ArcadeSongs 下載並產生兩個資料集 |
| `.scripts/verify-complete.mjs` | 執行完整靜態檢查，包含頁面連結與 OCR 資產 |
| `.github/workflows/refresh-data.yml` | 每日資料更新及可手動觸發的 GitHub Actions workflow |

封面圖由 ArcadeSongs 公開 CDN 按需載入，並不打包在儲存庫中。

## OCR 引擎

搜尋面板中的「OCR 引擎」選單，以及圖片預覽視窗中的比較選單，提供四個選項：

- `ppocr-v6-small`：PP-OCRv6 Small，多語言（日文、中文、英文），預設引擎
- `ndlocr-lite`：NDLOCR-Lite，以 DEIM 版面偵測及 PARSeq 日文辨識模型處理文字
- `rapidocr`：RapidOCR 推論流程，使用 PP-OCRv5 偵測器與 PP-OCRv3 日文辨識模型
- `tesseract`：Tesseract.js，多語言 `jpn+chi_sim+chi_tra+eng`，舊版／基準引擎

`js/ocr-provider.js` 將不同引擎統一為 `init(onProgress)`、`recognize(imageSource)` 與 `dispose()` 生命週期。辨識結果會轉成共用的文字行格式：

```js
{
  text: "歌曲名稱",
  confidence: 0.95,
  bbox: { x: 10, y: 20, width: 300, height: 48 }
}
```

頁面會將文字行正規化後交給既有的歌名比對器，支援完全相同、子字串、字首及受限 Levenshtein 距離比對。

### 模型執行方式

- PP-OCRv6、NDLOCR-Lite、RapidOCR 都在瀏覽器 Web Worker 使用 `onnxruntime-web` 推論；PP-OCR 與 RapidOCR 模型由 `ppu-paddle-ocr/web` 執行
- 權重只在首次選擇相應引擎時下載，不提交至 Git 或 Git LFS
- PP-OCRv6 與 RapidOCR 會從各自 `inference.yml` 讀取字符字典；NDLOCR-Lite 使用 `NDLmoji.yaml` 的 `charset_train` 與 PARSeq 解碼
- 模型與 YAML 透過瀏覽器 Cache API 快取；切換回已下載的引擎時可重用
- 切換引擎前會銷毀舊 provider、Worker 與 ONNX session

目前模型使用固定 Hugging Face revision：

| 引擎 | Detector | Recognizer | 字典設定 |
|---|---|---|---|
| PP-OCRv6 Small | [ONNX](https://huggingface.co/PaddlePaddle/PP-OCRv6_small_det_onnx/resolve/28fe5895c24fd108c19eb3e8479f4ab385fbfc62/inference.onnx) | [ONNX](https://huggingface.co/PaddlePaddle/PP-OCRv6_small_rec_onnx/resolve/b8f84f0b80c529de40b4fbb3544b84fa7233a513/inference.onnx) | [inference.yml](https://huggingface.co/PaddlePaddle/PP-OCRv6_small_rec_onnx/resolve/b8f84f0b80c529de40b4fbb3544b84fa7233a513/inference.yml) |
| NDLOCR-Lite | [ONNX detector](https://huggingface.co/nakamura196/ndlocr-lite-onnx/resolve/b17a1f47e8059fc307f7b30c331324dd8399d98d/2026-04/deim-s-1024x1024.onnx) | [24×768 PARSeq ONNX](https://huggingface.co/nakamura196/ndlocr-lite-onnx/resolve/b17a1f47e8059fc307f7b30c331324dd8399d98d/2026-04/parseq-ndl-24x768-100-tiny-153epoch-tegaki3-r8data-202604.onnx) | [NDLmoji.yaml](https://huggingface.co/u-haru/NDLOCR-Lite-HF/resolve/eed6e0c2fa73f3131f9e152915658672a0c9c57c/config/NDLmoji.yaml) |
| RapidOCR (Japanese) | [PP-OCRv5 ONNX](https://huggingface.co/opticsWolf/rapidocr-ppocrv5-onnx/resolve/d19f569c677b3b883276a901a2cefe1aaf0e36a6/ppocrv5_det_infer.onnx) | [Japanese PP-OCRv3 ONNX](https://huggingface.co/tobiichioriguchi/japan_PP-OCRv3_mobile_rec_onnx/resolve/1c772b3dd782e6ac4e61aba8bfe9683bee3334fc/inference.onnx) | [inference.yml](https://huggingface.co/tobiichioriguchi/japan_PP-OCRv3_mobile_rec_onnx/resolve/1c772b3dd782e6ac4e61aba8bfe9683bee3334fc/inference.yml) |

圖片辨識完成後可展開「原始辨識行與信心度／座標」檢視結果；「重新辨識目前圖片」可在不重新上傳的情況下比較同一張截圖。

NDLOCR-Lite 與 RapidOCR 在此設定使用日文辨識模型，不是日中英通用模型；PP-OCRv6 Small 與 Tesseract.js 保留作多語言選項。RapidOCR 的日文 recognizer 是 PP-OCRv3 Japanese，detector 使用 RapidOCR 的 PP-OCRv5 ONNX 轉換模型。

### GitHub Pages 相容性

GitHub Pages 不提供自訂 COOP/COEP headers，因此未處於 `crossOriginIsolated` 時，Worker 將 `ort.env.wasm.numThreads` 設為 `1`。目前 PP-OCR 預設使用 WASM，並使用相對於目前頁面的 module/worker 路徑，可在專案子路徑運作。ONNX Runtime Web 的 WASM 執行階段由固定 CDN 路徑提供。

## 資料集與更新

資料來源：[ArcadeSongs maimai](https://arcade-songs.zetaraku.dev/maimai/) 與 [ArcadeSongs CHUNITHM](https://arcade-songs.zetaraku.dev/chunithm/)。頁面優先使用 `internalLevelValue`，缺少時才回退至 `levelValue`。

`.github/workflows/refresh-data.yml` 每日香港時間 10:00（02:00 UTC）檢查兩款遊戲，只有來源有變更時才提交產生的 HTML 與資料檔案；workflow 也可透過 `workflow_dispatch` 手動執行。

本機更新資料：

```powershell
node .scripts/refresh-data.mjs
node .scripts/verify-refresh.mjs
```

## 本機開發與驗證

這是靜態網站，不需要安裝 npm 套件。請使用 localhost 或 HTTPS 提供檔案；直接以 `file://` 開啟可能會阻擋 ES module、Web Worker 或相機 API。

```powershell
python -m http.server 8000
```

開啟 `http://localhost:8000/index.html` 或 `http://localhost:8000/chunithm.html`。

推送前執行：

```powershell
node .scripts/verify-complete.mjs
git diff --check
```

### 相機無法開啟

相機 API 只在安全來源可用：GitHub Pages 的 HTTPS、localhost，或其他 HTTPS 網站。若頁面顯示 `mediaDevices` 未定義，通常代表使用了 `file://`、非 HTTPS 網址，或瀏覽器不支援相機 API；請改用 HTTPS/localhost、允許相機權限，或改用「上傳圖片辨識」。程式也會顯示較具體的權限、找不到裝置及不支援提示。

## GitHub Pages 部署

此儲存庫沒有 bundler 或部署輸出目錄。請在 GitHub repository 的 **Settings → Pages** 設定來源分支與 `/ (root)` 路徑，然後發布目前分支的靜態檔案。至少要包含：

```text
index.html
chunithm.html
maidata.js
chunithmdata.js
js/ocr-provider.js
js/ocr-worker.js
```

請使用 Pages 設定頁顯示的網址，不要把 ONNX 權重加入提交；模型會由瀏覽器向上述 Hugging Face `resolve/<revision>/` URL 延遲下載。

## 已知限制

- OCR 準確度受字體、解析度、反光、對焦及裁切範圍影響
- 各 OCR 引擎首次使用需要下載其模型，之後依瀏覽器 Cache API 狀態重用
- GitHub Pages 預設使用單執行緒 WASM，速度取決於裝置與圖片大小
- 封面圖與模型需要網路連線，且依賴第三方 CDN 可用性
- 相機模式需要 HTTPS 或 localhost、相機權限及可用鏡頭

## 出處與授權

- 歌曲、譜面、定數與封面資料：[ArcadeSongs](https://arcade-songs.zetaraku.dev/)
- OCR 執行階段：[ONNX Runtime Web](https://onnxruntime.ai/docs/tutorials/web/)、[ppu-paddle-ocr](https://www.npmjs.com/package/ppu-paddle-ocr) 及 [Tesseract.js](https://tesseract.projectnaptha.com/)
- PP-OCRv6 Small：[偵測模型](https://huggingface.co/PaddlePaddle/PP-OCRv6_small_det_onnx)、[辨識模型](https://huggingface.co/PaddlePaddle/PP-OCRv6_small_rec_onnx)
- NDLOCR-Lite：[ONNX 模型](https://huggingface.co/nakamura196/ndlocr-lite-onnx)、[NDLmoji 字典](https://huggingface.co/u-haru/NDLOCR-Lite-HF)
- RapidOCR：[PP-OCRv5 偵測模型及字典](https://huggingface.co/opticsWolf/rapidocr-ppocrv5-onnx)、[日文辨識模型](https://huggingface.co/tobiichioriguchi/japan_PP-OCRv3_mobile_rec_onnx)

資料、封面與模型依各自來源的授權及權利人所有。本專案僅供個人參考與教育用途。
