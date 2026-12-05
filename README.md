# Mai Chuni Score

[繁體中文](README.md) · [English](README.en.md)

Mai Score 是一個完全靜態網站，用於搜尋 **maimai 國際版**歌曲與精確譜面定數，並支援連續鏡頭 OCR 辨識歌名。

**線上網站：** <https://eric-is-here.github.io/Mai-Score/>

## 功能

- 依歌名、藝術家、分類或版本搜尋歌曲
- 依分類、版本、譜面類型、難度與精確定數篩選
- 顯示所有 Standard／DX 譜面的精確內部定數
- 顯示譜面版本與音符數
- 搜尋結果卡片使用官方封面作為整卡背景
- 連續鏡頭 OCR 掃描，並即時顯示符合歌曲的卡片
- 支援圖片上傳辨識
- 完全靜態部署；不需後端、資料庫或帳戶

## 目前資料集

- 來源：[ArcadeSongs maimai](https://arcade-songs.zetaraku.dev/maimai/)
- 地區：國際版
- 資料更新時間（香港時間）：`2026-10-09 09:57:42`
- 歌曲數：`1,491`
- 譜面數：`6,128`
- 分類數：`7`
- 版本數：`28`
- 精確定數種類：`87`，範圍 `1.0` 至 `15.0`

分類保留官方英文／日文名稱：

- `maimai`
- `POPS＆アニメ`
- `ゲーム＆バラエティ`
- `niconico＆ボーカロイド`
- `東方Project`
- `オンゲキ＆CHUNITHM`
- `宴会場`

## 檔案

| 檔案 | 用途 |
|---|---|
| `index.html` | 完整單檔應用程式：HTML、CSS、JavaScript 與內嵌資料集 |
| `ocr-provider.js` | OCR provider 生命週期與統一辨識文字行格式 |
| `ocr-worker.js` | PP-OCR ONNX 推論 worker 與延遲模型／設定快取 |
| `maidata.js` | 獨立 JavaScript 資料集，作為內嵌資料來源 |
| `.scripts/refresh-data.mjs` | 下載並重新產生 ArcadeSongs maimai 與 CHUNITHM 資料集 |
| `.scripts/verify-refresh.mjs` | 驗證兩款遊戲的資料集與內嵌 HTML 版本 |
| `.github/workflows/refresh-data.yml` | 每日自動更新資料集的 GitHub Actions 工作流程 |
| `README.md` | 繁體中文主要技術與使用說明文件 |
| `README.en.md` | 英文技術與使用說明文件 |

部署網站只需要 `index.html`。`maidata.js` 保留在儲存庫中，方便重複使用資料集。

## 架構

應用程式在執行階段刻意保持低相依性：

- 不使用前端框架
- 沒有建置步驟
- 沒有後端
- 沒有資料庫
- 沒有伺服器端處理
- PP-OCR 使用瀏覽器載入的 ONNX Runtime Web；Tesseract.js 保留為舊版／基準引擎
- 官方封面圖直接從 ArcadeSongs 公開 CDN 載入

遊戲介面與資料仍內嵌於各自頁面；OCR provider 與 worker 是獨立靜態檔案，部署時必須與 HTML 頁面一同發布。

## 歌曲資料結構

每首歌曲包含：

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

每張譜面包含：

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

## 精確譜面定數

Mai Score 顯示**精確內部定數**，而不是名義等級對應值。

優先順序為：

```js
function exactLevel(chart) {
  return chart.internalLevelValue != null
    ? Number(chart.internalLevelValue)
    : Number(chart.levelValue);
}
```

這點很重要，因為名義 `+` 等級不一定是 `.6`，非 `+` 等級也不一定是 `.0`。

範例：

| 名義等級 | 精確定數 |
|---:|---:|
| `6` | `7.5` |
| `9+` | `9.8` |
| `10+` | `10.7` |
| `12` | `12.4` |
| `14+` | `14.8` |

等級篩選使用 `internalLevelValue` 建立，包含 `7.1`、`9.8`、`13.8`、`14.1` 等精確數值。

## 版本排序

版本依每個版本中最早的歌曲 `releaseDate` 排序：

```js
const firstDate = version => maidata.songs
  .filter(song => song.version === version)
  .map(song => song.releaseDate || "9999-12-31")
  .sort()[0];
```

只有在前述日期相同時，才使用字母順序作為次要排序條件。

## 搜尋與篩選

搜尋不區分大小寫，並以空白分隔的多個關鍵字為單位。每個關鍵字都必須符合以下合併後的搜尋文字：

- 歌名
- 藝術家
- 分類
- 版本

譜面篩選要求至少一張譜面同時符合所有選定條件：

- 分類
- 版本
- 譜面類型（`Standard` 或 `DX`）
- 難度
- 精確定數

## 封面圖

封面圖會依需從以下位置載入：

```text
https://dp4p6x0xfi5o9.cloudfront.net/maimai/img/cover/{imageName}
```

卡片使用：

- 整卡背景圖
- `object-fit: cover`
- 深色漸層遮罩，確保文字可讀
- `loading="lazy"`
- `decoding="async"`

本儲存庫不會打包任何封面檔案。

## OCR 實作

### 即時鏡頭模式

即時 OCR 使用：

```js
navigator.mediaDevices.getUserMedia({
  video: {
    facingMode: "environment",
    width: { ideal: 960 },
    height: { ideal: 540 }
  }
});
```

掃描器會：

1. 優先開啟後置／環境鏡頭
2. 顯示虛線框，方便將完整歌名對準框內
3. 只將框內的視訊畫面擷取到離屏 canvas
4. 鏡頭開啟期間，每次擷取執行一次 OCR
5. 將辨識文字與歌曲資料庫比對
6. 在鏡頭下方顯示最佳符合結果
7. 先顯示 Standard 譜面等級，再顯示 DX 譜面等級
8. 辨識到其他歌曲時自動更新
9. 在辨識到不同歌曲之前，保留上一個結果卡片
10. 使用中央的 **關閉** 按鈕結束

### 圖片上傳模式

圖片上傳模式適合即時鏡頭 OCR 不穩定時使用。

它會：

1. 接受拍攝照片或螢幕截圖
2. 建立 `ImageBitmap`
3. 辨識最多兩個以歌名為主的裁切區域
4. 顯示最多五個候選歌曲
5. 讓使用者選擇正確結果

### OCR 引擎與比較

maimai 與 CHUNITHM 頁面都提供 OCR 引擎選單：

- `ppocr-v6-small` — PP-OCRv6 Small，多語言預設引擎
- `ppocr-v5-mobile` — PP-OCRv5 Mobile，多語言
- `tesseract` — Tesseract.js `jpn+eng`，舊版／基準引擎

PP-OCR 在 `ocr-worker.js` 中透過 `onnxruntime-web` 執行，並使用官方固定版本的 ONNX 權重。使用者選取 PP-OCR 引擎時才下載模型及相符的 `inference.yml` 設定。執行階段會從 YAML 讀取確切的多語言 `PostProcess.character_dict`、偵測前處理設定與辨識輸入尺寸。CTC 解碼遵循 Paddle 順序：索引 0 為 blank，之後是字典字元與結尾空格；解碼前會驗證類別數。PP-OCRv5/v6 字典含中、日、英文，不使用僅限英文的 recognizer 預設。

儲存庫不會提交模型檔。模型與設定下載後會快取於瀏覽器 Cache API；首次下載模型時需要網路，之後可使用已快取權重。圖片比較視窗會保留已選圖片，可切換引擎並重新辨識，不必重新上傳。結果顯示模型載入時間、每張圖片推論時間、WASM 後端，以及可展開檢視的辨識文字行、信心度與邊界框。Tesseract.js 保留為基準引擎。

GitHub Pages 不提供 COOP/COEP 標頭；因此 cross-origin isolation 不可用時，ONNX worker 會將 WASM 執行緒數設為 1，並使用 CDN 執行階段資源。應用程式 worker 和模組使用相對於目前頁面的 URL，可在 GitHub Pages 專案子路徑下運作。為保持部署與瀏覽器間行為一致，目前即使裝置支援 WebGPU 仍預設使用 WASM。

Worker 使用的固定 ONNX 修訂：PP-OCRv5 Mobile det `e6f4fa85f00e168c862bc462aebca69eef9b3d3d`、rec `ed152b8b495f84de93cda5709d768548a9127622`；PP-OCRv6 Small det `28fe5895c24fd108c19eb3e8479f4ab385fbfc62`、rec `b8f84f0b80c529de40b4fbb3544b84fa7233a513`。

即時掃描期間會重複使用所選 OCR provider，關閉掃描器或切換引擎時會釋放資源。掃描框位於預覽中央，佔預覽寬度的 72% 和高度的 20%。即使鏡頭與預覽的長寬比不同，裁切範圍仍與虛線框一致。

### 文字正規化

辨識文字會先經過正規化再比對：

```js
function normalizeText(value) {
  return Array.from(String(value || "").toLowerCase())
    .filter(character => /[\p{L}\p{N}]/u.test(character))
    .join("");
}
```

這會保留 Unicode 字母與數字，並移除空白、標點與符號。
正規化也會將常見 OCR 混淆字元轉換，例如 `ø` 轉為 `o`、`æ` 轉為 `ae`、`œ` 轉為 `oe`、`ß` 轉為 `ss`。

### 歌曲比對

比對支援：

- 正規化歌名完全相同
- 歌名子字串符合
- 歌名字首符合
- 有上限的 Levenshtein 距離

僅針對歌名的距離上限為：

```js
Math.max(1, Math.floor(title.length * 0.15))
```

只有正規化分數至少 `0.75` 的結果會被接受。

圖片上傳模式會顯示前五個可接受候選。即時模式使用信心度最高的候選。

## 瀏覽器需求

Mai Score 需要支援以下功能的現代瀏覽器：

- ES2017+
- `dialog`
- `fetch`
- `ImageBitmap`
- `MediaDevices.getUserMedia`
- `AsyncFunction`
- PP-OCR 需要 `Worker`、`OffscreenCanvas` 與 `createImageBitmap`
- `Cache` API 可快取模型；若瀏覽器不支援，之後使用時會重新下載

鏡頭 OCR 另外需要：

- 安全的 HTTPS 環境或 localhost
- 瀏覽器鏡頭權限
- 可用鏡頭裝置

## 本機開發

網站仍是無需建置的靜態網站。OCR 模組與 Web Worker 需要 localhost 或 HTTPS；直接用 `file://` 開啟可能會被瀏覽器封鎖：

```powershell
python -m http.server 8000
```

然後開啟任一遊戲頁面：

```text
http://localhost:8000
```

## GitHub Pages 部署

網站部署於：

```text
https://eric-is-here.github.io/Mai-Score/
```

目前 Pages 設定：

- 儲存庫：`eric-is-here/Mai-Score`
- 分支：`main`
- 來源路徑：`/ (root)`
- 發布檔案：`index.html`、`chunithm.html`、`ocr-provider.js`、`ocr-worker.js`（以及現有資料與文件檔案）

任何推送到 `main` 的更新都會觸發新的 GitHub Pages 部署。

## 自動資料更新

`Refresh song data` GitHub Actions 工作流程會檢查兩款遊戲的資料更新：

1. 每天香港時間 `10:00`（`02:00 UTC`）執行
2. 下載 ArcadeSongs 的最新 maimai 與 CHUNITHM 資料
3. 篩選國際版歌曲與譜面
4. 重新產生每款遊戲的內嵌資料集與獨立 JavaScript 副本
5. 驗證資料集 metadata、譜面類型、內嵌／獨立資料一致性與內嵌 JavaScript 語法
6. 只有資料變更時，才提交並推送產生的檔案
7. 若更新的分支是 Pages 來源，便要求 GitHub Pages 建置網站

排程工作流程從 GitHub 預設分支執行。將同一個分支設為 Pages 來源，排程更新便可發布到網站。網站顯示 ArcadeSongs 的資料時間，只有來源發布新資料時才會改變。

你也可以在儲存庫的 **Actions** 頁面，使用 `workflow_dispatch` 手動執行工作流程。

若要在本機更新資料集，請執行：

```powershell
node .scripts/refresh-data.mjs
node .scripts/verify-refresh.mjs
```

## 已知限制

- OCR 準確度受光線、對焦、字體與螢幕反光影響。
- 封面圖需要網路連線，且依賴 ArcadeSongs CDN 的可用性。
- 首次使用 PP-OCR 模型時會下載數 MB 的 ONNX 權重；瀏覽器快取可加快後續切換。
- GitHub Pages 上的 PP-OCR 目前使用單執行緒 WASM；速度取決於裝置與圖片尺寸。
- 資料集每天透過排程 GitHub Actions 工作流程自動更新。
- 部分官方來源資料可能包含空的譜面版本或音符數。

## 資料與出處

- 歌曲、譜面、封面與定數資料：[ArcadeSongs maimai](https://arcade-songs.zetaraku.dev/maimai/)
- OCR 執行階段：[ONNX Runtime Web](https://onnxruntime.ai/docs/tutorials/web/) 與選用的 [Tesseract.js](https://tesseract.projectnaptha.com/)
- PP-OCRv5 Mobile 偵測／辨識模型：[偵測](https://huggingface.co/PaddlePaddle/PP-OCRv5_mobile_det_onnx) · [辨識](https://huggingface.co/PaddlePaddle/PP-OCRv5_mobile_rec_onnx)
- PP-OCRv6 Small 偵測／辨識模型：[偵測](https://huggingface.co/PaddlePaddle/PP-OCRv6_small_det_onnx) · [辨識](https://huggingface.co/PaddlePaddle/PP-OCRv6_small_rec_onnx)
- 資料集與封面圖屬於各自來源與權利人。
- 本專案僅供個人參考與教育用途。
