# 報價單系統

取代 Word 範本的網頁版報價單。純前端（HTML / CSS / JavaScript），不需要伺服器，可直接用 **GitHub Pages** 免費上線。

## 功能

- 版面比照原本的 Word 報價單（A4、logo、客戶資料、明細表、小計 / 營業稅 / 合計、備註、報價單位、公司章）
- 數量 × 單價自動算出金額，營業稅率可調（預設 5%），自動四捨五入
- 明細可新增、刪除列；項目欄可多行
- 報價單編號自動產生（`20261130-01`，同一天自動遞增，可手動改）
- 資料可存到自己的 GitHub 私人儲存庫，換電腦也能接續
- 客戶資料自動記憶：下次輸入客戶名稱就會帶出統編、地址、電話
- 歷史紀錄：搜尋、開啟、複製成新報價單、刪除
- 列印 / 存成 PDF（PDF 檔名自動帶客戶名稱與編號）
- 自動保存草稿：不小心關掉分頁，再開啟會接續
- 備份：匯出 / 匯入 JSON；匯出明細 CSV（可用 Excel 開啟）
- 手機也能開啟使用

## 部署到 GitHub Pages

1. 在 GitHub 建立新的儲存庫（例如 `quotation-system`）
2. 把這個資料夾的檔案全部上傳（網頁上 **Add file → Upload files**，或用 git push）
3. 儲存庫 **Settings → Pages → Build and deployment**：Source 選 **Deploy from a branch**，Branch 選 `main`、資料夾 `/ (root)`，按 Save
4. 約 1 分鐘後網址會出現：`https://你的帳號.github.io/quotation-system/`

之後修改檔案（例如 `config.js`）並 commit，網站會自動更新。

## 第一次使用

1. 打開網址 → 右上角 **設定**
2. **雲端儲存（GitHub）**：照畫面上的教學建立一個**私人**資料儲存庫（例如 `quotation-data`）和權杖，貼上後按「連線並同步」（見下方說明）
3. **公司章**：上傳公司章圖檔，連線後會存到您的私人資料儲存庫
4. 填寫報價單 → **儲存** → **列印 / 存成 PDF**（列印視窗的「目的地」選「另存為 PDF」；建議取消勾選「頁首及頁尾」）

## 雲端儲存：用 GitHub 私人儲存庫當資料庫

網站放在公開儲存庫（Pages），**資料放在另一個私人儲存庫**，兩者分開：

| | 網站儲存庫 | 資料儲存庫 |
| --- | --- | --- |
| 內容 | 程式碼、logo | 報價單、客戶資料、公司章 |
| 公開 / 私人 | 公開（Pages 免費需要） | **私人** |
| 範例 | `quotation-system` | `quotation-data` |

資料儲存庫裡的檔案：`quotes/2026-11.json`（每月一個檔）、`customers.json`、`settings.json`。每次儲存都是一筆 commit，有完整版本紀錄，改錯可以從 GitHub 還原。

**建立步驟（只需做一次）**

1. GitHub 右上角 ＋ → New repository，名稱 `quotation-data`，選 **Private**，勾選 Add a README file
2. 到 https://github.com/settings/personal-access-tokens/new 建立 Fine-grained token：Repository access 選 *Only select repositories* → 只選 `quotation-data`；Permissions → Contents → **Read and write**
3. 複製 `github_pat_…` 權杖，貼到網站「設定 → 雲端儲存」，儲存庫填 `帳號/quotation-data`，按「連線並同步」

**換電腦**：打開網站 → 設定 → 貼上同一個儲存庫名稱與權杖 → 連線並同步。客戶資料、歷史報價單、公司章會全部回來。

**運作方式與注意事項**

- 權杖只存在該電腦的瀏覽器，不會寫進任何儲存庫；請勿在公用電腦使用。外洩或遺失時，到 GitHub 的 Developer settings 刪除權杖即可。
- 網站會拒絕連到「公開」的儲存庫，避免客戶資料外洩。
- 連線後，以雲端為準：儲存、刪除都會先寫入 GitHub，成功才算完成；失敗時畫面會提示，且保持「未儲存」狀態。
- 開啟網頁、開啟「歷史紀錄」時會自動向雲端取得最新資料。
- 沒有網路時無法儲存到雲端（但目前編輯的內容會暫存在瀏覽器，下次開啟會接續）。
- 兩台電腦同時編輯**同一張**報價單，後儲存的會覆蓋先儲存的。
- 如果不連線，資料只存在該瀏覽器，請定期用「設定 → 匯出備份」。

## 隱私提醒

- 公開儲存庫的內容任何人都看得到：`config.js` 的公司資料、`assets/logo.png` 都會公開。公司章和客戶資料不會放在這個儲存庫。
- 私人儲存庫要使用 GitHub Pages 需付費方案；若不想公開公司資料，可把 `config.js` 的欄位清空，改在網頁「設定」裡填寫（會存到私人資料儲存庫）。
- 網站網址知道的人都能打開這個**空白工具**，但看不到你的報價資料。

## 檔案說明

| 檔案 | 用途 |
| --- | --- |
| `index.html` | 頁面結構 |
| `style.css` | 版面與列印樣式 |
| `app.js` | 所有功能 |
| `config.js` | 公司資料、稅率等預設值（可直接改） |
| `assets/logo.png` | 報價單 logo（想換 logo 就換這張） |

## 本機試用

直接雙擊 `index.html` 即可，或在資料夾執行 `python3 -m http.server` 後開啟 http://localhost:8000 。
