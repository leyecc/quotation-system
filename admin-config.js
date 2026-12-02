// 管理員密碼設定（只有加密後的雜湊值，沒有明碼）。
// 還沒設定時 salt / hash 是空的，管理員專區「不上鎖」。
// 設定方式：開啟 admin-setup.html 輸入密碼，把產生的內容整個貼來取代這個檔案。
window.ADMIN_AUTH = { salt: '', iter: 200000, hash: '' };
