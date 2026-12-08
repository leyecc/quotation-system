# 開發筆記（給接手的人 / 新的 Claude 對話先讀這份）

最後更新：2026-12-08　目前進度：報價單基本功能＋管理員專區＋工作計畫（2026-12 新增）；接下來是細部功能、照片、排版、財務流水帳。

## 這是什麼
樂燁文創（樂DAY）的網頁版報價單系統，取代原本的 Word 範本。純前端（`quote.html` / `style.css` / `app.js` / `config.js`，另有首頁與管理員專區，見下），沒有後端、沒有建置流程，直接改檔案就能上線。

## 網站如何運作
- 畫面是 A4 報價單，欄位直接在紙面上填寫；列印 / 存成 PDF 時只輸出紙面。
- 數量 × 單價自動算金額，營業稅預設 5%（四捨五入）。單價有填、數量空白時數量視為 1。
- 公司章只在列印時出現；可設「蓋章密碼」，輸入正確才蓋（只是防誤蓋的確認機制，不是強加密）。
- **總表**：每張儲存過的報價單一列，含客戶同意（待回覆／洽談中／客戶同意／未成交）、活動日期時間、付款確認（未收款／已收訂金／已收全額）、已收／未收金額、發票號碼、備註、列印日期；可搜尋、篩選、排序、匯出 CSV。

## 網站結構與管理員專區（2026-12 新增）
- `index.html`：公開首頁（占位頁，公司資料取自 `config.js`），頁底小字「管理員專區」→ `admin.html`。
- `admin.html`：密碼登入；通過後為「管理中心」，功能卡片在檔內 `MODULES` 陣列（`ready:true` 才可點；報價單系統、工作計畫已啟用，財務流水帳目前 `ready:false`）。新增功能＝新增頁面＋在 `MODULES` 加一筆。
- `quote.html`：報價單系統（原 `index.html` 改名）。`<head>` 內載入 `admin-config.js`、`admin-auth.js` 並呼叫 `AdminAuth.requireLogin()`；沒登入會導向 `admin.html?next=quote.html`，並設 `window.__ADMIN_BLOCK`，`app.js` 開頭據此直接 return。**之後新增的管理頁都要照這樣加。**
- `admin-auth.js`：PBKDF2-SHA256（20 萬次、加鹽，SubtleCrypto）驗證；登入紀錄綁定雜湊簽章（換密碼自動失效），sessionStorage 12 小時或 localStorage 7 天（`lq.admin`）；`next` 只接受 `MODULES` 內的頁面。
- `admin-config.js`：`window.ADMIN_AUTH = {salt, iter, hash}`；`salt/hash` 為空＝未設定＝不上鎖。使用者用 `admin-setup.html` 自行產生內容並貼到 GitHub，**密碼不經過 Claude**。
- 限制：這是前端門禁，不是伺服器端保護；真正保護資料的是私人資料儲存庫 + 權杖。要更強可用 Cloudflare Access。
- 根網址 `/` 現在是首頁，不再是報價單；舊書籤要改到 `quote.html`（或從管理中心進入）。
- 財務流水帳構想：沿用私人資料儲存庫模式（例如 `ledger/YYYY-MM.json`），共用 `app.js` 內 `gh` 模組的邏輯（可先抽成共用檔）。

## 工作計畫（2026-12-08 新增）
取代 Google 試算表「樂燁文創工作計畫」（項次／分類／項目／日期＋每天一欄的橫向表）。管理中心卡片「工作計畫」→ `plan.html`（`plan.css`、`plan.js`，純前端，不改動 `app.js` / `quote.html`）。
- **登入門禁**：`plan.html` `<head>` 與 `quote.html` 相同（載入 `admin-config.js`、`admin-auth.js`、`requireLogin()`，沒登入設 `window.__ADMIN_BLOCK`，`plan.js` 開頭 return）。`admin.html` 的 `MODULES` 已加 `plan.html`。
- **資料**：私人儲存庫 `quotation-data` 的單一檔案 `plan.json`：`{ v, cats[{id,name,color,kw[]}], tasks[{id,cat,title,start,end,time,status,owner,note,quote,series,srcQuote,srcKind,createdAt,updatedAt}], templates[{id,name,steps[{a,b?,cat,title}]}], holidays[] }`。日期都是 `YYYY-MM-DD` 字串。本機快取 `lp.plan`、待同步清單 `lp.pending`、畫面偏好 `lp.ui`。
- **雲端**：共用報價單系統的 `lq.gh`（儲存庫＋權杖），`plan.js` 內有精簡版 `gh`（get / update / pullQuotes）。同步採「待同步清單」：每筆修改記下 id，1.2 秒後讀取雲端 → 只套用自己改過／刪除的項目 → 寫回，所以兩台電腦改不同項目不會互相覆蓋（同一項目後存者覆蓋）。未連線時照常使用，連線後會補送。權杖設定仍在報價單系統「設定 → 雲端儲存」，工作計畫沒有自己的設定欄位。
- **功能**：快速新增（一行文字解析日期／時間／分類／@負責人／每週X／每月N日／共N次／到M/D，見 `parseLine` / `parseWhen`）、批次新增、甘特表（拖曳移動、拖兩端調長度、雙擊空白格新增、雙擊日期標頭切換休息日、短橫條標籤顯示在右側）、月曆、待辦清單（逾期／今天／明天…）、模板（相對天數 `-7 採購 備料`）、**從報價單匯入活動**（讀 `lq.quotes`，條件：總表「客戶同意」且活動日期時間可辨識；可同時建立活動後 7 天「確認尾款」提醒，已收全額不建；以 `srcQuote`＋`srcKind` 避免重複匯入）、匯入舊試算表 CSV（連續有填的日期合併成一條）、匯出 CSV（同原格式）／.ics／JSON 備份、列印（A4 橫向）。
- **不會做的事**：不會寫入 `quotes/`、`customers.json`、`settings.json`；雲端取回的報價單只放記憶體，不覆蓋 `lq.quotes`。
- **已知限制**：沒有內建國定假日（用雙擊日期標頭自行標示）；觸控裝置不能拖曳橫條（輕點開編輯）；自然語言解析只支援常見寫法，看不懂時預覽列會顯示判斷結果（沒日期會排今天並提示）。
- **測試**：用 Playwright（Python）＋模擬 GitHub API 在對話環境測過（解析規則 16 項、新增／拖曳／編輯／篩選／月曆／清單／批次／模板／報價單匯入／CSV 匯入匯出／ICS／備份／兩台電腦同步與刪除／離線補送／手機版／登入門禁／列印）。測試檔未放進儲存庫。

## 編號規則
`yymm` + 兩位序號：`261101` = 2026 年 11 月第 1 件，每月從 01 重算（超過 99 自動變三位）。按「列印」會自動儲存並用掉該編號，之後「新增」得到下一號。已刪除的號碼不重複使用（`settings.counters`）。改日期換月份時，未儲存且自動產生的編號會重算；手動改過的編號不再自動變動。

## 資料放哪裡
- **網站程式**：本儲存庫（公開）。**不放**公司章、客戶資料。
- **業務資料**：使用者的私人儲存庫 `quotation-data`：`quotes/YYYY-MM.json`、`customers.json`、`settings.json`（含公司資料、公司章、密碼雜湊、編號計數器）。
- 網站用 GitHub API 讀寫（fine-grained token，只給該儲存庫 Contents 讀寫）。權杖與儲存庫名稱只存在各電腦瀏覽器（`lq.gh`），絕不寫進任何儲存庫、也不貼進對話。程式會拒絕連到公開儲存庫。
- 瀏覽器 localStorage（`lq.*`）是快取；連線雲端後以雲端為準。未連線時資料只在該瀏覽器，需手動「匯出備份」。

## 發布流程
- 本儲存庫（報價單）發布在 **GitHub Pages**：`https://leyecc.github.io/quotation-system/`（`main` 分支，推送後約 1～2 分鐘自動更新；瀏覽器 Ctrl+F5）。
- 樂DAY **官方網站 `le-day.com`** 是另一個私人儲存庫 `leyecc/le-day`（Cloudflare Workers 靜態資源部署，內容由 `content/*.json` + `build.mjs` 建置）。官方網站頁尾有小字連結「管理員專區」，指向本站的 `admin.html`（2026-12-02 新增，在 `build.mjs` 的 `footer()` 與 `assets/css/style.css`）。兩個站互相獨立，改一邊不會影響另一邊。
- 注意：官方網站已有 `/admin/`（Sveltia CMS 後台），本站不要搬進 `le-day.com`，避免路徑衝突。

## 已知限制
- 兩台電腦同時編輯同一張報價單，後儲存者覆蓋先儲存者；沒網路時無法存到雲端。
- 公司章來自 Word 內嵌圖，解析度偏低（約 260 px 寬），列印放大可能不夠銳利，建議重新取得高解析圖。
- `config.js` 的公司電話、信箱在公開儲存庫可被看到（可清空後改在網頁「設定」填寫）。
- 匯出只有 CSV（Excel 可開），沒有 .xlsx。
- 沒有自動化測試檔；過去用 Playwright + 模擬 GitHub API 在對話環境測試。

## 下一步（待討論，尚未決定）
1. 細部功能：折扣列、含稅／未稅切換、報價有效期限、客戶聯絡人欄位、.xlsx 匯出。
2. 照片：確認用途（報價單內或其他頁面）；圖檔放 `assets/`、單張 ≤ 500 KB；客戶照片與公司章不可進公開儲存庫。
3. 排版：報價單列印版面微調、總表在手機上的呈現、品牌配色。
4. 清理舊測試資料（舊格式編號如 `20261130-01`）。

## 與使用者合作的偏好
- 使用者在台灣、使用 Windows、非工程背景：用繁體中文，一步一步帶，有多個選項時簡單說明每個選項。
- 教操作時說明「點哪裡」，不要直接丟連結。
- 修改前先確認以 GitHub 上最新版為準；改完要實際測試（含列印 PDF 版面）再交付。
- 只在使用者同意後才提交 / 推送。
