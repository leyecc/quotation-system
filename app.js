(() => {
'use strict';

/* ================= 基本工具 ================= */
const KEY = { quotes: 'lq.quotes', customers: 'lq.customers', settings: 'lq.settings', draft: 'lq.draft' };
const MIN_ROWS = 8;
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const uid = () => (crypto.randomUUID ? crypto.randomUUID() : 'q' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8));
const pad2 = n => String(n).padStart(2, '0');
const today = () => { const d = new Date(); return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`; };

const store = {
  get(k, fb) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : fb; } catch (e) { return fb; } },
  set(k, v) {
    try { localStorage.setItem(k, JSON.stringify(v)); return true; }
    catch (e) { toast('無法寫入瀏覽器儲存空間（可能已滿或被停用）'); return false; }
  }
};

let toastTimer;
function toast(msg) {
  const t = $('#toast'); t.textContent = msg; t.classList.add('show');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove('show'), 2200);
}

/* ================= GitHub 雲端儲存（私人儲存庫當資料庫） ================= */
// 資料結構（都在使用者自己的私人儲存庫）：
//   quotes/2026-11.json  當月所有報價單（陣列）
//   customers.json       客戶資料
//   settings.json        公司資料、預設值、公司章
// 權杖與儲存庫名稱只存在這台電腦的瀏覽器（lq.gh），不會寫進儲存庫。
const GH_KEY = 'lq.gh';
const clone = o => JSON.parse(JSON.stringify(o));
const monthOf = d => String(d || '').slice(0, 7) || today().slice(0, 7);
const b64enc = s => { let bin = ''; new TextEncoder().encode(s).forEach(c => { bin += String.fromCharCode(c); }); return btoa(bin); };
const b64dec = s => new TextDecoder().decode(Uint8Array.from(atob(s.replace(/\s/g, '')), c => c.charCodeAt(0)));

const gh = {
  cfg: () => store.get(GH_KEY, null),
  on() { const c = this.cfg(); return !!(c && c.repo && c.token); },
  headers(token, json) {
    return { Accept: 'application/vnd.github+json', Authorization: 'Bearer ' + token, 'X-GitHub-Api-Version': '2022-11-28', ...(json ? { 'Content-Type': 'application/json' } : {}) };
  },
  req(path, opt = {}) {
    const c = this.cfg();
    return fetch('https://api.github.com' + path, { cache: 'no-store', method: opt.method || 'GET', body: opt.body, headers: this.headers(c.token, !!opt.body) });
  },
  fail(res) {
    const m = res.status === 401 ? '權杖無效或已過期，請重新產生權杖'
      : res.status === 403 ? '權杖權限不足（請確認 Contents 為 Read and write），或請求太頻繁'
      : res.status === 404 ? '找不到資料儲存庫，或權杖沒有這個儲存庫的權限'
      : `GitHub 回應錯誤（${res.status}）`;
    const e = new Error(m); e.status = res.status; return e;
  },
  // 讀取檔案或資料夾；不存在回傳 null
  async get(path) {
    const res = await this.req(`/repos/${this.cfg().repo}/contents/${path}`);
    if (res.status === 404) return null;
    if (!res.ok) throw this.fail(res);
    const j = await res.json();
    if (Array.isArray(j)) return { list: j };
    if (!j.content) { if (j.size === 0) return { sha: j.sha, data: null }; throw new Error('檔案太大無法讀取：' + path); }
    return { sha: j.sha, data: JSON.parse(b64dec(j.content)) };
  },
  // 讀取 → 修改 → 寫回；若同時被別處改過（409/422）就重讀重試
  async update(path, mutator, message) {
    for (let i = 0; i < 4; i++) {
      const cur = await this.get(path);
      const body = { message, content: b64enc(JSON.stringify(mutator(cur ? cur.data : null))) };
      if (cur) body.sha = cur.sha;
      const res = await this.req(`/repos/${this.cfg().repo}/contents/${path}`, { method: 'PUT', body: JSON.stringify(body) });
      if (res.ok) return;
      if (res.status === 409 || res.status === 422) continue;
      throw this.fail(res);
    }
    throw new Error('雲端檔案同時被修改，請稍後再試一次');
  },
  async check(repo, token) {
    const res = await fetch('https://api.github.com/repos/' + repo, { cache: 'no-store', headers: this.headers(token) });
    if (res.status === 401) throw new Error('權杖無效，請確認是否貼錯或已過期');
    if (!res.ok) throw new Error('找不到這個儲存庫，或權杖沒有它的權限（' + res.status + '）');
    const j = await res.json();
    if (!j.private) throw new Error('這個儲存庫是「公開」的，裡面的客戶資料會被所有人看到。請改用「私人（Private）」儲存庫。');
  },
  async pull() {
    const dir = await this.get('quotes');
    const files = (dir?.list || []).filter(f => /^\d{4}-\d{2}\.json$/.test(f.name));
    const parts = await Promise.all(files.map(f => this.get('quotes/' + f.name)));
    const quotes = [];
    parts.forEach((p, i) => (p?.data || []).forEach(x => { x._m = files[i].name.replace('.json', ''); quotes.push(x); }));
    const [cu, se] = await Promise.all([this.get('customers.json'), this.get('settings.json')]);
    return { quotes, customers: cu?.data || {}, settings: se?.data || null };
  },
  // 一次寫入多張報價單（依月份分檔，逐檔寫入以避免衝突）
  async pushMany(list) {
    const by = {};
    list.forEach(x => { x._m = monthOf(x.date); (by[x._m] ||= []).push(x); });
    for (const m of Object.keys(by).sort()) {
      const add = by[m].map(x => { const c = clone(x); delete c._m; return c; });
      await this.update(`quotes/${m}.json`, arr => {
        arr = arr || [];
        add.forEach(c => { const i = arr.findIndex(v => v.id === c.id); if (i >= 0) arr[i] = c; else arr.push(c); });
        return arr;
      }, `同步 ${add.length} 張報價單`);
    }
  },
  async saveQuote(x) {
    const old = x._m;
    await this.pushMany([x]);   // 會更新 x._m
    if (old && old !== x._m) await this.update(`quotes/${old}.json`, arr => (arr || []).filter(v => v.id !== x.id), `移動報價單 ${x.no}`);
  },
  deleteQuote(x) {
    return this.update(`quotes/${x._m || monthOf(x.date)}.json`, arr => (arr || []).filter(v => v.id !== x.id), `刪除報價單 ${x.no}`);
  },
  saveCustomers(fn, msg) { return this.update('customers.json', o => fn({ ...(o || {}) }), msg); },
  saveSettings(s) { return this.update('settings.json', () => s, '更新設定'); }
};

function setCloud(text, isErr) {
  const el = $('#cloudState'); if (!el) return;
  if (!gh.on()) { el.hidden = true; return; }
  el.hidden = false; el.textContent = '☁ ' + text; el.classList.toggle('err', !!isErr);
}
function cloudError(e, what) { setCloud('同步失敗', true); toast(`${what}失敗：${e.message || e}`); }

/* ================= 設定 ================= */
const D = window.QUOTE_DEFAULTS || {};
function defaultSettings() {
  return {
    seller: { name: '', taxId: '', address: '', contact: '', phone: '', email: '', ...(D.seller || {}) },
    taxRate: D.taxRate ?? 5,
    prefix: D.numberPrefix || '',
    dateStyle: D.dateStyle || 'ad',
    defaultNotes: D.defaultNotes || '',
    showStamp: true,
    stamp: '',
    stampPwd: null   // { salt, hash }，不存明碼
  };
}
function loadSettings() {
  const d = defaultSettings(), s = store.get(KEY.settings, {});
  return { ...d, ...s, seller: { ...d.seller, ...(s.seller || {}) } };
}
let settings = loadSettings();

/* ================= 報價單資料 ================= */
let q;            // 目前編輯中的報價單
let dirty = false;

const blankItems = n => Array.from({ length: n }, () => ({ name: '', qty: '', price: '' }));
function nextNo(date) {
  const base = settings.prefix + date.replace(/-/g, '');
  let max = 0;
  for (const x of store.get(KEY.quotes, [])) {
    const m = String(x.no || '').match(new RegExp('^' + base.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '-(\\d+)$'));
    if (m) max = Math.max(max, +m[1]);
  }
  return `${base}-${pad2(max + 1)}`;
}
function blankQuote() {
  const date = today();
  return {
    id: uid(), no: nextNo(date), date,
    customer: { name: '', taxId: '', address: '', phone: '' },
    items: blankItems(MIN_ROWS),
    taxRate: settings.taxRate,
    notes: settings.defaultNotes,
    createdAt: Date.now(), updatedAt: Date.now()
  };
}

/* ================= 計算 ================= */
const has = v => String(v ?? '').trim() !== '';
const parse = v => { const n = parseFloat(String(v ?? '').replace(/[,\s$]/g, '')); return isNaN(n) ? 0 : n; };
const fmt = n => Math.round(n).toLocaleString('en-US');
const fmtField = v => { if (!has(v)) return ''; const n = parseFloat(String(v).replace(/[,\s$]/g, '')); return isNaN(n) ? String(v) : n.toLocaleString('en-US', { maximumFractionDigits: 4 }); };

// 單價有填、數量空白時，數量視為 1
function lineAmount(it) {
  if (!has(it.price)) return null;
  const qty = has(it.qty) ? parse(it.qty) : 1;
  return Math.round(qty * parse(it.price));
}
function calc(quote) {
  let sub = 0, any = false;
  for (const it of quote.items) { const a = lineAmount(it); if (a !== null) { sub += a; any = true; } }
  const rate = parse(quote.taxRate);
  const tax = Math.round(sub * rate / 100);
  return { any, subtotal: sub, tax, total: sub + tax };
}

/* ================= 畫面 ================= */
function formatDate(iso) {
  if (!iso) return '';
  const [y, m, d] = iso.split('-').map(Number);
  return settings.dateStyle === 'roc' ? `${y - 1911}年${m}月${d}日` : `${y}/${pad2(m)}/${pad2(d)}`;
}

function renderRows() {
  const tb = $('#rows');
  tb.innerHTML = '';
  q.items.forEach((it, i) => {
    const tr = document.createElement('tr');
    tr.dataset.i = i;
    tr.innerHTML =
      `<td class="seq"><button type="button" class="del no-print" title="刪除此列" aria-label="刪除第 ${i + 1} 列">×</button><span>${i + 1}</span></td>` +
      `<td class="c-name"><textarea rows="1" data-f="name" aria-label="項目"></textarea></td>` +
      `<td class="c-qty"><input data-f="qty" inputmode="decimal" placeholder="1" aria-label="數量"></td>` +
      `<td class="c-price"><input data-f="price" inputmode="decimal" aria-label="單價"></td>` +
      `<td class="c-amt"></td>`;
    $('[data-f=name]', tr).value = it.name;
    $('[data-f=qty]', tr).value = fmtField(it.qty);
    $('[data-f=price]', tr).value = fmtField(it.price);
    tb.appendChild(tr);
  });
  $$('#rows textarea').forEach(autosize);
  recalc();
}

function autosize(el) { el.style.height = 'auto'; el.style.height = el.scrollHeight + 'px'; }

function recalc() {
  $$('#rows tr').forEach((tr, i) => {
    const a = lineAmount(q.items[i]);
    $('.c-amt', tr).textContent = a === null ? '' : fmt(a);
    $('[data-f=qty]', tr).placeholder = has(q.items[i].price) ? '1' : '';
  });
  const c = calc(q);
  $('#subtotal').textContent = c.any ? fmt(c.subtotal) : '';
  $('#tax').textContent = c.any ? fmt(c.tax) : '';
  $('#total').textContent = c.any ? fmt(c.total) : '';
}

function renderSeller() {
  const s = settings.seller, rows = [];
  rows.push(`<div>報價日期：<input type="date" id="qDate" class="screen-only"><span id="qDateText" class="print-only"></span></div>`);
  const L = [['報價單位', s.name], ['統一編號', s.taxId], ['地址', s.address], ['聯絡人', s.contact], ['聯絡電話', s.phone], ['聯絡信箱', s.email]];
  for (const [k, v] of L) if (has(v)) rows.push(`<div>${k}：${esc(v)}</div>`);
  $('#seller').innerHTML = rows.join('');
  $('#qDate').value = q.date;
  $('#qDateText').textContent = formatDate(q.date);
  $('#qDate').addEventListener('input', e => { q.date = e.target.value; $('#qDateText').textContent = formatDate(q.date); changed(); });
  const img = $('#stampImg');
  if (settings.stamp && settings.showStamp) { img.src = settings.stamp; img.hidden = false; } else { img.hidden = true; img.removeAttribute('src'); }
  $('#stampHint').textContent = !settings.stamp ? '（尚未上傳公司章）'
    : !settings.showStamp ? '（列印時不加蓋公司章）'
    : settings.stampPwd ? '🔒 列印時輸入密碼後加蓋公司章' : '列印時自動加蓋公司章';
}

function renderForm() {
  $('#quoteNo').value = q.no;
  $('#custName').value = q.customer.name;
  $('#custTaxId').value = q.customer.taxId;
  $('#custAddress').value = q.customer.address;
  $('#custPhone').value = q.customer.phone;
  $('#taxRate').value = q.taxRate;
  $('#notes').value = q.notes;
  checkTaxId();
  renderSeller();
  renderRows();
  autosize($('#notes'));
  renderCustList();
}

function renderCustList() {
  const customers = store.get(KEY.customers, {});
  $('#custList').innerHTML = Object.keys(customers).sort().map(n => `<option value="${esc(n)}"></option>`).join('');
}

function checkTaxId() {
  const v = $('#custTaxId').value.trim();
  $('#taxIdWarn').textContent = v && !/^\d{8}$/.test(v) ? '統編應為 8 碼數字' : '';
}

function setStatus() {
  const el = $('#status');
  el.textContent = dirty ? '● 有尚未儲存的變更' : (store.get(KEY.quotes, []).some(x => x.id === q.id) ? '✓ 已儲存' : '新報價單');
}

/* ================= 變更 / 草稿 ================= */
let draftTimer;
function changed() {
  dirty = true; setStatus();
  clearTimeout(draftTimer);
  draftTimer = setTimeout(() => store.set(KEY.draft, { q, dirty: true }), 250);
}

/* ================= 事件：表單 ================= */
function bindForm() {
  const bind = (sel, fn) => $(sel).addEventListener('input', e => { fn(e.target.value); changed(); });
  bind('#quoteNo', v => q.no = v);
  bind('#custName', v => q.customer.name = v);
  bind('#custTaxId', v => { q.customer.taxId = v; checkTaxId(); });
  bind('#custAddress', v => q.customer.address = v);
  bind('#custPhone', v => q.customer.phone = v);
  bind('#taxRate', v => { q.taxRate = v; recalc(); });
  bind('#notes', v => { q.notes = v; autosize($('#notes')); });

  // 選到已記住的客戶 → 自動帶入統編、地址、電話
  $('#custName').addEventListener('change', e => {
    const c = store.get(KEY.customers, {})[e.target.value.trim()];
    if (!c) return;
    Object.assign(q.customer, { name: e.target.value.trim(), taxId: c.taxId || '', address: c.address || '', phone: c.phone || '' });
    $('#custTaxId').value = q.customer.taxId; $('#custAddress').value = q.customer.address; $('#custPhone').value = q.customer.phone;
    checkTaxId(); changed();
  });

  const rows = $('#rows');
  rows.addEventListener('input', e => {
    const tr = e.target.closest('tr'); if (!tr || !e.target.dataset.f) return;
    q.items[+tr.dataset.i][e.target.dataset.f] = e.target.value;
    if (e.target.tagName === 'TEXTAREA') autosize(e.target);
    recalc(); changed();
  });
  rows.addEventListener('focusout', e => {
    if (e.target.dataset.f === 'qty' || e.target.dataset.f === 'price') e.target.value = fmtField(e.target.value);
  });
  rows.addEventListener('click', e => {
    const b = e.target.closest('button.del'); if (!b) return;
    const i = +b.closest('tr').dataset.i;
    q.items.splice(i, 1);
    while (q.items.length < MIN_ROWS) q.items.push({ name: '', qty: '', price: '' });
    renderRows(); changed();
  });
  $('#btnAddRow').addEventListener('click', () => {
    q.items.push({ name: '', qty: '', price: '' }); renderRows(); changed();
    $$('#rows textarea').pop().focus();
  });
}

/* ================= 儲存 / 載入 ================= */
function isBlank(x) {
  return !has(x.customer.name) && !x.items.some(it => has(it.name) || has(it.price));
}
let saving = false;
async function save(quiet) {
  if (isBlank(q)) { if (!quiet) toast('內容是空白的，未儲存'); return false; }
  if (saving) return false;
  const quotes = store.get(KEY.quotes, []);
  const dup = quotes.find(x => x.no === q.no && x.id !== q.id);
  if (dup && !quiet && !confirm(`報價單編號「${q.no}」已被另一張報價單使用，仍要儲存嗎？`)) return false;
  q.updatedAt = Date.now();
  const copy = clone(q);
  const name = q.customer.name.trim();
  const cust = { taxId: q.customer.taxId, address: q.customer.address, phone: q.customer.phone };

  // 有連線雲端時，先寫到 GitHub，成功才算儲存完成
  if (gh.on()) {
    saving = true; setCloud('儲存中…');
    try {
      await gh.saveQuote(copy);
      if (name) await gh.saveCustomers(o => { o[name] = cust; return o; }, `更新客戶 ${name}`);
      q._m = copy._m; setCloud('已同步');
    } catch (e) { saving = false; cloudError(e, '雲端儲存'); return false; }
    saving = false;
  }

  const idx = quotes.findIndex(x => x.id === q.id);
  if (idx >= 0) quotes[idx] = copy; else quotes.push(copy);
  if (!store.set(KEY.quotes, quotes)) return false;
  if (name) { const cs = store.get(KEY.customers, {}); cs[name] = cust; store.set(KEY.customers, cs); renderCustList(); }
  dirty = false; store.set(KEY.draft, { q, dirty: false }); setStatus();
  if (!quiet) toast(gh.on() ? '已儲存到 GitHub' : '已儲存');
  return true;
}
function load(quote) {
  q = JSON.parse(JSON.stringify(quote));
  while (q.items.length < MIN_ROWS) q.items.push({ name: '', qty: '', price: '' });
  dirty = false; store.set(KEY.draft, { q, dirty: false });
  renderForm(); setStatus(); window.scrollTo(0, 0);
}
function confirmLeave() { return !dirty || confirm('目前這張報價單有尚未儲存的變更，確定要離開嗎？'); }

/* ================= 列印 ================= */
function setPrintTitle() {
  const parts = ['報價單', q.customer.name.trim(), q.no.trim()].filter(Boolean);
  document.title = parts.join('_').replace(/[\\/:*?"<>|]/g, '-');
}
// 沒設密碼時，任何方式列印（含 Ctrl+P）都會蓋章；有設密碼時，只有通過密碼確認的那一次才會蓋章
window.addEventListener('beforeprint', () => { setPrintTitle(); if (!settings.stampPwd) document.body.classList.add('stamp-ok'); });
window.addEventListener('afterprint', () => { document.title = '報價單系統'; document.body.classList.remove('stamp-ok'); });

function printNow(withStamp) {
  document.body.classList.toggle('stamp-ok', withStamp);
  setTimeout(() => window.print(), 50);
}
async function doPrint() {
  $$('#rows textarea').forEach(autosize); autosize($('#notes'));
  await save(true);   // 先自動儲存（雲端失敗會顯示提示，但仍可列印）
  if (settings.showStamp && settings.stamp && settings.stampPwd) {
    $('#pwdInput').value = ''; $('#pwdErr').textContent = '';
    $('#dlgPwd').showModal(); $('#pwdInput').focus();
  } else printNow(true);
}

/* ================= 蓋章密碼 ================= */
async function hashPwd(salt, pwd) {
  if (!(window.crypto && crypto.subtle)) throw new Error('這個瀏覽器環境不支援密碼功能，請改用 https 網址或較新的瀏覽器');
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(salt + '|' + pwd));
  return [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
}
async function checkPwd(pwd) {
  const p = settings.stampPwd;
  return !!p && (await hashPwd(p.salt, pwd)) === p.hash;
}
function bindPwd() {
  const ok = async () => {
    try {
      if (await checkPwd($('#pwdInput').value)) { $('#dlgPwd').close(); printNow(true); }
      else { $('#pwdErr').textContent = '密碼不正確'; $('#pwdInput').select(); }
    } catch (e) { $('#pwdErr').textContent = e.message; }
  };
  $('#btnPwdOk').addEventListener('click', ok);
  $('#pwdInput').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); ok(); } });
  $('#btnPwdNoStamp').addEventListener('click', () => { $('#dlgPwd').close(); printNow(false); });

  $('#btnPwdSet').addEventListener('click', async () => {
    try {
      const nw = $('#pwdNew').value;
      if (nw.length < 4) { toast('新密碼至少 4 碼'); return; }
      if (settings.stampPwd && !(await checkPwd($('#pwdCur').value))) { toast('目前密碼不正確'); return; }
      const salt = uid();
      settings.stampPwd = { salt, hash: await hashPwd(salt, nw) };
      $('#pwdNew').value = ''; $('#pwdCur').value = '';
      persistSettings(); fillSettings(); toast('已設定蓋章密碼');
    } catch (e) { toast(e.message); }
  });
  $('#btnPwdClear').addEventListener('click', async () => {
    try {
      if (!(await checkPwd($('#pwdCur').value))) { toast('請先在「目前密碼」輸入正確的密碼'); return; }
      settings.stampPwd = null; $('#pwdCur').value = '';
      persistSettings(); fillSettings(); toast('已移除蓋章密碼');
    } catch (e) { toast(e.message); }
  });
}

/* ================= 歷史紀錄 ================= */
function renderHistory() {
  const kw = $('#histSearch').value.trim().toLowerCase();
  const list = store.get(KEY.quotes, []).slice().sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0))
    .filter(x => !kw || [x.no, x.customer.name, x.customer.taxId, ...x.items.map(i => i.name)].join(' ').toLowerCase().includes(kw));
  const box = $('#histList');
  if (!list.length) { box.innerHTML = `<div class="empty">${kw ? '找不到符合的報價單' : '還沒有儲存過報價單'}</div>`; return; }
  box.innerHTML = list.map(x => {
    const c = calc(x);
    return `<div class="hist-item" data-id="${esc(x.id)}">
      <div><div class="t">${esc(x.customer.name || '（未填客戶）')}</div>
      <div class="m">${esc(x.no)}　${esc(formatDate(x.date))}</div></div>
      <div class="sum">${c.any ? 'NT$ ' + fmt(c.total) : ''}</div>
      <div class="btns"><button data-a="open">開啟</button><button data-a="copy">複製成新報價單</button><button data-a="del" class="danger">刪除</button></div>
    </div>`;
  }).join('');
}
function bindHistory() {
  $('#btnHistory').addEventListener('click', () => {
    $('#histSearch').value = ''; renderHistory(); $('#dlgHistory').showModal();
    if (gh.on()) cloudPull(true).then(ok => { if (ok && $('#dlgHistory').open) renderHistory(); });   // 開啟時順便向雲端取得最新資料
  });
  $('#histSearch').addEventListener('input', renderHistory);
  $('#histList').addEventListener('click', async e => {
    const b = e.target.closest('button[data-a]'); if (!b) return;
    const id = b.closest('.hist-item').dataset.id;
    const quotes = store.get(KEY.quotes, []), x = quotes.find(v => v.id === id); if (!x) return;
    if (b.dataset.a === 'open') {
      if (!confirmLeave()) return;
      load(x); $('#dlgHistory').close();
    } else if (b.dataset.a === 'copy') {
      if (!confirmLeave()) return;
      const n = JSON.parse(JSON.stringify(x));
      delete n._m; n.id = uid(); n.date = today(); n.no = nextNo(n.date); n.createdAt = n.updatedAt = Date.now();
      load(n); dirty = true; setStatus(); store.set(KEY.draft, { q, dirty: true });
      $('#dlgHistory').close(); toast('已複製，請修改後儲存');
    } else if (b.dataset.a === 'del') {
      if (!confirm(`確定刪除「${x.customer.name || x.no}」這張報價單？${gh.on() ? '（GitHub 上仍保有版本紀錄）' : '此動作無法復原。'}`)) return;
      if (gh.on()) {
        try { setCloud('刪除中…'); await gh.deleteQuote(x); setCloud('已同步'); } catch (err) { cloudError(err, '雲端刪除'); return; }
      }
      store.set(KEY.quotes, quotes.filter(v => v.id !== id));
      if (id === q.id) { dirty = true; }
      renderHistory(); setStatus();
    }
  });
}

/* ================= 設定視窗 ================= */
const getPath = (o, p) => p.split('.').reduce((a, k) => a?.[k], o);
const setPath = (o, p, v) => { const ks = p.split('.'), l = ks.pop(); ks.reduce((a, k) => a[k], o)[l] = v; };

function renderCustManage() {
  const cs = store.get(KEY.customers, {}), names = Object.keys(cs).sort();
  $('#custManage').innerHTML = names.length
    ? names.map(n => `<div class="row"><span>${esc(n)}${cs[n].taxId ? '　' + esc(cs[n].taxId) : ''}</span><button type="button" class="link danger" data-name="${esc(n)}">刪除</button></div>`).join('')
    : '<div class="empty">尚無客戶資料</div>';
}
function fillSettings() {
  $$('[data-s]').forEach(el => { el.value = getPath(settings, el.dataset.s) ?? ''; });
  const c = gh.cfg();
  $('#ghRepo').value = c?.repo || '';
  $('#ghToken').value = '';
  $('#ghToken').placeholder = gh.on() ? '●●●●●●●●（已儲存在這台電腦，不需重貼）' : 'github_pat_…';
  $('#btnGhConnect').textContent = gh.on() ? '更新連線' : '連線並同步';
  $('#btnGhPull').hidden = $('#btnGhOff').hidden = !gh.on();
  $('#ghState').textContent = gh.on() ? `已連線到私人儲存庫 ${c.repo}` : '尚未連線（資料只存在這台電腦的瀏覽器）';
  $('#showStamp').checked = !!settings.showStamp;
  const p = $('#stampPreview');
  if (settings.stamp) { p.src = settings.stamp; p.hidden = false; } else { p.hidden = true; p.removeAttribute('src'); }
  renderCustManage();
  const hasPwd = !!settings.stampPwd;
  $('#pwdState').textContent = hasPwd ? '🔒 已設定蓋章密碼：列印時需輸入密碼才會加蓋公司章' : '未設定蓋章密碼：列印時直接加蓋公司章';
  $('#pwdCurWrap').hidden = !hasPwd; $('#btnPwdClear').hidden = !hasPwd;
}
let settingsTimer = null;
function persistSettings() { store.set(KEY.settings, settings); renderSeller(); scheduleSettingsPush(); }
function scheduleSettingsPush() {
  if (!gh.on()) return;
  clearTimeout(settingsTimer); setCloud('待同步');
  settingsTimer = setTimeout(pushSettings, 1500);
}
async function pushSettings() {
  if (settingsTimer === null || !gh.on()) return;
  clearTimeout(settingsTimer); settingsTimer = null;
  try { setCloud('同步中…'); await gh.saveSettings(clone(settings)); setCloud('已同步'); }
  catch (e) { cloudError(e, '雲端儲存設定'); }
}

/* 把雲端資料整份載入本機快取（連線後雲端為準） */
function applyRemote(r) {
  store.set(KEY.quotes, r.quotes);
  store.set(KEY.customers, r.customers || {});
  if (r.settings) { store.set(KEY.settings, r.settings); settings = loadSettings(); }
  renderSeller(); renderCustList(); setStatus();
}
async function cloudPull(quiet) {
  if (!gh.on()) return false;
  if (settingsTimer !== null) await pushSettings();   // 先送出還沒同步的設定，避免被雲端舊資料蓋掉
  setCloud('同步中…');
  try { applyRemote(await gh.pull()); setCloud('已同步'); return true; }
  catch (e) { setCloud('連線失敗', true); if (!quiet) toast('雲端同步失敗：' + e.message); return false; }
}
async function cloudConnect() {
  const repo = $('#ghRepo').value.trim().replace(/^https?:\/\/github\.com\//, '').replace(/\.git$/, '').replace(/\/+$/, '');
  const token = $('#ghToken').value.trim() || (gh.cfg()?.repo ? gh.cfg().token : '');
  if (!/^[\w.-]+\/[\w.-]+$/.test(repo)) { alert('儲存庫請填「帳號/名稱」，例如 myname/quotation-data'); return; }
  if (!token) { alert('請貼上存取權杖（Token）'); return; }
  const prev = gh.cfg();
  const btn = $('#btnGhConnect'); btn.disabled = true; btn.textContent = '連線中…';
  try {
    await gh.check(repo, token);
    store.set(GH_KEY, { repo, token });
    const r = await gh.pull();
    // 這台電腦原本就有、雲端還沒有的報價單 / 客戶 / 設定：上傳到雲端
    const ids = new Set(r.quotes.map(x => x.id));
    const localOnly = store.get(KEY.quotes, []).filter(x => !ids.has(x.id));
    if (localOnly.length) { await gh.pushMany(localOnly); r.quotes.push(...localOnly); }
    const localCust = store.get(KEY.customers, {});
    if (Object.keys(localCust).some(k => !(k in r.customers))) {
      r.customers = { ...localCust, ...r.customers };
      const merged = r.customers;
      await gh.saveCustomers(o => ({ ...merged, ...o }), '同步客戶資料');
    }
    if (!r.settings) { r.settings = clone(settings); await gh.saveSettings(r.settings); }
    applyRemote(r); fillSettings(); setCloud('已同步');
    toast(`已連線：雲端有 ${r.quotes.length} 張報價單`);
  } catch (e) {
    if (prev) store.set(GH_KEY, prev); else localStorage.removeItem(GH_KEY);
    alert('連線失敗：' + e.message);
  } finally { btn.disabled = false; fillSettings(); }
}

function resizeImage(file, maxW = 500) {
  return new Promise((res, rej) => {
    const r = new FileReader();
    r.onload = () => {
      const img = new Image();
      img.onload = () => {
        const k = Math.min(1, maxW / img.width), c = document.createElement('canvas');
        c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
        res(c.toDataURL('image/png'));
      };
      img.onerror = rej; img.src = r.result;
    };
    r.onerror = rej; r.readAsDataURL(file);
  });
}

function download(name, text, type) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type }));
  a.download = name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
const stamp = () => { const d = new Date(); return `${d.getFullYear()}${pad2(d.getMonth() + 1)}${pad2(d.getDate())}`; };

function exportCsv() {
  const cell = v => { const s = String(v ?? ''); return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
  const head = ['報價單編號', '日期', '客戶名稱', '統一編號', '序號', '項目', '數量', '單價', '金額', '小計', '營業稅', '合計'];
  const out = [head];
  for (const x of store.get(KEY.quotes, []).slice().sort((a, b) => String(a.date).localeCompare(b.date) || String(a.no).localeCompare(b.no))) {
    const c = calc(x); let first = true, n = 0;
    for (const it of x.items) {
      if (!has(it.name) && !has(it.price)) continue;
      const a = lineAmount(it);
      out.push([x.no, x.date, x.customer.name, x.customer.taxId, ++n, it.name, has(it.qty) ? parse(it.qty) : (has(it.price) ? 1 : ''), has(it.price) ? parse(it.price) : '', a ?? '',
        first ? c.subtotal : '', first ? c.tax : '', first ? c.total : '']);
      first = false;
    }
  }
  if (out.length === 1) { toast('沒有可匯出的資料'); return; }
  download(`報價單明細_${stamp()}.csv`, '﻿' + out.map(r => r.map(cell).join(',')).join('\r\n'), 'text/csv;charset=utf-8');
}

function bindSettings() {
  $('#btnSettings').addEventListener('click', () => { fillSettings(); $('#dlgSettings').showModal(); });
  $('#dlgSettings').addEventListener('input', e => {
    const k = e.target.dataset.s; if (!k) return;
    setPath(settings, k, e.target.value); persistSettings();
  });
  $('#dlgSettings').addEventListener('close', () => { renderSeller(); pushSettings(); });
  $('#btnGhConnect').addEventListener('click', cloudConnect);
  $('#btnGhPull').addEventListener('click', async () => {
    if (await cloudPull(false)) { fillSettings(); toast('已從 GitHub 取得最新資料'); }
  });
  $('#btnGhOff').addEventListener('click', () => {
    if (!confirm('要中斷與 GitHub 的連線嗎？\n這台電腦會保留目前的資料副本，也會清除儲存在這台電腦的權杖。雲端資料不受影響。')) return;
    localStorage.removeItem(GH_KEY); setCloud(''); fillSettings(); toast('已中斷連線');
  });
  $('#showStamp').addEventListener('change', e => { settings.showStamp = e.target.checked; persistSettings(); });
  $('#stampFile').addEventListener('change', async e => {
    const f = e.target.files[0]; if (!f) return;
    try { settings.stamp = await resizeImage(f); settings.showStamp = true; persistSettings(); fillSettings(); toast('公司章已更新'); }
    catch (err) { toast('圖片讀取失敗'); }
    e.target.value = '';
  });
  $('#btnStampClear').addEventListener('click', () => { settings.stamp = ''; persistSettings(); fillSettings(); });
  $('#custManage').addEventListener('click', async e => {
    const n = e.target.dataset.name; if (!n) return;
    if (gh.on()) {
      try { await gh.saveCustomers(o => { delete o[n]; return o; }, `刪除客戶 ${n}`); }
      catch (err) { cloudError(err, '雲端刪除客戶'); return; }
    }
    const cs = store.get(KEY.customers, {}); delete cs[n]; store.set(KEY.customers, cs);
    renderCustManage(); renderCustList();
  });
  $('#btnExport').addEventListener('click', () => {
    const data = { app: 'quotation-system', version: 1, exportedAt: new Date().toISOString(),
      quotes: store.get(KEY.quotes, []), customers: store.get(KEY.customers, {}), settings: store.get(KEY.settings, {}) };
    download(`報價單備份_${stamp()}.json`, JSON.stringify(data, null, 2), 'application/json');
  });
  $('#btnImport').addEventListener('click', () => $('#importFile').click());
  $('#importFile').addEventListener('change', async e => {
    const f = e.target.files[0]; e.target.value = ''; if (!f) return;
    try {
      const d = JSON.parse(await f.text());
      if (d.app !== 'quotation-system' || !Array.isArray(d.quotes)) throw new Error('format');
      if (!confirm(`備份檔含 ${d.quotes.length} 張報價單。\n匯入後會與目前資料合併（編號相同的內部資料會被備份檔覆蓋），確定嗎？`)) return;
      const valid = d.quotes.filter(x => x && x.id && Array.isArray(x.items) && x.customer);
      valid.forEach(x => delete x._m);
      const restoreSettings = !!(d.settings && Object.keys(d.settings).length) && confirm('要一併還原備份檔中的設定（公司資料、公司章）嗎？');
      if (gh.on()) {   // 有連線雲端時，匯入的資料也一併寫到 GitHub
        setCloud('同步中…');
        await gh.pushMany(valid);
        if (d.customers && Object.keys(d.customers).length) await gh.saveCustomers(o => ({ ...o, ...d.customers }), '匯入客戶資料');
        if (restoreSettings) await gh.saveSettings(d.settings);
        setCloud('已同步');
      }
      const map = new Map(store.get(KEY.quotes, []).map(x => [x.id, x]));
      valid.forEach(x => map.set(x.id, x));
      store.set(KEY.quotes, [...map.values()]);
      store.set(KEY.customers, { ...store.get(KEY.customers, {}), ...(d.customers || {}) });
      if (restoreSettings) { store.set(KEY.settings, d.settings); settings = loadSettings(); }
      fillSettings(); renderSeller(); renderCustList(); setStatus(); toast('匯入完成');
    } catch (err) { alert(err.message === 'format' || err instanceof SyntaxError ?'這不是有效的備份檔。' : '匯入失敗：' + err.message); setCloud(gh.on() ? '同步失敗' : '', true); }
  });
  $('#btnCsv').addEventListener('click', exportCsv);
  $('#btnSettingsReset').addEventListener('click', () => {
    if (!confirm('要把公司資料與預設值還原成 config.js 的內容嗎？（公司章與客戶資料不受影響）')) return;
    const keep = { stamp: settings.stamp, showStamp: settings.showStamp };
    settings = { ...defaultSettings(), ...keep }; persistSettings(); fillSettings();
  });
}

/* ================= 版面縮放（手機/小螢幕） ================= */
function fit() {
  const paper = $('#paper'), w = 793.7, avail = window.innerWidth - 16;
  paper.style.zoom = avail < w ? (avail / w).toFixed(3) : '';
}

/* ================= 啟動 ================= */
function init() {
  const draft = store.get(KEY.draft, null);
  if (draft && draft.q && Array.isArray(draft.q.items)) {
    q = draft.q; dirty = !!draft.dirty;
    while (q.items.length < MIN_ROWS) q.items.push({ name: '', qty: '', price: '' });
  } else { q = blankQuote(); dirty = false; }

  bindForm(); bindHistory(); bindSettings(); bindPwd();
  renderForm(); setStatus(); fit();
  window.addEventListener('resize', fit);
  if (gh.on()) cloudPull(false);   // 開啟網頁時，向 GitHub 取得最新的客戶、設定、歷史紀錄

  $('#btnNew').addEventListener('click', () => {
    if (!confirmLeave()) return;
    q = blankQuote(); dirty = false; store.set(KEY.draft, { q, dirty: false }); renderForm(); setStatus(); window.scrollTo(0, 0);
  });
  $('#btnSave').addEventListener('click', () => save(false));
  $('#btnPrint').addEventListener('click', doPrint);
  window.addEventListener('keydown', e => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); save(false); }
  });
  // 草稿會自動保存，關掉分頁再開啟時會接續上次未完成的報價單
  window.addEventListener('beforeunload', () => { store.set(KEY.draft, { q, dirty }); });
}
init();
})();
