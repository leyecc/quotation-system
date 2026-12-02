// 管理員登入檢查（前端「門禁」）。
// 密碼只以加鹽的 PBKDF2 雜湊存放在 admin-config.js，網頁裡沒有明碼。
// 注意：這是擋住一般人的入口，不是伺服器端的保護；真正保護客戶資料的是私人資料儲存庫與權杖。
(() => {
  'use strict';
  const LOADED = !!window.ADMIN_AUTH;           // 設定檔沒載入成功時，視為「鎖住」，不要放行
  const C = window.ADMIN_AUTH || {};
  const KEY = 'lq.admin';
  const hex = b => [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('');
  const unhex = s => Uint8Array.from(s.match(/.{2}/g) || [], h => parseInt(h, 16));

  async function derive(pwd, saltHex, iter) {
    if (!(window.crypto && crypto.subtle)) throw new Error('此瀏覽器環境不支援密碼驗證，請使用 https 網址或較新的瀏覽器');
    const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(pwd), 'PBKDF2', false, ['deriveBits']);
    const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: unhex(saltHex), iterations: iter }, key, 256);
    return hex(bits);
  }
  const configured = () => !!(C.salt && C.hash && C.iter);
  const sig = () => String(C.hash || '').slice(0, 16);   // 換密碼後，舊的登入狀態自動失效

  window.AdminAuth = {
    configured,
    // 產生新的密碼設定（給 admin-setup.html 使用）
    async make(pwd) {
      const salt = hex(crypto.getRandomValues(new Uint8Array(16))), iter = 200000;
      return { salt, iter, hash: await derive(pwd, salt, iter) };
    },
    async verify(pwd) { return configured() && (await derive(pwd, C.salt, C.iter)) === C.hash; },
    // 還沒設定密碼時不上鎖，避免設定前把自己鎖在外面
    isLoggedIn() {
      if (!LOADED) return false;
      if (!configured()) return true;
      for (const st of [window.sessionStorage, window.localStorage]) {
        try { const v = JSON.parse(st.getItem(KEY) || 'null'); if (v && v.sig === sig() && v.until > Date.now()) return true; } catch (e) { /* ignore */ }
      }
      return false;
    },
    login(remember) {
      const rec = { sig: sig(), until: Date.now() + (remember ? 7 * 24 * 3600e3 : 12 * 3600e3) };
      try { (remember ? localStorage : sessionStorage).setItem(KEY, JSON.stringify(rec)); } catch (e) { /* ignore */ }
    },
    logout() { try { sessionStorage.removeItem(KEY); localStorage.removeItem(KEY); } catch (e) { /* ignore */ } },
    // 需要登入的頁面呼叫：沒登入就隱藏頁面並導向 admin.html，回傳 false
    requireLogin() {
      if (this.isLoggedIn()) return true;
      document.documentElement.style.visibility = 'hidden';
      location.replace('admin.html?next=' + encodeURIComponent((location.pathname.split('/').pop() || 'quote.html')));
      return false;
    }
  };
})();
