(() => {
'use strict';
if (window.__ADMIN_BLOCK) return;   // 沒通過管理員登入就不執行（頁面會被導向密碼頁）

/* ================= 基本工具 ================= */
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const uid = () => (crypto.randomUUID ? crypto.randomUUID() : 'p' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8));
const pad2 = n => String(n).padStart(2, '0');
const clone = o => JSON.parse(JSON.stringify(o));
const b64enc = s => { let bin = ''; new TextEncoder().encode(s).forEach(c => { bin += String.fromCharCode(c); }); return btoa(bin); };
const b64dec = s => new TextDecoder().decode(Uint8Array.from(atob(s.replace(/\s/g, '')), c => c.charCodeAt(0)));

const store = {
  get(k, fb) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : fb; } catch (e) { return fb; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch (e) { toast('無法寫入瀏覽器儲存空間（可能已滿或被停用）'); return false; } }
};
let toastTimer;
function toast(msg) {
  const t = $('#toast'); t.textContent = msg; t.classList.add('show');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove('show'), 2400);
}

/* ================= 日期工具（全部用 YYYY-MM-DD 字串） ================= */
const iso = d => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
const pd = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
const addD = (s, n) => { const d = pd(s); d.setDate(d.getDate() + n); return iso(d); };
const diff = (a, b) => Math.round((pd(b) - pd(a)) / 864e5);
const dow = s => pd(s).getDay();
const mondayOf = s => addD(s, -((dow(s) + 6) % 7));
const md = s => { const d = pd(s); return `${d.getMonth() + 1}/${d.getDate()}`; };
const wdn = s => '日一二三四五六'[dow(s)];
const validIso = s => /^\d{4}-\d{2}-\d{2}$/.test(s || '') && iso(pd(s)) === s;
const today = () => iso(new Date());
const ymd = (y, m, d) => `${y}-${pad2(m)}-${pad2(d)}`;
const lastOfMonth = s => { const d = pd(s); return iso(new Date(d.getFullYear(), d.getMonth() + 1, 0)); };
const fmtRange = t => t.end > t.start ? `${md(t.start)}–${md(t.end)}` : `${md(t.start)}(${wdn(t.start)})`;
const minD = (a, b) => (a < b ? a : b), maxD = (a, b) => (a > b ? a : b);

/* ================= 資料 ================= */
const STATUS = ['待辦', '進行中', '完成', '暫緩'];
const KEY = { data: 'lp.plan', pending: 'lp.pending', ui: 'lp.ui' };

function defaultData() {
  return {
    v: 1,
    cats: [
      { id: 'meeting', name: '會議', color: '#2563eb', kw: ['開會', '會議', '討論', '面談', '拜訪', '洽談'] },
      { id: 'event', name: '活動', color: '#16a34a', kw: ['活動', '到府', '擺攤', '市集', '工作坊', '展覽'] },
      { id: 'admin', name: '行政', color: '#d97706', kw: ['行政', '請款', '發票', '報價', '繳費', '申請', '報稅', '核銷', '尾款'] },
      { id: 'class', name: '教學', color: '#9333ea', kw: ['上課', '教學', '和菓子', '茶道', '錄影', '拍攝', '開課'] },
      { id: 'buy', name: '採購', color: '#0d9488', kw: ['採購', '備料', '訂貨', '叫貨'] },
      { id: 'other', name: '其他', color: '#6b7280', kw: [] }
    ],
    tasks: [],
    templates: [
      { id: 'tpl-visit', name: '到府手作活動（範例，可修改）', steps: [
        { a: -21, cat: '行政', title: '提供報價單、確認需求' },
        { a: -14, cat: '會議', title: '與客戶確認流程與人數' },
        { a: -10, cat: '行政', title: '確認訂金入帳' },
        { a: -7, cat: '採購', title: '備料與採購清單' },
        { a: -2, cat: '行政', title: '打包器材與材料' },
        { a: 0, cat: '活動', title: '活動當天' },
        { a: 1, cat: '行政', title: '整理照片、回饋' },
        { a: 7, cat: '行政', title: '開立發票、確認尾款' }] },
      { id: 'tpl-class', name: '體驗課程場次（範例，可修改）', steps: [
        { a: -14, cat: '行政', title: '發布場次、開放報名' },
        { a: -7, cat: '行政', title: '確認報名人數' },
        { a: -3, cat: '採購', title: '備料' },
        { a: 0, cat: '教學', title: '上課' },
        { a: 1, cat: '行政', title: '寄課後資料' }] }
    ],
    holidays: []
  };
}
const normTask = t => ({
  id: t.id || uid(), cat: t.cat || 'other', title: String(t.title ?? ''), start: t.start, end: t.end && t.end >= t.start ? t.end : t.start,
  time: t.time || '', status: STATUS.includes(t.status) ? t.status : '待辦', owner: t.owner || '', note: t.note || '', quote: t.quote || '',
  project: String(t.project || '').trim(), pri: t.pri ? 1 : 0,
  series: t.series || '', srcQuote: t.srcQuote || '', srcKind: t.srcKind || '', createdAt: t.createdAt || Date.now(), updatedAt: t.updatedAt || Date.now()
});
function loadData() {
  const d = store.get(KEY.data, null) || defaultData();
  const def = defaultData();
  d.v = 1; d.cats = Array.isArray(d.cats) && d.cats.length ? d.cats : def.cats;
  d.templates = Array.isArray(d.templates) ? d.templates : def.templates;
  d.holidays = Array.isArray(d.holidays) ? d.holidays : [];
  d.tasks = (Array.isArray(d.tasks) ? d.tasks : []).filter(t => validIso(t.start)).map(normTask);
  return d;
}
let data = loadData();

const U0 = store.get(KEY.ui, {});
const UI = Object.assign({ v: 2, view: 'home', zoom: 'day', range: 'auto', group: 'project', past: false, month: null, guide: false, collapsed: [] }, U0);
if (U0.v !== 2) Object.assign(UI, { v: 2, view: 'home', zoom: 'day', range: 'auto', group: 'project', collapsed: [] });   // 新版第一次開啟：回到「今天」首頁
if (!['home', 'gantt', 'month'].includes(UI.view)) UI.view = 'home';
if (!['day', 'week', 'month'].includes(UI.zoom)) UI.zoom = 'day';
if (!['auto', 'all', 'month', 'q'].includes(UI.range)) UI.range = 'auto';
if (!['project', 'cat', 'none'].includes(UI.group)) UI.group = 'project';
if (!Array.isArray(UI.collapsed)) UI.collapsed = [];
if (!/^\d{4}-\d{2}$/.test(UI.month || '')) UI.month = today().slice(0, 7);
const F = { kw: '', cats: new Set(), status: '', owner: '' };
const saveUI = () => store.set(KEY.ui, UI);

const catOf = id => data.cats.find(c => c.id === id) || { id, name: '其他', color: '#6b7280', kw: [] };
const catByName = n => data.cats.find(c => c.name === n);
const fallbackCat = () => data.cats.find(c => c.id === 'other') || data.cats[data.cats.length - 1];
const taskById = id => data.tasks.find(t => t.id === id);
let quotesMem = null;   // 雲端取回的報價單只放記憶體，不改動報價單系統自己的快取（lq.quotes）
const quotesLocal = () => quotesMem || store.get('lq.quotes', []);

/* ================= GitHub 雲端（與報價單系統共用同一組權杖與私人儲存庫） ================= */
// 資料：plan.json（工作清單、分類、模板、休息日）。權杖與儲存庫名稱在 lq.gh（由報價單系統「設定 → 雲端儲存」建立）。
const gh = {
  cfg: () => store.get('lq.gh', null),
  on() { const c = this.cfg(); return !!(c && c.repo && c.token); },
  headers(json) { return { Accept: 'application/vnd.github+json', Authorization: 'Bearer ' + this.cfg().token, 'X-GitHub-Api-Version': '2022-11-28', ...(json ? { 'Content-Type': 'application/json' } : {}) }; },
  req(path, opt = {}) { return fetch('https://api.github.com' + path, { cache: 'no-store', method: opt.method || 'GET', body: opt.body, headers: this.headers(!!opt.body) }); },
  fail(res) {
    const m = res.status === 401 ? '權杖無效或已過期，請到報價單系統重新連線'
      : res.status === 403 ? '權杖權限不足（Contents 需為 Read and write），或請求太頻繁'
      : res.status === 404 ? '找不到資料儲存庫，或權杖沒有這個儲存庫的權限'
      : `GitHub 回應錯誤（${res.status}）`;
    const e = new Error(m); e.status = res.status; return e;
  },
  async get(path) {
    const res = await this.req(`/repos/${this.cfg().repo}/contents/${path}`);
    if (res.status === 404) return null;
    if (!res.ok) throw this.fail(res);
    const j = await res.json();
    if (Array.isArray(j)) return { list: j };
    if (!j.content) { if (j.size === 0) return { sha: j.sha, data: null }; throw new Error('檔案太大無法讀取：' + path); }
    return { sha: j.sha, data: JSON.parse(b64dec(j.content)) };
  },
  async update(path, mutator, message) {
    for (let i = 0; i < 4; i++) {
      const cur = await this.get(path);
      const body = { message, content: b64enc(JSON.stringify(mutator(cur ? cur.data : null), null, 1)) };
      if (cur) body.sha = cur.sha;
      const res = await this.req(`/repos/${this.cfg().repo}/contents/${path}`, { method: 'PUT', body: JSON.stringify(body) });
      if (res.ok) return;
      if (res.status === 409 || res.status === 422) continue;
      throw this.fail(res);
    }
    throw new Error('雲端檔案同時被修改，請稍後再試一次');
  },
  async pullQuotes() {
    const dir = await this.get('quotes');
    const files = (dir?.list || []).filter(f => /^\d{4}-\d{2}\.json$/.test(f.name));
    const parts = await Promise.all(files.map(f => this.get('quotes/' + f.name)));
    return parts.flatMap(p => p?.data || []);
  }
};
function setCloud(text, isErr) {
  const el = $('#cloudState');
  if (!gh.on()) { el.hidden = true; return; }
  el.hidden = false; el.textContent = '☁ ' + text; el.classList.toggle('err', !!isErr);
}

// 待同步清單：離線或關掉分頁也不會遺失（存在 lp.pending）
const P0 = store.get(KEY.pending, {});
const P = { up: new Set(P0.up || []), del: new Set(P0.del || []), meta: !!P0.meta, metaVer: 0, timer: null, busy: false };
function persist() {
  store.set(KEY.data, data);
  store.set(KEY.pending, { up: [...P.up], del: [...P.del], meta: P.meta });
}
function changed(ids = [], opt = {}) {
  ids.forEach(id => { P.up.add(id); P.del.delete(id); });
  (opt.del || []).forEach(id => { P.del.add(id); P.up.delete(id); });
  if (opt.meta) { P.meta = true; P.metaVer++; }
  persist(); schedule();
}
function schedule() {
  if (!gh.on()) return;
  setCloud('待同步'); clearTimeout(P.timer); P.timer = setTimeout(flush, 1200);
}
async function flush() {
  if (!gh.on()) return;
  if (P.busy) { schedule(); return; }
  if (!P.up.size && !P.del.size && !P.meta) { setCloud('已同步'); return; }
  P.busy = true;
  const del = new Set(P.del), mv = P.metaVer, wantMeta = P.meta;
  const snap = new Map(); P.up.forEach(id => { const t = taskById(id); if (t) snap.set(id, clone(t)); });
  const metaSnap = { cats: clone(data.cats), templates: clone(data.templates), holidays: [...data.holidays] };
  try {
    setCloud('同步中…');
    await gh.update('plan.json', remote => {
      remote = remote && typeof remote === 'object' ? remote : {};
      remote.v = 1;
      const tasks = Array.isArray(remote.tasks) ? remote.tasks : [];
      const idx = new Map(tasks.map((t, i) => [t.id, i]));
      snap.forEach((t, id) => { if (idx.has(id)) tasks[idx.get(id)] = t; else tasks.push(t); });
      remote.tasks = tasks.filter(t => !del.has(t.id));
      if (wantMeta) Object.assign(remote, metaSnap);
      else { remote.cats = remote.cats || metaSnap.cats; remote.templates = remote.templates || metaSnap.templates; remote.holidays = remote.holidays || metaSnap.holidays; }
      return remote;
    }, '更新工作計畫');
    snap.forEach((t, id) => { const cur = taskById(id); if (!cur || cur.updatedAt === t.updatedAt) P.up.delete(id); });
    del.forEach(id => P.del.delete(id));
    if (wantMeta && P.metaVer === mv) P.meta = false;
    persist();
    setCloud(P.up.size || P.del.size || P.meta ? '待同步' : '已同步');
  } catch (e) { setCloud('同步失敗', true); toast('雲端同步失敗：' + (e.message || e)); }
  P.busy = false;
  if (P.up.size || P.del.size || P.meta) { if (!$('#cloudState').classList.contains('err')) schedule(); }
}
async function pull(quiet) {
  if (!gh.on()) return false;
  try {
    setCloud('同步中…');
    const r = await gh.get('plan.json');
    const remote = r && r.data;
    if (!remote) {   // 雲端還沒有資料：把這台電腦的資料全部送上去
      data.tasks.forEach(t => P.up.add(t.id)); P.meta = true; P.metaVer++; persist(); await flush(); return true;
    }
    const local = new Map(data.tasks.map(t => [t.id, t]));
    const tasks = (remote.tasks || []).filter(t => validIso(t.start) && !P.del.has(t.id)).map(t => (P.up.has(t.id) && local.has(t.id)) ? local.get(t.id) : normTask(t));
    P.up.forEach(id => { if (local.has(id) && !tasks.some(t => t.id === id)) tasks.push(local.get(id)); });
    data.tasks = tasks;
    if (!P.meta) {
      if (Array.isArray(remote.cats) && remote.cats.length) data.cats = remote.cats;
      if (Array.isArray(remote.templates)) data.templates = remote.templates;
      if (Array.isArray(remote.holidays)) data.holidays = remote.holidays;
    }
    persist(); renderAll(); setCloud('已同步');
    if (P.up.size || P.del.size || P.meta) flush();
    if (!quiet) toast('已從雲端同步');
    return true;
  } catch (e) { setCloud('同步失敗', true); if (!quiet) toast('同步失敗：' + (e.message || e)); return false; }
}

/* ================= 快速輸入解析（日期、時間、分類、負責人、專案、重要、重複） ================= */
const WDIDX = { 日: 0, 天: 0, 一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6 };
const normText = s => String(s || '').replace(/[０-９]/g, c => String.fromCharCode(c.charCodeAt(0) - 65248))
  .replace(/：/g, ':').replace(/／/g, '/').replace(/[～〜]/g, '~').replace(/　/g, ' ');
function guessYear(m, d, ref) {
  const y = +ref.slice(0, 4);
  let c = ymd(y, m, d);
  if (!validIso(c)) return null;
  if (diff(ref, c) < -90) c = ymd(y + 1, m, d);
  return validIso(c) ? c : null;
}
// 從一段文字取出日期／時間；回傳 { start, end, time, rest, rec }
function parseWhen(input, ref) {
  let s = ' ' + normText(input) + ' ';
  const out = { start: null, end: null, time: '', rec: null };
  const take = (re, fn) => { const m = s.match(re); if (!m) return false; s = s.replace(re, ' '); fn(m); return true; };

  // 重複
  const rec = {};
  if (take(/每個?\s*(?:工作日|平日)|平日每天/, () => { rec.type = 'workday'; })
    || take(/每\s*(?:天|日)/, () => { rec.type = 'daily'; })
    || take(/每\s*(?:週|周|星期|禮拜)\s*([一二三四五六日天])?/, m => { rec.type = 'weekly'; if (m[1]) rec.dow = WDIDX[m[1]]; })
    || take(/每\s*個?月\s*(\d{1,2})?\s*(?:日|號|号)?/, m => { rec.type = 'monthly'; if (m[1]) rec.day = +m[1]; })) {
    take(/共\s*(\d{1,3})\s*次|(\d{1,3})\s*次/, m => { rec.count = +(m[1] || m[2]); });
    take(/(?:直到|持續到|持續至|到|至)\s*(?:(\d{4})[\/-])?(\d{1,2})\s*[\/月]\s*(\d{1,2})\s*日?/, m => {
      rec.until = m[1] ? ymd(+m[1], +m[2], +m[3]) : guessYear(+m[2], +m[3], ref);
    });
    out.rec = rec;
  }

  // 時間
  const hh = n => pad2(Math.min(23, +n));
  take(/(\d{1,2}):(\d{2})\s*(?:-|~|至|到|–|—)\s*(\d{1,2}):(\d{2})/, m => { out.time = `${hh(m[1])}:${m[2]}-${hh(m[3])}:${m[4]}`; })
    || take(/(\d{1,2}):(\d{2})/, m => { out.time = `${hh(m[1])}:${m[2]}`; })
    || take(/(上午|早上|中午|下午|晚上)?\s*(\d{1,2})\s*點\s*(半|(\d{1,2})\s*分?)?/, m => {
      let h = +m[2]; const mi = m[3] === '半' ? 30 : (m[4] ? +m[4] : 0);
      if ((m[1] === '下午' || m[1] === '晚上') && h < 12) h += 12;
      out.time = `${hh(h)}:${pad2(mi)}`;
    });

  // 日期：yyyy/m/d → 範圍 m/d-m/d → 單一 m/d → 今天/明天 → 週X
  const full = (y, m, d) => (validIso(ymd(+y, +m, +d)) ? ymd(+y, +m, +d) : null);
  if (take(/(\d{4})[\/-](\d{1,2})[\/-](\d{1,2})/, m => { out.start = full(m[1], m[2], m[3]); })) { /* ok */ }
  else if (take(/(\d{1,2})\s*[\/月]\s*(\d{1,2})\s*日?\s*(?:-|~|至|到|–|—)\s*(?:(\d{1,2})\s*[\/月]\s*)?(\d{1,2})\s*日?/, m => {
    const a = guessYear(+m[1], +m[2], ref);
    if (a) {
      const em = m[3] ? +m[3] : +m[1];
      let b = ymd(+a.slice(0, 4), em, +m[4]);
      if (!validIso(b)) b = null; else if (b < a) b = ymd(+a.slice(0, 4) + 1, em, +m[4]);
      out.start = a; out.end = b && validIso(b) ? b : a;
    }
  })) { /* ok */ }
  else if (take(/(\d{1,2})\s*[\/月]\s*(\d{1,2})\s*日?/, m => { out.start = guessYear(+m[1], +m[2], ref); })) { /* ok */ }
  else if (take(/大後天|後天|明天|明日|今天|今日/, m => { out.start = addD(ref, { 大後天: 3, 後天: 2, 明天: 1, 明日: 1, 今天: 0, 今日: 0 }[m[0]]); })) { /* ok */ }
  else take(/(下下|下個?|本|這個?)?\s*(?:週|周|星期|禮拜)\s*([一二三四五六日天])/, m => {
    const w = WDIDX[m[2]], off = (w + 6) % 7;
    if (m[1] && /^下下/.test(m[1])) out.start = addD(mondayOf(ref), 14 + off);
    else if (m[1] && /^下/.test(m[1])) out.start = addD(mondayOf(ref), 7 + off);
    else if (m[1]) out.start = addD(mondayOf(ref), off);
    else out.start = addD(ref, (w - dow(ref) + 7) % 7);
  });
  if (!out.end) out.end = out.start;
  out.rest = s.replace(/\s+/g, ' ').replace(/^[\s,，、:：;；-]+|[\s,，、:：;；-]+$/g, '');
  return out;
}
function monthlyList(start, day, limit, until) {
  const list = [], s0 = pd(start); let k = 0, guard = 0;
  while (list.length < limit && guard++ < 400) {
    const first = new Date(s0.getFullYear(), s0.getMonth() + k, 1), dim = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate();
    const d = iso(new Date(first.getFullYear(), first.getMonth(), Math.min(day, dim))); k++;
    if (d < start) continue;
    if (until && d > until) break;
    list.push(d);
  }
  return list;
}
function occurrences(w) {
  const r = w.rec, until = r.until || (w.end && w.end > w.start ? w.end : null);
  let start = w.start || today();
  if (r.type === 'weekly' && r.dow != null) start = addD(start, (r.dow - dow(start) + 7) % 7);
  const limit = r.count || (until ? 200 : { daily: 7, workday: 10, weekly: 8, monthly: 6 }[r.type]);
  const defaulted = !r.count && !until;
  if (r.type === 'monthly') return { list: monthlyList(start, r.day || pd(start).getDate(), limit, until), defaulted };
  const list = []; let cur = start, guard = 0;
  while (list.length < limit && guard++ < 800) {
    if (until && cur > until) break;
    if (r.type !== 'workday' || (dow(cur) !== 0 && dow(cur) !== 6)) list.push(cur);
    cur = addD(cur, r.type === 'weekly' ? 7 : 1);
  }
  return { list, defaulted };
}
// 一行文字 → 草稿（可能多筆，重複事項會展開）
function parseLine(raw, ref = today()) {
  let line = normText(raw).trim();
  if (!line) return null;
  let owner = '', project = '', pri = 0;
  line = line.replace(/[@＠]\s*([^\s@＠#＃,，;；]+)/, (m, n) => { owner = n; return ' '; });
  line = line.replace(/[#＃]\s*([^\s@＠#＃,，;；]+)/, (m, n) => { project = n; return ' '; });
  if (/[!！]/.test(line) || /(^|\s)重要(?=\s|$)/.test(line)) { pri = 1; line = line.replace(/[!！]/g, ' ').replace(/(^|\s)重要(?=\s|$)/, ' '); }
  const w = parseWhen(line, ref);
  let rest = w.rest, cat = null;
  const hitName = data.cats.find(c => rest.startsWith(c.name) && (rest.length === c.name.length || /^\s/.test(rest.slice(c.name.length))));
  if (hitName) { cat = hitName; rest = rest.slice(hitName.name.length).trim() || hitName.name; }
  if (!cat) {   // 依關鍵字（名稱或關鍵字最早出現者）
    let best = null, pos = 1e9;
    data.cats.forEach(c => [c.name, ...(c.kw || [])].filter(Boolean).forEach(k => { const i = rest.indexOf(k); if (i >= 0 && i < pos) { pos = i; best = c; } }));
    cat = best;
  }
  if (!cat) cat = fallbackCat();
  const warns = [];
  const base = { cat: cat.id, title: rest || cat.name, time: w.time, owner, project, pri, status: '待辦', note: '' };
  if (w.rec) {
    const o = occurrences(w);
    if (o.defaulted) warns.push(`未指定次數，先建立 ${o.list.length} 次（可加「共 N 次」或「到 M/D」）`);
    const series = uid();
    return { tasks: o.list.map(d => ({ ...base, start: d, end: d, series })), warns, cat };
  }
  if (!w.start) { warns.push('沒看到日期，先排在今天'); }
  const start = w.start || ref, end = w.end && w.end >= start ? w.end : start;
  return { tasks: [{ ...base, start, end, series: '' }], warns, cat };
}
const previewHtml = res => {
  if (!res) return '';
  const t = res.tasks, c = res.cat, first = t[0];
  const what = t.length > 1 ? `${md(first.start)}(${wdn(first.start)}) 起共 ${t.length} 次` : fmtRange(first);
  return `<span class="pv"><span class="dot" style="background:${esc(c.color)}"></span>${esc(c.name)}</span>`
    + `<span class="pv">📅 ${esc(what)}${first.time ? ' ' + esc(first.time) : ''}</span>`
    + `<span class="pv">${first.pri ? '★ ' : ''}${esc(first.title)}</span>` + (first.owner ? `<span class="pv">👤 ${esc(first.owner)}</span>` : '')
    + (first.project ? `<span class="pv">📁 ${esc(first.project)}</span>` : '')
    + res.warns.map(x => `<span class="pv warn">${esc(x)}</span>`).join('');
};

/* ================= 共用：篩選、倒數、活動（專案）統計 ================= */
const done = t => t.status === '完成';
const fullTitle = t => (t.project ? t.project + '｜' : '') + t.title;
function matches(t) {
  if (F.cats.has(t.cat)) return false;                 // F.cats 存的是「被關掉」的分類
  if (F.status && t.status !== F.status) return false;
  if (F.owner && t.owner !== F.owner) return false;
  const kw = F.kw.trim().toLowerCase();
  if (kw && ![t.title, t.note, t.owner, t.quote, t.project, catOf(t.cat).name].join(' ').toLowerCase().includes(kw)) return false;
  return true;
}
const catIdx = id => Math.max(0, data.cats.findIndex(c => c.id === id));
const byDate = (a, b) => a.start.localeCompare(b.start) || (b.pri - a.pri) || (a.time || '').localeCompare(b.time || '') || a.end.localeCompare(b.end) || a.createdAt - b.createdAt;
const visible = () => data.tasks.filter(matches);
const overlaps = (t, a, b) => t.end >= a && t.start <= b;
const isLate = t => !done(t) && t.status !== '暫緩' && t.end < today();
function cdInfo(t) {
  if (done(t)) return null;
  const td = today();
  if (t.end < td) return { txt: `逾期 ${diff(t.end, td)} 天`, cls: 'late' };
  if (t.start <= td) return { txt: t.end > t.start ? `進行中・到 ${md(t.end)}` : '今天', cls: 'now' };
  const n = diff(td, t.start);
  return { txt: n === 1 ? '明天' : `${n} 天後`, cls: n <= 3 ? 'soon' : n <= 7 ? 'week' : 'far' };
}
const cdHtml = t => { const c = cdInfo(t); return c ? `<span class="cd ${c.cls}">${esc(c.txt)}</span>` : ''; };
function projectStats() {
  const m = new Map();
  data.tasks.forEach(t => { if (t.project) { if (!m.has(t.project)) m.set(t.project, []); m.get(t.project).push(t); } });
  return [...m.entries()].map(([name, ts]) => {
    ts.sort(byDate);
    const open = ts.filter(t => !done(t));
    return { name, ts, start: ts.map(t => t.start).sort()[0], end: ts.map(t => t.end).sort().pop(), done: ts.length - open.length, total: ts.length, next: open[0], late: open.some(isLate) };
  });
}

/* ================= 畫面：控制列、篩選、分頁 ================= */
function renderFilters() {
  $('#fStatus').innerHTML = '<option value="">全部狀態</option>' + STATUS.map(s => `<option${F.status === s ? ' selected' : ''}>${s}</option>`).join('');
  const owners = [...new Set(data.tasks.map(t => t.owner).filter(Boolean))].sort();
  if (F.owner && !owners.includes(F.owner)) F.owner = '';
  $('#fOwner').innerHTML = '<option value="">全部負責人</option>' + owners.map(o => `<option${F.owner === o ? ' selected' : ''}>${esc(o)}</option>`).join('');
  $('#ownerList').innerHTML = owners.map(o => `<option value="${esc(o)}">`).join('');
  $('#projectList').innerHTML = [...new Set(data.tasks.map(t => t.project).filter(Boolean))].sort().map(o => `<option value="${esc(o)}">`).join('');
  $('#quoteList').innerHTML = quotesLocal().map(q => `<option value="${esc(q.no)}">${esc(q.customer?.name || '')}</option>`).join('');
  $('#catChips').innerHTML = data.cats.map(c => `<span class="chip${F.cats.has(c.id) ? ' off' : ''}" data-cat="${esc(c.id)}" title="點一下顯示／隱藏這個分類"><span class="dot" style="background:${esc(c.color)}"></span>${esc(c.name)}</span>`).join('');
}
function renderTools() {
  $$('.tabs button').forEach(b => b.classList.toggle('on', b.dataset.view === UI.view));
  $('#tools').hidden = UI.view === 'home';
  $$('.only-gantt').forEach(el => { el.hidden = UI.view !== 'gantt'; });
  $$('#zoomSeg button').forEach(b => b.classList.toggle('on', b.dataset.zoom === UI.zoom));
  $$('#rangeSeg button').forEach(b => b.classList.toggle('on', b.dataset.range === UI.range));
  $('#groupSel').value = UI.group; $('#fPast').checked = !!UI.past; $('#fKw').value = F.kw;
  $('#legend').hidden = UI.view === 'home';
  $('#legendTip').textContent = UI.view === 'gantt' ? '拖曳橫條改日期・拖兩端調長度・雙擊空白處新增・雙擊日期欄標休息日' : '點項目可編輯・雙擊空白處可在該日新增';
  $('#nav').querySelector('#navToday').textContent = UI.view === 'month' ? '回到本月' : '回到今天';
}

/* ================= 畫面：今天（首頁） ================= */
const EXAMPLES = ['明天 14:00 會議 與客戶討論', '12/20-12/22 活動 聖誕市集 #聖誕活動', '每週三 19:00 上課 茶道', '下週五 請款 ○○公司 !'];
function homeItem(t, showDate = true) {
  const c = catOf(t.cat);
  return `<div class="hi${done(t) ? ' done' : ''}${t.pri ? ' pri' : ''}" data-id="${esc(t.id)}"><input type="checkbox" class="chk-done" aria-label="完成" ${done(t) ? 'checked' : ''}>`
    + `<div class="hi-main"><div class="hi-t">${t.pri ? '<span class="star">★</span>' : ''}<span class="open">${esc(t.title)}</span></div>`
    + `<div class="hi-m"><span class="tag" style="background:${esc(c.color)}">${esc(c.name)}</span>${t.project ? `<span class="pj">📁 ${esc(t.project)}</span>` : ''}`
    + (showDate ? `<span>${esc(fmtRange(t))}${t.time ? ' ' + esc(t.time) : ''}</span>` : (t.time ? `<span>${esc(t.time)}</span>` : ''))
    + (t.owner ? `<span>👤 ${esc(t.owner)}</span>` : '') + (t.quote ? `<span>報價單 ${esc(t.quote)}</span>` : '') + (t.status === '進行中' || t.status === '暫緩' ? `<span>${esc(t.status)}</span>` : '') + '</div></div>'
    + cdHtml(t) + '</div>';
}
function renderHome() {
  const td = today(), ws = mondayOf(td), we = addD(ws, 6), open = data.tasks.filter(t => !done(t));
  const late = open.filter(isLate).sort(byDate);
  const todayL = open.filter(t => overlaps(t, td, td) && !isLate(t)).sort(byDate);
  const soon = open.filter(t => t.start > td && t.start <= addD(td, 7)).sort(byDate);
  const later = open.filter(t => t.start > addD(td, 7)).sort(byDate);
  const weekN = open.filter(t => overlaps(t, ws, we)).length;
  const ms = td.slice(0, 7), mon = data.tasks.filter(t => t.start.slice(0, 7) === ms);
  const rate = mon.length ? Math.round(mon.filter(done).length * 100 / mon.length) + '%' : '—';
  const col = (cls, title, list, none) => `<section class="h-col ${cls}"><h3>${title}<span>${list.length}</span></h3>${list.length ? list.map(t => homeItem(t, cls !== 'today')).join('') : `<div class="none">${none}</div>`}</section>`;
  const guide = UI.guide ? '' : `<section class="guide"><h2>👋 三步開始使用</h2><p>不用學，照著做一次就會了。這個框框看完可以關掉，之後在右上角「更多功能 → 使用說明」可再打開。</p>
    <div class="g-steps">
      <div class="g-step"><div class="n">1</div><h3>打一行字，新增工作</h3><p>在最上面的輸入框打：<code>明天 14:00 會議 與客戶討論</code>，按 Enter。日期、時間、分類會自動判斷。</p><button type="button" data-act="try" class="primary">幫我填入範例</button></div>
      <div class="g-step"><div class="n">2</div><h3>一次建立整個活動</h3><p>有活動要辦？選模板、填活動日，備料、請款等每一步的日期自動排好，並歸在同一個活動底下。</p><button type="button" data-act="tpl">開啟模板</button></div>
      <div class="g-step"><div class="n">3</div><h3>到「時程」看全部</h3><p>每個活動一條時間軸，可用「日／週／月」縮放，一直往右看未來，也能收合只看大方向。</p><button type="button" data-act="gantt">看時程</button></div>
    </div><button type="button" class="link close" data-act="guide-close">我知道了，關閉這個說明</button></section>`;
  const projs = projectStats().filter(p => p.done < p.total).sort((a, b) => (a.next ? a.next.start : 'z').localeCompare(b.next ? b.next.start : 'z'));
  const pcards = projs.slice(0, 12).map(p => {
    const cls = p.late ? 'late' : (p.next && p.next.start <= addD(td, 7) ? 'soon' : '');
    return `<div class="pc ${cls}" data-proj="${esc(p.name)}" title="點一下到時程查看"><h4><span>${esc(p.name)}</span>${p.next ? cdHtml(p.next) : ''}</h4>`
      + `<div class="rng">${esc(md(p.start))} – ${esc(md(p.end))}　共 ${diff(p.start, p.end) + 1} 天</div>`
      + `<div class="bar"><i style="width:${Math.round(p.done * 100 / p.total)}%"></i></div><div class="rng">${p.done} / ${p.total} 項完成</div>`
      + (p.next ? `<div class="nx">下一步：<b>${esc(p.next.title)}</b>（${esc(md(p.next.start))}）</div>` : '') + '</div>';
  }).join('');
  const recent = data.tasks.filter(t => done(t) && t.end >= addD(td, -14)).sort((a, b) => b.end.localeCompare(a.end));
  $('#view').className = 'view';
  $('#view').innerHTML = guide
    + `<div class="h-head"><h2>今天　${md(td)}（週${wdn(td)}）</h2><div class="sum">逾期 <b style="color:var(--red)">${late.length}</b>　今天 <b>${todayL.length}</b>　本週待辦 <b>${weekN}</b>　本月完成率 <b>${rate}</b></div></div>`
    + (!data.tasks.length && UI.guide ? '<div class="empty">還沒有任何工作。在最上面的輸入框打一行字，按 Enter 就會出現在這裡。</div>' : '')
    + `<div class="h-cols">${col('late', '⚠ 逾期未完成', late, '沒有逾期 👍')}${col('today', '☀ 今天要做', todayL, '今天沒有排工作')}${col('soon', '📆 接下來 7 天', soon, '未來 7 天沒有排工作')}</div>`
    + (pcards ? `<h3 class="h-sec">進行中的活動／專案 <small>點卡片到「時程」看完整時間軸</small></h3><div class="pcards">${pcards}</div>` : '')
    + (later.length ? `<h3 class="h-sec">更之後 <small>共 ${later.length} 項</small></h3><div class="later">${later.slice(0, 12).map(t => homeItem(t)).join('')}</div>${later.length > 12 ? '<p class="hint">還有更多，請到「時程」查看。</p>' : ''}` : '')
    + (recent.length ? `<details class="recent"><summary>最近 14 天已完成（${recent.length}）</summary><div class="later">${recent.map(t => homeItem(t)).join('')}</div></details>` : '');
}

/* ================= 畫面：時程（連續時間軸，可縮放） ================= */
const ZOOM = { day: 38, week: 14, month: 4 };
const META_W = 450;
const G = { extraB: 0, extraA: 0, range: null, cw: 38, ready: false, lock: false, focus: null };
const idxOf = d => diff(G.range.s, d);

function ganttList() {   // 時間一直過：已完成超過 7 天的舊項目自動收起（可勾「顯示已結束的舊項目」）
  const cut = addD(today(), -7);
  return visible().filter(t => UI.past || UI.range === 'all' || !(done(t) && t.end < cut));
}
function calcRange(list) {
  const td = today(); let s, e;
  const mn = list.length ? list.map(t => t.start).sort()[0] : td, mx = list.length ? list.map(t => t.end).sort().pop() : td;
  if (UI.range === 'all') { s = addD(minD(td, mn), -3); e = addD(maxD(td, mx), 7); }
  else if (UI.range === 'month') { s = td.slice(0, 7) + '-01'; e = lastOfMonth(td); }
  else if (UI.range === 'q') { s = mondayOf(td); e = addD(td, 90); }
  else {
    s = addD(td, -7);
    const eo = list.filter(t => !done(t)).map(t => t.start).sort()[0];   // 還沒做完的舊項目一定要看得到
    if (eo && eo < s) s = maxD(eo, addD(td, -90));
    e = maxD(addD(td, { day: 35, week: 190, month: 430 }[UI.zoom]), addD(mx, 7)); if (e > addD(td, 800)) e = addD(td, 800);
  }
  s = mondayOf(addD(s, -G.extraB)); e = addD(mondayOf(addD(e, G.extraA)), 6);
  return { s, e, n: diff(s, e) + 1 };
}
function geom(s, e) {
  const R = G.range, cw = G.cw;
  if (e < R.s || s > R.e) return null;
  const cs = s < R.s ? R.s : s, ce = e > R.e ? R.e : e;
  return { left: diff(R.s, cs) * cw, width: Math.max(6, (diff(cs, ce) + 1) * cw - 2), cutl: s < R.s, cutr: e > R.e };
}
function ganttRows(list) {
  const mode = UI.group, rows = [];
  if (mode === 'none') { list.slice().sort(byDate).forEach(t => rows.push({ type: 'task', t, proj: '' })); return rows; }
  const keyOf = t => (mode === 'cat' ? t.cat : t.project || '');
  const groups = new Map();
  list.forEach(t => { const k = keyOf(t); if (!groups.has(k)) groups.set(k, []); groups.get(k).push(t); });
  const arr = [...groups.entries()].map(([k, ts]) => ({ k, ts: ts.sort(byDate), s: ts.map(t => t.start).sort()[0], e: ts.map(t => t.end).sort().pop() }));
  if (mode === 'cat') arr.sort((a, b) => catIdx(a.k) - catIdx(b.k));
  else arr.sort((a, b) => (a.k === '' ? 1 : 0) - (b.k === '' ? 1 : 0) || a.s.localeCompare(b.s));
  arr.forEach(g => {
    const key = (mode === 'cat' ? 'c:' : 'p:') + g.k, col = UI.collapsed.includes(key);
    rows.push({ type: 'group', key, mode, k: g.k, name: mode === 'cat' ? catOf(g.k).name : (g.k || '單項工作（沒有歸在活動底下）'), ts: g.ts, s: g.s, e: g.e, collapsed: col, single: mode === 'project' && g.k === '' });
    if (!col) g.ts.forEach(t => rows.push({ type: 'task', t, proj: mode === 'project' ? g.k : '' }));
  });
  return rows;
}
function headHtml(R, cw, hol, td) {
  let h = '', cur = R.s;
  while (cur <= R.e) {
    const mEnd = lastOfMonth(cur), segEnd = mEnd < R.e ? mEnd : R.e, d = pd(cur), w = (diff(cur, segEnd) + 1) * cw;
    h += `<div class="mb" style="left:${diff(R.s, cur) * cw}px;width:${w}px">${w >= 100 ? d.getFullYear() + ' 年 ' + (d.getMonth() + 1) + ' 月' : (d.getMonth() + 1) + '月'}</div>`;
    cur = addD(segEnd, 1);
  }
  if (UI.zoom === 'day') {
    for (let i = 0; i < R.n; i++) {
      const d = addD(R.s, i), cls = ['hd', [0, 6].includes(dow(d)) ? 'we' : '', hol.has(d) ? 'hol' : '', d === td ? 'today' : '', dow(d) === 1 ? 'mon' : ''].filter(Boolean).join(' ');
      h += `<div class="${cls}" data-d="${d}" style="left:${i * cw}px;width:${cw}px" title="雙擊切換休息日"><b>${md(d)}</b><i>${wdn(d)}</i></div>`;
    }
  } else if (UI.zoom === 'week') {
    for (let i = 0; i < R.n; i += 7) {
      const d = addD(R.s, i), has = td >= d && td <= addD(d, 6);
      h += `<div class="hd wk${has ? ' today' : ''}" style="left:${i * cw}px;width:${7 * cw}px">${md(d)}</div>`;
    }
  }
  return h;
}
function overlayHtml(R, cw, hol, td) {
  const L = i => META_W + i * cw, n = R.n; let h = '';
  if (UI.zoom === 'day') h += `<div class="g-ov grid" style="left:${META_W}px;width:${n * cw}px;background-size:${cw}px 100%"></div>`;
  else if (UI.zoom === 'week') h += `<div class="g-ov grid" style="left:${META_W}px;width:${n * cw}px;background-size:${7 * cw}px 100%"></div>`;
  if (cw >= 10) for (let i = 0; i < n; i++) { if (dow(addD(R.s, i)) === 6) h += `<div class="g-ov we" style="left:${L(i)}px;width:${Math.min(2, n - i) * cw}px"></div>`; }
  if (UI.zoom === 'month') { let cur = addD(lastOfMonth(R.s), 1); while (cur <= R.e) { h += `<div class="g-ov mline" style="left:${L(diff(R.s, cur))}px"></div>`; cur = addD(lastOfMonth(cur), 1); } }
  data.holidays.forEach(d => { if (d >= R.s && d <= R.e) h += `<div class="g-ov hol" style="left:${L(diff(R.s, d))}px;width:${Math.max(cw, 3)}px"></div>`; });
  if (td >= R.s && td <= R.e) {
    const i = diff(R.s, td);
    if (UI.zoom === 'day') h += `<div class="g-ov today" style="left:${L(i)}px;width:${cw}px"></div>`;
    h += `<div class="g-ov tline" style="left:${L(i) + (UI.zoom === 'day' ? Math.round(cw / 2) - 1 : 0)}px"></div>`;
  }
  return h;
}
const barLabel = t => (t.pri ? '★ ' : '') + (t.time ? t.time.slice(0, 5) + ' ' : '') + t.title;
const barTitle = t => `${t.project ? '📁' + t.project + '\n' : ''}${catOf(t.cat).name}｜${t.title}\n${fmtRange(t)}${t.time ? ' ' + t.time : ''}｜${t.status}${t.owner ? '｜' + t.owner : ''}${t.note ? '\n' + t.note : ''}`;
function taskRowHtml(r, no) {
  const t = r.t, c = catOf(t.cat), g = geom(t.start, t.end), late = isLate(t), cd = cdHtml(t);
  const st = STATUS.indexOf(t.status), short = g && g.width < 80;
  const bar = g ? `<div class="g-bar s${st}${t.pri ? ' pri' : ''}${late ? ' late' : ''}${g.cutl ? ' cutl' : ''}${g.cutr ? ' cutr' : ''}${short ? ' short' : ''}" data-id="${esc(t.id)}" style="left:${g.left + 1}px;width:${g.width}px;background:${esc(c.color)}" title="${esc(barTitle(t))}"><span class="h l"></span>${short ? '' : esc(barLabel(t))}<span class="h r"></span></div>`
    + (short ? `<span class="g-lab s${st}${t.pri ? ' pri' : ''}" style="left:${g.left + g.width + 6}px">${esc(barLabel(t))}</span>` : '') : '';
  return `<div class="g-row${done(t) ? ' done' : ''}${late ? ' late' : ''}${t.pri ? ' pri' : ''}" data-id="${esc(t.id)}">`
    + `<div class="g-meta"><div class="no">${no}</div><div class="cat"><span class="tag" style="background:${esc(c.color)}">${esc(c.name)}</span></div>`
    + `<div class="ttl" title="${esc(barTitle(t))}"><input type="checkbox" class="chk-done" aria-label="完成" ${done(t) ? 'checked' : ''}>${t.pri ? '<span class="star">★</span>' : ''}<span class="open">${esc(t.title)}</span>${t.owner ? `<small>@${esc(t.owner)}</small>` : ''}${UI.group !== 'project' && t.project ? `<small>📁${esc(t.project)}</small>` : ''}</div>`
    + `<div class="dt">${esc(fmtRange(t))}<br>${t.time ? `<small>${esc(t.time.slice(0, 5))}</small>` : ''}${cd}</div></div>`
    + `<div class="g-days" data-proj="${esc(r.proj || '')}">${bar}</div></div>`;
}
function groupRowHtml(g) {
  const dn = g.ts.filter(done).length, total = g.ts.length, cw = G.cw;
  const label = g.mode === 'cat' ? `<span class="tag" style="background:${esc(catOf(g.k).color)}">${esc(g.name)}</span>` : `<span class="nm" title="${esc(g.name)}">${esc(g.name)}</span>`;
  let days = '';
  if (!g.single) {
    const gm = geom(g.s, g.e);
    if (gm) {
      days = `<div class="g-sum" style="left:${gm.left + 1}px;width:${gm.width}px" title="${esc(g.name)}：${esc(md(g.s))}–${esc(md(g.e))}，${dn}/${total} 完成"><i style="width:${Math.round(dn * 100 / total)}%"></i></div>`;
      g.ts.filter(t => catOf(t.cat).name === '活動').forEach(t => { const m = geom(t.start, t.start); if (m) days += `<span class="g-dia" style="left:${m.left + Math.round(cw / 2)}px;color:${esc(catOf(t.cat).color)}" title="${esc(t.title)} ${esc(md(t.start))}">◆</span>`; });
    }
  }
  const stat = g.single ? `${total} 項` : `${dn}/${total} 完成・${md(g.s)}–${md(g.e)}`;
  return `<div class="g-row g-grp"><div class="g-meta" data-key="${esc(g.key)}" title="點一下${g.collapsed ? '展開' : '收合'}"><span class="caret">${g.collapsed ? '▸' : '▾'}</span>${label}<span class="stat">${esc(stat)}</span></div>`
    + `<div class="g-days" data-proj="${g.mode === 'project' ? esc(g.k) : ''}">${days}</div></div>`;
}
function renderGantt(opt = {}) {
  const old = $('#gantt'), keep = !!old && !opt.focus && !opt.center, saved = keep ? { l: old.scrollLeft, t: old.scrollTop } : null;
  const cw = G.cw = ZOOM[UI.zoom], td = today(), hol = new Set(data.holidays);
  const list = ganttList(), R = G.range = calcRange(list), rows = ganttRows(list);
  let no = 0, body = rows.map(r => (r.type === 'group' ? groupRowHtml(r) : taskRowHtml(r, ++no))).join('');
  if (!rows.length) body = '<div class="g-empty" style="position:sticky;left:0;max-width:900px">這段時間沒有工作。<br>在最上面的輸入框打一行字，或雙擊這裡的空白處新增。</div>';
  const W = META_W + R.n * cw, hh = UI.zoom === 'day' ? 62 : UI.zoom === 'week' ? 44 : 22;
  $('#view').className = 'view';
  $('#view').innerHTML = `<div class="gantt z-${UI.zoom}" id="gantt" data-cw="${cw}" style="--cw:${cw}px;--n:${R.n};--W:${W}px;--hh:${hh}px"><div class="g-inner">`
    + `<div class="g-head"><div class="g-meta"><div class="no">項次</div><div class="cat">分類</div><div>項目</div><div>日期／倒數</div></div><div class="g-days">${headHtml(R, cw, hol, td)}</div></div>`
    + `<div class="g-body">${overlayHtml(R, cw, hol, td)}${body}</div></div></div>`;
  const el = $('#gantt'); G.ready = false;
  el.addEventListener('scroll', onGanttScroll, { passive: true });
  if (saved) { el.scrollLeft = saved.l + (opt.shiftPx || 0); el.scrollTop = saved.t; }
  else if (opt.center) scrollCenter(opt.center);
  else scrollToDate(opt.focus || td);
  setTimeout(() => { G.ready = true; }, 150);
  updateNavLabel();
}
function scrollToDate(d, pad = 90) {
  const el = $('#gantt'); if (!el || !G.range) return;
  const i = d < G.range.s ? 0 : d > G.range.e ? G.range.n - 1 : idxOf(d);
  el.scrollLeft = Math.max(0, i * G.cw - pad);
}
function scrollCenter(d) {
  const el = $('#gantt'); if (!el || !G.range) return;
  const i = d < G.range.s ? 0 : d > G.range.e ? G.range.n - 1 : idxOf(d);
  el.scrollLeft = Math.max(0, i * G.cw - (el.clientWidth - META_W) / 2);
}
function centerDate() {
  const el = $('#gantt'); if (!el || !G.range) return today();
  const i = Math.max(0, Math.min(G.range.n - 1, Math.floor((el.scrollLeft + (el.clientWidth - META_W) / 2) / G.cw)));
  return addD(G.range.s, i);
}
function updateNavLabel() {
  if (UI.view === 'month') { const [y, m] = UI.month.split('-'); $('#navLabel').textContent = `${y} 年 ${+m} 月`; return; }
  const el = $('#gantt'); if (!el || !G.range) return;
  const a = addD(G.range.s, Math.min(G.range.n - 1, Math.floor(el.scrollLeft / G.cw)));
  const b = addD(a, Math.max(1, Math.floor((el.clientWidth - META_W) / G.cw)) - 1);
  $('#navLabel').textContent = `${a.slice(0, 4) === b.slice(0, 4) ? '' : a.slice(0, 4) + '/'}${md(a)} – ${b.slice(0, 4) === a.slice(0, 4) ? '' : b.slice(0, 4) + '/'}${md(b)}`;
}
let scrollRaf = 0;
function onGanttScroll() {
  if (scrollRaf) return;
  scrollRaf = requestAnimationFrame(() => {
    scrollRaf = 0; updateNavLabel();
    if (!G.ready || G.lock || !(UI.range === 'auto' || UI.range === 'all')) return;
    const el = $('#gantt'); if (!el) return;
    if (el.scrollLeft + el.clientWidth > el.scrollWidth - 160 && G.extraA < 720) extend('after');
    else if (el.scrollLeft < 40 && G.extraB < 720) extend('before');
  });
}
function extend(which) {   // 往右（未來）或往左（更早）自動多接 4 週
  G.lock = true;
  if (which === 'after') { G.extraA += 28; renderGantt(); } else { G.extraB += 28; renderGantt({ shiftPx: 28 * G.cw }); }
  setTimeout(() => { G.lock = false; }, 200);
}
function pageNav(dir) {
  if (UI.view === 'month') { const [y, m] = UI.month.split('-').map(Number), d = new Date(y, m - 1 + dir, 1); UI.month = `${d.getFullYear()}-${pad2(d.getMonth() + 1)}`; saveUI(); renderAll(); return; }
  const el = $('#gantt'); if (!el) return;
  const page = Math.max(200, el.clientWidth - META_W) * 0.8;
  if (dir < 0 && el.scrollLeft < page && (UI.range === 'auto' || UI.range === 'all') && G.extraB < 720) extend('before');
  if (dir > 0 && el.scrollLeft + el.clientWidth + page > el.scrollWidth - 160 && (UI.range === 'auto' || UI.range === 'all') && G.extraA < 720) extend('after');
  $('#gantt').scrollBy({ left: dir * page, behavior: 'smooth' });
}

/* ================= 畫面：月曆 ================= */
function renderMonth() {
  const [y, m] = UI.month.split('-').map(Number), td = today(), hol = new Set(data.holidays);
  const first = ymd(y, m, 1), gridStart = mondayOf(first);
  const lastDay = ymd(y, m, new Date(y, m, 0).getDate()), gridEnd = addD(mondayOf(lastDay), 6);
  const weeks = (diff(gridStart, gridEnd) + 1) / 7, list = visible();
  let cells = '';
  for (let k = 0; k < weeks * 7; k++) {
    const d = addD(gridStart, k), ts = list.filter(t => overlaps(t, d, d)).sort(byDate), isOut = d.slice(0, 7) !== UI.month;
    const cls = ['m-cell', isOut ? 'out' : '', [0, 6].includes(dow(d)) ? 'we' : '', hol.has(d) ? 'hol' : '', d === td ? 'today' : ''].filter(Boolean).join(' ');
    cells += `<div class="${cls}" data-d="${d}"><div class="n">${+d.slice(8)}</div>`
      + ts.slice(0, 4).map(t => `<span class="m-pill s${STATUS.indexOf(t.status)}${t.pri ? ' pri' : ''}${isLate(t) ? ' late' : ''}" data-id="${esc(t.id)}" style="background:${esc(catOf(t.cat).color)}" title="${esc(barTitle(t))}">${esc(barLabel({ ...t, title: fullTitle(t) }))}</span>`).join('')
      + (ts.length > 4 ? `<div class="m-more" data-week="${d}">+${ts.length - 4} 項</div>` : '') + '</div>';
  }
  $('#view').className = 'view';
  $('#view').innerHTML = `<div class="month"><div class="m-head">${'一二三四五六日'.split('').map(x => `<div>${x}</div>`).join('')}</div><div class="m-grid">${cells}</div></div>`;
  updateNavLabel();
}

let focusReq = null;
function renderAll(opt = {}) {
  renderFilters(); renderTools();
  if (UI.view === 'home') renderHome(); else if (UI.view === 'gantt') renderGantt(Object.assign({}, focusReq ? { focus: focusReq } : {}, opt)); else renderMonth();
  focusReq = null;
  $('#offline').hidden = gh.on();
  setCloud(P.up.size || P.del.size || P.meta ? '待同步' : '已同步');
}

/* ================= 新增 / 編輯 / 刪除 ================= */
function addTasks(drafts, msg) {
  const now = Date.now(), made = drafts.map((d, i) => normTask({ ...d, id: uid(), createdAt: now + i, updatedAt: now }));
  data.tasks.push(...made); changed(made.map(t => t.id));
  if (made.length) revealDate(made.map(t => t.start).sort()[0]);
  renderAll(); toast(msg || `已新增 ${made.length} 項`);
  return made;
}
function revealDate(d) {   // 新增的項目不在目前畫面時，把畫面移過去
  if (UI.view === 'month' && d.slice(0, 7) !== UI.month) { UI.month = d.slice(0, 7); saveUI(); }
  if (UI.view === 'gantt' && G.range && (d < G.range.s || d > G.range.e)) focusReq = d;
}
function saveTask(t, patch) { Object.assign(t, patch, { updatedAt: Date.now() }); t.end = t.end && t.end >= t.start ? t.end : t.start; changed([t.id]); }

let editing = null;
function openEdit(id, preset = {}) {
  const t = id ? taskById(id) : null; editing = t ? t.id : null;
  const v = t || { cat: preset.cat || fallbackCat().id, status: '待辦', title: '', start: preset.start || today(), end: '', time: '', owner: '', quote: '', note: '', project: preset.project || '', pri: 0 };
  $('#eHead').textContent = t ? '編輯工作' : '新增工作';
  $('#eCat').innerHTML = data.cats.map(c => `<option value="${esc(c.id)}"${c.id === v.cat ? ' selected' : ''}>${esc(c.name)}</option>`).join('');
  $('#eStatus').innerHTML = STATUS.map(s => `<option${s === v.status ? ' selected' : ''}>${s}</option>`).join('');
  $('#eTitle').value = v.title; $('#eStart').value = v.start; $('#eEnd').value = v.end && v.end !== v.start ? v.end : '';
  $('#eTime').value = v.time; $('#eOwner').value = v.owner; $('#eQuote').value = v.quote; $('#eNote').value = v.note;
  $('#eProject').value = v.project || ''; $('#ePri').checked = !!v.pri;
  $('#eDup').hidden = $('#eDel').hidden = !t; $('#eDelSeries').hidden = !(t && t.series && data.tasks.filter(x => x.series === t.series).length > 1);
  $('#dlgEdit').showModal(); setTimeout(() => $('#eTitle').focus(), 30);
}
function saveEdit() {
  const start = $('#eStart').value;
  if (!validIso(start)) { toast('請選擇開始日期'); return; }
  let end = $('#eEnd').value; if (!validIso(end) || end < start) end = start;
  const patch = { cat: $('#eCat').value, status: $('#eStatus').value, title: $('#eTitle').value.trim() || catOf($('#eCat').value).name, start, end,
    time: $('#eTime').value.trim(), owner: $('#eOwner').value.trim(), quote: $('#eQuote').value.trim(), note: $('#eNote').value,
    project: $('#eProject').value.trim(), pri: $('#ePri').checked ? 1 : 0 };
  if (editing) { saveTask(taskById(editing), patch); }
  else { const now = Date.now(); const t = normTask({ ...patch, id: uid(), createdAt: now, updatedAt: now }); data.tasks.push(t); changed([t.id]); revealDate(start); }
  $('#dlgEdit').close(); renderAll(); toast('已儲存');
}
function deleteTasks(ids) {
  const set = new Set(ids); data.tasks = data.tasks.filter(t => !set.has(t.id)); changed([], { del: ids });
  $('#dlgEdit').close(); renderAll(); toast(`已刪除 ${ids.length} 項`);
}
function toggleDone(id, on) {
  const t = taskById(id); if (!t) return;
  saveTask(t, { status: on ? '完成' : (t.status === '完成' ? '待辦' : t.status) }); renderAll();
}
function toggleFold(key) {
  const i = UI.collapsed.indexOf(key); if (i >= 0) UI.collapsed.splice(i, 1); else UI.collapsed.push(key);
  saveUI(); renderAll();
}

/* ================= 互動：拖曳、點擊、雙擊 ================= */
let drag = null, lastPT = 'mouse';
function bindView() {
  const view = $('#view');
  view.addEventListener('pointerdown', e => {
    lastPT = e.pointerType;
    const bar = e.target.closest('.g-bar'); if (!bar || e.button !== 0 || e.pointerType === 'touch') return;
    const t = taskById(bar.dataset.id); if (!t) return;
    drag = { t, bar, cw: G.cw, x0: e.clientX, dd: 0, mode: e.target.classList.contains('l') ? 'l' : e.target.classList.contains('r') ? 'r' : 'm', s: t.start, e: t.end, moved: false };
    try { bar.setPointerCapture(e.pointerId); } catch (x) { /* ignore */ }
  });
  view.addEventListener('pointermove', e => {
    if (!drag) return;
    const dd = Math.round((e.clientX - drag.x0) / drag.cw);
    if (Math.abs(e.clientX - drag.x0) > 4) drag.moved = true;
    if (!drag.moved || dd === drag.dd) return;
    drag.dd = dd;
    let s = drag.s, en = drag.e;
    if (drag.mode === 'm') { s = addD(s, dd); en = addD(en, dd); }
    else if (drag.mode === 'l') { s = addD(s, dd); if (s > en) s = en; }
    else { en = addD(en, dd); if (en < s) en = s; }
    drag.ns = s; drag.ne = en;
    const g = geom(s, en);
    drag.bar.classList.add('dragging');
    if (g) { drag.bar.style.display = ''; drag.bar.style.left = g.left + 1 + 'px'; drag.bar.style.width = g.width + 'px'; } else drag.bar.style.display = 'none';
  });
  const end = e => {
    if (!drag) return; const d = drag; drag = null;
    try { d.bar.releasePointerCapture(e.pointerId); } catch (x) { /* ignore */ }
    if (!d.moved) { openEdit(d.t.id); return; }
    d.bar.classList.remove('dragging');
    if (d.dd && d.ns) { saveTask(d.t, { start: d.ns, end: d.ne }); toast(`已改為 ${fmtRange(d.t)}`); }
    renderAll();
  };
  view.addEventListener('pointerup', end); view.addEventListener('pointercancel', end);

  view.addEventListener('click', e => {
    const gb = e.target.closest('.g-bar');
    if (gb) { if (lastPT === 'touch') openEdit(gb.dataset.id); return; }
    const chk = e.target.closest('.chk-done');
    if (chk) { toggleDone(chk.closest('[data-id]').dataset.id, chk.checked); return; }
    const op = e.target.closest('.open'); if (op) { openEdit(op.closest('[data-id]').dataset.id); return; }
    const pill = e.target.closest('.m-pill'); if (pill) { openEdit(pill.dataset.id); return; }
    const more = e.target.closest('.m-more'); if (more) { UI.view = 'gantt'; focusReq = more.dataset.week; saveUI(); renderAll(); return; }
    const grp = e.target.closest('.g-grp .g-meta'); if (grp) { toggleFold(grp.dataset.key); return; }
    const pc = e.target.closest('.pc'); if (pc) {
      const p = projectStats().find(x => x.name === pc.dataset.proj);
      UI.view = 'gantt'; UI.group = 'project'; UI.collapsed = UI.collapsed.filter(k => k !== 'p:' + pc.dataset.proj);
      if (UI.range === 'month' || UI.range === 'q') UI.range = 'auto';
      focusReq = p ? addD(p.start, -3) : today(); G.extraA = G.extraB = 0; saveUI(); renderAll(); return;
    }
    const act = e.target.closest('[data-act]');
    if (act) {
      const a = act.dataset.act;
      if (a === 'try') { const q = $('#qa'); q.value = '明天 14:00 會議 與客戶討論'; q.dispatchEvent(new Event('input')); q.focus(); window.scrollTo({ top: 0, behavior: 'smooth' }); }
      else if (a === 'tpl') $('#btnTpl').click();
      else if (a === 'gantt') { UI.view = 'gantt'; saveUI(); renderAll(); }
      else if (a === 'guide-close') { UI.guide = true; saveUI(); renderAll(); }
    }
  });
  view.addEventListener('dblclick', e => {
    const head = e.target.closest('.g-head .hd[data-d]');
    if (head) {
      const d = head.dataset.d, i = data.holidays.indexOf(d);
      if (i >= 0) data.holidays.splice(i, 1); else data.holidays.push(d);
      changed([], { meta: true }); renderAll(); toast(i >= 0 ? `${md(d)} 已取消休息日` : `${md(d)} 已標為休息日`); return;
    }
    if (e.target.closest('.g-bar') || e.target.closest('.g-meta')) return;
    const days = e.target.closest('.g-body .g-days');
    if (days && G.range) {
      const r = days.getBoundingClientRect(), i = Math.max(0, Math.min(G.range.n - 1, Math.floor((e.clientX - r.left) / G.cw)));
      openEdit(null, { start: addD(G.range.s, i), project: days.dataset.proj || '' }); return;
    }
    const cell = e.target.closest('.m-cell[data-d]');
    if (cell && !e.target.closest('.m-pill')) openEdit(null, { start: cell.dataset.d });
  });
}

/* ================= 快速新增列 ================= */
function bindQuick() {
  const input = $('#qa');
  const upd = () => {
    const r = parseLine(input.value);
    $('#qaPreview').innerHTML = r ? previewHtml(r)
      : '<span>試試看（點一下就會填入）：</span>' + EXAMPLES.map(x => `<span class="pv ex" data-ex="${esc(x)}">${esc(x)}</span>`).join('');
  };
  input.addEventListener('input', upd);
  $('#qaPreview').addEventListener('click', e => { const ex = e.target.closest('.ex'); if (ex) { input.value = ex.dataset.ex; upd(); input.focus(); } });
  const go = () => {
    const r = parseLine(input.value); if (!r) { input.focus(); return; }
    addTasks(r.tasks, r.tasks.length > 1 ? `已建立 ${r.tasks.length} 項重複工作` : `已新增：${r.tasks[0].title}`);
    input.value = ''; upd(); input.focus();
  };
  input.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); go(); } });
  $('#qaGo').addEventListener('click', go); upd();
}

/* ================= 批次新增 ================= */
function batchParse() {
  return $('#bText').value.split(/\r?\n/).map(l => l.trim()).filter(Boolean).map(l => ({ line: l, res: parseLine(l) })).filter(x => x.res);
}
function bindBatch() {
  $('#btnBatch').addEventListener('click', () => { $('#dlgBatch').showModal(); $('#bText').focus(); });
  $('#bText').addEventListener('input', () => {
    $('#bPreview').innerHTML = batchParse().map(({ res }) => `<div class="bp-row"><span class="d">${esc(res.tasks.length > 1 ? md(res.tasks[0].start) + ' 起 ×' + res.tasks.length : fmtRange(res.tasks[0]))}</span>${previewHtml({ ...res, warns: [] }).replace(/<span class="pv">📅[^]*?<\/span>/, '')}${res.warns.length ? '<span class="pv warn">' + esc(res.warns[0]) + '</span>' : ''}</div>`).join('');
  });
  $('#bGo').addEventListener('click', () => {
    const rows = batchParse(); if (!rows.length) { toast('請先貼上內容'); return; }
    const drafts = rows.flatMap(r => r.res.tasks);
    $('#dlgBatch').close(); $('#bText').value = ''; $('#bPreview').innerHTML = '';
    addTasks(drafts);
  });
}

/* ================= 模板 ================= */
const stepsToText = steps => steps.map(s => `${s.a > 0 ? '+' : ''}${s.a}${s.b != null && s.b !== s.a ? '~' + (s.b > 0 ? '+' : '') + s.b : ''} ${s.cat} ${s.title}`).join('\n');
function textToSteps(text) {
  return normText(text).split(/\r?\n/).map(l => l.trim()).filter(Boolean).map(l => {
    const m = l.match(/^([+-]?\d+)(?:\s*~\s*([+-]?\d+))?\s+(\S+)\s+(.+)$/);
    return m ? { a: +m[1], b: m[2] != null ? +m[2] : undefined, cat: m[3], title: m[4].trim() } : null;
  });
}
let tplId = null;
const tplBaseName = n => String(n || '').replace(/（範例[^）]*）/, '').trim();
function tplFill() {
  $('#tSel').innerHTML = data.templates.map(t => `<option value="${esc(t.id)}"${t.id === tplId ? ' selected' : ''}>${esc(t.name)}</option>`).join('');
  tplId = $('#tSel').value || null;
  const t = data.templates.find(x => x.id === tplId);
  $('#tEditName').value = t ? t.name : ''; $('#tEditSteps').value = t ? stepsToText(t.steps) : '';
  tplPreview();
}
function tplDrafts() {
  const t = data.templates.find(x => x.id === tplId), base = $('#tDate').value;
  if (!t || !validIso(base)) return [];
  const project = $('#tName').value.trim() || tplBaseName(t.name);
  return t.steps.map(s => {
    const c = catByName(s.cat) || fallbackCat();
    return { cat: c.id, title: s.title, project, start: addD(base, s.a), end: addD(base, s.b != null && s.b >= s.a ? s.b : s.a), time: '', owner: '', status: '待辦', note: '', series: '' };
  });
}
function tplPreview() {
  const ds = tplDrafts();
  $('#tPreview').innerHTML = ds.length ? `<div class="bp-row"><b>📁 ${esc(ds[0].project)}</b>　${esc(md(ds[0].start))} – ${esc(md(ds[ds.length - 1].end))}</div>` + ds.map(d => `<div class="bp-row"><span class="d">${esc(fmtRange(d))}</span><span class="pv"><span class="dot" style="background:${esc(catOf(d.cat).color)}"></span>${esc(catOf(d.cat).name)}</span><span>${esc(d.title)}</span></div>`).join('') : '<span class="hint">選擇模板並填寫活動日後，會在這裡預覽。</span>';
}
function bindTpl() {
  $('#btnTpl').addEventListener('click', () => { if (!tplId && data.templates[0]) tplId = data.templates[0].id; if (!$('#tDate').value) $('#tDate').value = addD(today(), 21); tplFill(); $('#dlgTpl').showModal(); });
  $('#tSel').addEventListener('change', () => { tplId = $('#tSel').value; tplFill(); });
  $('#tDate').addEventListener('input', tplPreview); $('#tName').addEventListener('input', tplPreview);
  $('#tGo').addEventListener('click', () => {
    const ds = tplDrafts(); if (!ds.length) { toast('請選擇模板並填寫活動日'); return; }
    $('#dlgTpl').close(); addTasks(ds, `已建立「${ds[0].project}」共 ${ds.length} 項`);
  });
  const readEdit = () => {
    const steps = textToSteps($('#tEditSteps').value), name = $('#tEditName').value.trim();
    if (!name) { toast('請填寫模板名稱'); return null; }
    if (!steps.length || steps.includes(null)) { toast('步驟格式有誤：每行需為「相對天數 分類 項目」，例如 -7 採購 備料'); return null; }
    return { name, steps };
  };
  $('#tSave').addEventListener('click', () => {
    const r = readEdit(); if (!r) return;
    const t = data.templates.find(x => x.id === tplId);
    if (t) Object.assign(t, r); else { tplId = uid(); data.templates.push({ id: tplId, ...r }); }
    changed([], { meta: true }); tplFill(); toast('模板已儲存');
  });
  $('#tNew').addEventListener('click', () => {
    const r = readEdit(); if (!r) return;
    if (data.templates.some(x => x.name === r.name)) r.name += '（複本）';
    tplId = uid(); data.templates.push({ id: tplId, ...r }); changed([], { meta: true }); tplFill(); toast('已另存為新模板');
  });
  $('#tDelTpl').addEventListener('click', () => {
    const t = data.templates.find(x => x.id === tplId); if (!t || !confirm(`確定刪除模板「${t.name}」？`)) return;
    data.templates = data.templates.filter(x => x !== t); tplId = null; changed([], { meta: true }); tplFill(); toast('已刪除模板');
  });
}

/* ================= 從報價單匯入活動 ================= */
let qCands = [];
function qEventDate(x) {
  const ev = x.track?.event || ''; if (!ev) return { date: '', end: '', time: '' };
  const w = parseWhen(ev, today()); return { date: w.start || '', end: w.end || w.start || '', time: w.time };
}
function renderQuoteList() {
  const imported = new Set(data.tasks.filter(t => t.srcKind === 'event').map(t => t.srcQuote));
  const list = qCands = quotesLocal().filter(x => x.track?.agree === '客戶同意').sort((a, b) => String(b.no).localeCompare(String(a.no), 'en', { numeric: true }));
  const pending = quotesLocal().filter(x => x.track?.agree === '洽談中').length;
  $('#qList').innerHTML = list.length ? list.map((x, i) => {
    const ev = qEventDate(x), was = imported.has(x.id);
    return `<div class="q-item${was ? ' done' : ''}" data-i="${i}"><input type="checkbox" class="qchk" ${was ? 'disabled' : (ev.date ? 'checked' : '')}>`
      + `<div>${esc(x.no)}　${esc(x.customer?.name || '（未填客戶）')}${was ? '　<b>已匯入</b>' : ''}<small>活動日期時間：${esc(x.track?.event || '（未填）')}　付款：${esc(x.track?.pay || '')}</small></div>`
      + `<input type="date" class="qdate" value="${esc(ev.date)}" ${was ? 'disabled' : ''} aria-label="活動日期"></div>`;
  }).join('') + (pending ? `<p class="hint">另有 ${pending} 件「洽談中」，客戶同意後才會出現在這裡。</p>` : '')
    : '<div class="empty">還沒有「客戶同意」的報價單。到報價單系統的「總表」把客戶同意改成「客戶同意」，並填寫活動日期時間，就會出現在這裡。</div>';
}
function mergeQuotes(local, cloud) { const m = new Map(local.map(x => [x.id, x])); cloud.forEach(x => { const o = m.get(x.id); if (!o || (x.updatedAt || 0) >= (o.updatedAt || 0)) m.set(x.id, x); }); return [...m.values()]; }
function bindQuotes() {
  $('#btnQuotes').addEventListener('click', async () => {
    renderQuoteList(); $('#dlgQuotes').showModal();
    if (gh.on()) {   // 順便向雲端取得最新報價單（只讀，不改動報價單系統的快取）
      try { const cloud = await gh.pullQuotes(); if (cloud.length) { quotesMem = mergeQuotes(store.get('lq.quotes', []), cloud); if ($('#dlgQuotes').open) renderQuoteList(); renderFilters(); } } catch (e) { /* 離線時用本機快取 */ }
    }
  });
  $('#qGo').addEventListener('click', () => {
    const drafts = [];
    $$('#qList .q-item').forEach(row => {
      const chk = $('.qchk', row); if (!chk || chk.disabled || !chk.checked) return;
      const x = qCands[+row.dataset.i], ev = qEventDate(x), date = $('.qdate', row).value;
      if (!validIso(date)) return;
      const end = date === ev.date && ev.end >= date ? ev.end : date, name = x.customer?.name || '', project = name || `報價單 ${x.no}`;
      drafts.push({ cat: (catByName('活動') || fallbackCat()).id, title: '活動當天', project, start: date, end, time: ev.time, owner: '', status: '待辦', note: x.track?.note || '', quote: x.no, srcQuote: x.id, srcKind: 'event', series: '' });
      if ($('#qFollow').checked && x.track?.pay !== '已收全額') {
        drafts.push({ cat: (catByName('行政') || fallbackCat()).id, title: '確認尾款', project, start: addD(end, 7), end: addD(end, 7), time: '', owner: '', status: '待辦', note: '', quote: x.no, srcQuote: x.id, srcKind: 'follow', series: '' });
      }
    });
    if (!drafts.length) { toast('沒有可匯入的項目（請勾選並確認日期）'); return; }
    $('#dlgQuotes').close(); addTasks(drafts, `已從報價單匯入 ${drafts.length} 項`);
  });
}

/* ================= 匯入 / 匯出 ================= */
function download(name, text, type) {
  const url = URL.createObjectURL(new Blob([text], { type: type || 'text/plain;charset=utf-8' }));
  const a = document.createElement('a'); a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 2000);
}
const stampNow = () => today().replace(/-/g, '');
function csvCell(v) { const s = String(v ?? ''); return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; }
function exportCsv() {
  const list = ganttList(), R = calcRange(list), days = Array.from({ length: R.n }, (_, i) => addD(R.s, i));
  const rows = list.filter(t => overlaps(t, R.s, R.e)).sort(byDate);
  const out = [['項次', '分類', '項目', '日期', ...days.map(md)], ['', '', '', '', ...days.map(wdn)]];
  rows.forEach((t, i) => out.push([i + 1, catOf(t.cat).name, fullTitle(t), fmtRange(t) + (t.time ? ' ' + t.time : ''), ...days.map(d => (d >= t.start && d <= t.end ? (t.time && t.start === t.end ? t.time.slice(0, 5) : '●') : ''))]));
  download(`工作計畫_${md(R.s).replace('/', '')}-${md(R.e).replace('/', '')}.csv`, '\ufeff' + out.map(r => r.map(csvCell).join(',')).join('\r\n'), 'text/csv;charset=utf-8');
}
const icsEsc = s => String(s || '').replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
function exportIcs() {
  const L = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//LeDay//Plan//ZH', 'CALSCALE:GREGORIAN', 'X-WR-CALNAME:樂DAY 工作計畫'];
  const dt = (d, t) => d.replace(/-/g, '') + 'T' + t.replace(':', '') + '00';
  visible().filter(t => !done(t)).forEach(t => {
    const m = (t.time || '').match(/^(\d{2}:\d{2})(?:-(\d{2}:\d{2}))?$/);
    L.push('BEGIN:VEVENT', `UID:${t.id}@leday-plan`, `DTSTAMP:${new Date().toISOString().replace(/[-:]/g, '').slice(0, 15)}Z`);
    if (m && t.start === t.end) { L.push(`DTSTART:${dt(t.start, m[1])}`, `DTEND:${dt(t.end, m[2] || m[1])}`); }
    else L.push(`DTSTART;VALUE=DATE:${t.start.replace(/-/g, '')}`, `DTEND;VALUE=DATE:${addD(t.end, 1).replace(/-/g, '')}`);
    L.push(`SUMMARY:${icsEsc(`[${catOf(t.cat).name}] ${fullTitle(t)}`)}`);
    const desc = [t.owner && `負責人：${t.owner}`, t.quote && `報價單：${t.quote}`, t.note].filter(Boolean).join('\n'); if (desc) L.push(`DESCRIPTION:${icsEsc(desc)}`);
    L.push('END:VEVENT');
  });
  L.push('END:VCALENDAR');
  download(`工作計畫_${stampNow()}.ics`, L.join('\r\n'), 'text/calendar;charset=utf-8');
}
function parseCsv(text) {
  const rows = []; let row = [], cur = '', q = false;
  text = text.replace(/^\ufeff/, '');
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"') { if (text[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += c; }
    else if (c === '"') q = true;
    else if (c === ',') { row.push(cur); cur = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(cur); rows.push(row); row = []; cur = ''; }
    else cur += c;
  }
  if (cur !== '' || row.length) { row.push(cur); rows.push(row); }
  return rows;
}
// 把原本「橫向格子」的試算表轉成工作清單
function csvToTasks(text) {
  const rows = parseCsv(text), ref = today();
  const hi = rows.findIndex(r => r.some(c => /^\s*\d{1,2}\s*\/\s*\d{1,2}\s*$/.test(c)) && r.some(c => /項目|項次/.test(c)));
  if (hi < 0) throw new Error('找不到日期欄（需有「項次／項目」與 12/7 這類日期的標題列）');
  const head = rows[hi], cols = [];
  let year = null, prevM = 0;
  head.forEach((c, ci) => {
    const m = String(c).trim().match(/^(\d{1,2})\s*\/\s*(\d{1,2})$/); if (!m) return;
    const mo = +m[1], da = +m[2];
    if (year == null) { const g = guessYear(mo, da, ref); year = g ? +g.slice(0, 4) : +ref.slice(0, 4); } else if (mo < prevM) year++;
    prevM = mo; const d = ymd(year, mo, da); if (validIso(d)) cols.push({ ci, d });
  });
  const ci = { cat: head.findIndex(c => /分類/.test(c)), title: head.findIndex(c => /項目/.test(c)) };
  const tasks = [], skipped = [], newCats = new Set(); const MARK = /^[●vV✓✔oOxX1★○◎]$/;
  rows.slice(hi + 1).forEach(r => {
    const marks = cols.filter(c => String(r[c.ci] ?? '').trim() !== '');
    if (marks.length && marks.every(c => /^[日一二三四五六]$/.test(String(r[c.ci]).trim())) && !String(r[ci.title] || '').trim()) return;   // 星期列
    if (!marks.length) { if (ci.title >= 0 && String(r[ci.title] || '').trim()) skipped.push(r[ci.title]); return; }
    const catName = ci.cat >= 0 ? String(r[ci.cat] || '').trim() : '', title = ci.title >= 0 ? String(r[ci.title] || '').trim() : '';
    const cat = catByName(catName); if (!cat && catName) newCats.add(catName);
    let run = null;
    const flush1 = () => { if (!run) return; tasks.push({ catName, cat: cat ? cat.id : null, title: title || catName || '（未命名）', start: run.s, end: run.e, time: run.time, note: run.note, owner: '', status: '待辦', series: '' }); run = null; };
    marks.forEach(mk => {
      const raw = String(r[mk.ci]).trim(), isMark = MARK.test(raw), tm = raw.match(/^\d{1,2}:\d{2}(?:-\d{1,2}:\d{2})?$/);
      if (run && diff(run.e, mk.d) === 1) { run.e = mk.d; }
      else { flush1(); run = { s: mk.d, e: mk.d, time: '', note: '' }; }
      if (tm) run.time = raw; else if (!isMark && !run.note) run.note = raw;
    });
    flush1();
  });
  return { tasks, skipped, newCats: [...newCats] };
}
let csvPending = null;
function bindIO() {
  $('#btnIO').addEventListener('click', () => { csvPending = null; $('#ioCsvPreview').innerHTML = ''; $('#ioCsvGo').hidden = true; $('#ioCsv').value = ''; $('#dlgIO').showModal(); });
  $('#ioCsv').addEventListener('change', async e => {
    const f = e.target.files[0]; if (!f) return;
    try {
      csvPending = csvToTasks(await f.text());
      const p = csvPending;
      $('#ioCsvPreview').innerHTML = `<div class="bp-row">找到 <b>${p.tasks.length}</b> 項工作${p.newCats.length ? `；新分類將自動建立：${esc(p.newCats.join('、'))}` : ''}${p.skipped.length ? `；有 ${p.skipped.length} 列只有項目名稱、沒有日期標記（略過）` : ''}</div>`
        + p.tasks.slice(0, 40).map(t => `<div class="bp-row"><span class="d">${esc(fmtRange(t))}</span><span class="pv">${esc(t.catName || '未分類')}</span><span>${esc(t.title)}</span></div>`).join('');
      $('#ioCsvGo').hidden = !p.tasks.length;
    } catch (err) { csvPending = null; $('#ioCsvGo').hidden = true; $('#ioCsvPreview').innerHTML = `<div class="bp-row bad">${esc(err.message)}</div>`; }
  });
  $('#ioCsvGo').addEventListener('click', () => {
    if (!csvPending) return;
    const palette = ['#0ea5e9', '#e11d48', '#65a30d', '#c026d3', '#f59e0b'];
    csvPending.newCats.forEach((n, i) => { if (!catByName(n)) data.cats.splice(Math.max(0, data.cats.length - 1), 0, { id: 'c' + uid().slice(0, 6), name: n, color: palette[i % palette.length], kw: [] }); });
    if (csvPending.newCats.length) changed([], { meta: true });
    const drafts = csvPending.tasks.map(t => ({ ...t, cat: (catByName(t.catName) || fallbackCat()).id }));
    $('#dlgIO').close(); addTasks(drafts, `已匯入 ${drafts.length} 項`); csvPending = null;
  });
  $('#ioCsvOut').addEventListener('click', exportCsv); $('#ioIcs').addEventListener('click', exportIcs);
  $('#ioJson').addEventListener('click', () => download(`工作計畫備份_${stampNow()}.json`, JSON.stringify({ app: 'leday-plan', exportedAt: new Date().toISOString(), ...data }, null, 1), 'application/json'));
  $('#ioJsonIn').addEventListener('change', async e => {
    const f = e.target.files[0]; e.target.value = ''; if (!f) return;
    try {
      const d = JSON.parse(await f.text());
      if (!d || !Array.isArray(d.tasks)) throw new Error('format');
      if (!confirm(`備份檔內有 ${d.tasks.length} 項工作。\n\n按「確定」＝與目前資料合併（相同項目以備份為準）。`)) return;
      const incoming = d.tasks.filter(t => validIso(t.start)).map(normTask), m = new Map(data.tasks.map(t => [t.id, t]));
      incoming.forEach(t => m.set(t.id, t)); data.tasks = [...m.values()];
      if (Array.isArray(d.cats) && d.cats.length && confirm('也要套用備份檔裡的分類、模板與休息日設定嗎？（取消＝保留現在的設定）')) {
        data.cats = d.cats; if (Array.isArray(d.templates)) data.templates = d.templates; if (Array.isArray(d.holidays)) data.holidays = d.holidays; changed([], { meta: true });
      }
      changed(incoming.map(t => t.id)); $('#dlgIO').close(); renderAll(); toast(`已匯入 ${incoming.length} 項`);
    } catch (err) { alert('這不是有效的備份檔。'); }
  });
}

/* ================= 設定 ================= */
function fillSettings() {
  $('#catEdit').innerHTML = data.cats.map((c, i) => `<div class="cat-row" data-i="${i}"><input type="color" value="${esc(c.color)}" aria-label="顏色"><input class="cn" value="${esc(c.name)}" aria-label="分類名稱"><input class="ck" value="${esc((c.kw || []).join('，'))}" placeholder="關鍵字，用逗號分隔" aria-label="關鍵字"><button type="button" class="link danger cdel" title="刪除">✕</button></div>`).join('');
  $('#holList').innerHTML = data.holidays.length ? [...data.holidays].sort().map(d => `<span class="chip" data-hol="${esc(d)}">${esc(md(d))}（${wdn(d)}）✕</span>`).join('') : '<span class="hint">沒有額外休息日</span>';
  $('#ghState').textContent = gh.on() ? `已連線到私人儲存庫 ${gh.cfg().repo}（檔案：plan.json）` : '尚未連線（資料只存在這台電腦的瀏覽器）';
}
function readCats() {
  return $$('#catEdit .cat-row').map(r => {
    const i = +r.dataset.i, old = data.cats[i] || {};
    return { id: old.id || 'c' + uid().slice(0, 6), name: $('.cn', r).value.trim(), color: $('input[type=color]', r).value, kw: $('.ck', r).value.split(/[,，、\s]+/).map(s => s.trim()).filter(Boolean) };
  });
}
function bindSettings() {
  $('#btnSettings').addEventListener('click', () => { fillSettings(); $('#dlgSettings').showModal(); });
  $('#catAdd').addEventListener('click', () => { data.cats = readCats(); data.cats.splice(data.cats.length - 1, 0, { id: 'c' + uid().slice(0, 6), name: '新分類', color: '#0ea5e9', kw: [] }); fillSettings(); });
  $('#catEdit').addEventListener('click', e => {
    const b = e.target.closest('.cdel'); if (!b) return;
    const cats = readCats(), i = +b.closest('.cat-row').dataset.i;
    if (cats.length <= 1) { toast('至少要保留一個分類'); return; }
    if (!confirm(`刪除分類「${cats[i].name}」？這個分類的工作會改歸「其他」。`)) return;
    data.cats = cats; const gone = data.cats.splice(i, 1)[0], fb = fallbackCat();
    const moved = data.tasks.filter(t => t.cat === gone.id); moved.forEach(t => { t.cat = fb.id; t.updatedAt = Date.now(); });
    changed(moved.map(t => t.id), { meta: true }); fillSettings(); renderAll();
  });
  $('#holList').addEventListener('click', e => { const c = e.target.closest('[data-hol]'); if (!c) return; data.holidays = data.holidays.filter(d => d !== c.dataset.hol); changed([], { meta: true }); fillSettings(); renderAll(); });
  $('#setSave').addEventListener('click', () => {
    const cats = readCats();
    if (cats.some(c => !c.name)) { toast('分類名稱不可空白'); return; }
    if (new Set(cats.map(c => c.name)).size !== cats.length) { toast('分類名稱不可重複'); return; }
    data.cats = cats; changed([], { meta: true }); $('#dlgSettings').close(); renderAll(); toast('設定已儲存');
  });
  $('#btnPull').addEventListener('click', async () => { if (!gh.on()) { toast('尚未連線雲端'); return; } await pull(); fillSettings(); });
}

/* ================= 事件與啟動 ================= */
function bindChrome() {
  $$('.tabs button').forEach(b => b.addEventListener('click', () => { UI.view = b.dataset.view; saveUI(); renderAll(); window.scrollTo({ top: 0 }); }));
  $('#navPrev').addEventListener('click', () => pageNav(-1)); $('#navNext').addEventListener('click', () => pageNav(1));
  $('#navToday').addEventListener('click', () => {
    if (UI.view === 'month') { UI.month = today().slice(0, 7); saveUI(); renderAll(); return; }
    G.extraA = G.extraB = 0; focusReq = today(); renderAll();
  });
  $$('#zoomSeg button').forEach(b => b.addEventListener('click', () => {
    const c = centerDate(); UI.zoom = b.dataset.zoom; G.extraA = G.extraB = 0; saveUI(); renderTools(); renderGantt({ center: c });
  }));
  $$('#rangeSeg button').forEach(b => b.addEventListener('click', () => {
    UI.range = b.dataset.range; G.extraA = G.extraB = 0;
    if (UI.range === 'all' && UI.zoom === 'day') { const l = ganttList(), R = calcRange(l); if (R.n > 120) UI.zoom = 'week'; }
    saveUI(); renderTools(); renderGantt({ focus: UI.range === 'all' ? undefined : today() });
    if (UI.range === 'all') scrollToDate(today(), 120);
  }));
  $('#groupSel').addEventListener('change', e => { UI.group = e.target.value; saveUI(); renderAll(); });
  $('#foldAll').addEventListener('click', () => { UI.collapsed = ganttRows(ganttList()).filter(r => r.type === 'group').map(r => r.key); saveUI(); renderAll(); });
  $('#unfoldAll').addEventListener('click', () => { UI.collapsed = []; saveUI(); renderAll(); });
  $('#fPast').addEventListener('change', e => { UI.past = e.target.checked; saveUI(); renderAll(); });
  $('#fKw').addEventListener('input', e => { F.kw = e.target.value; renderAll(); });
  $('#fStatus').addEventListener('change', e => { F.status = e.target.value; renderAll(); });
  $('#fOwner').addEventListener('change', e => { F.owner = e.target.value; renderAll(); });
  $('#catChips').addEventListener('click', e => { const c = e.target.closest('.chip'); if (!c) return; const id = c.dataset.cat; if (F.cats.has(id)) F.cats.delete(id); else F.cats.add(id); renderAll(); });
  $('#btnAdd').addEventListener('click', () => openEdit(null));
  $('#btnPrint').addEventListener('click', () => window.print());
  $('#btnGuide').addEventListener('click', () => { UI.guide = false; UI.view = 'home'; saveUI(); renderAll(); window.scrollTo({ top: 0 }); });
  $('#moreMenu').addEventListener('click', e => { if (e.target.closest('.menu button')) $('#moreMenu').open = false; });
  document.addEventListener('click', e => { if (!e.target.closest('#moreMenu')) $('#moreMenu').open = false; });
  $('#eSave').addEventListener('click', saveEdit);
  $('#dlgEdit').addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.tagName === 'INPUT' && !e.isComposing) { e.preventDefault(); saveEdit(); } });
  $('#eDel').addEventListener('click', () => { const t = taskById(editing); if (t && confirm(`確定刪除「${t.title}」？`)) deleteTasks([t.id]); });
  $('#eDelSeries').addEventListener('click', () => {
    const t = taskById(editing); if (!t) return; const ids = data.tasks.filter(x => x.series === t.series).map(x => x.id);
    if (confirm(`這是重複工作，共 ${ids.length} 項，要全部刪除嗎？`)) deleteTasks(ids);
  });
  $('#eDup').addEventListener('click', () => {
    const t = taskById(editing); if (!t) return;
    $('#dlgEdit').close(); addTasks([{ ...clone(t), start: addD(t.start, 7), end: addD(t.end, 7), status: '待辦', series: '', srcQuote: '', srcKind: '' }], '已複製到 7 天後');
  });
  window.addEventListener('beforeunload', e => { if (gh.on() && (P.up.size || P.del.size || P.meta)) { flush(); e.preventDefault(); e.returnValue = ''; } });
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && gh.on() && !P.up.size && !P.del.size && !P.meta) pull(true); });
  window.addEventListener('keydown', e => { if (e.key === '/' && !/INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName) && !document.querySelector('dialog[open]')) { e.preventDefault(); $('#qa').focus(); } });
  // 列印時把整條時間軸縮到一頁寬
  window.addEventListener('beforeprint', () => { const inner = $('#gantt .g-inner'); if (inner && UI.view === 'gantt') inner.style.zoom = Math.min(1, 1000 / inner.scrollWidth); });
  window.addEventListener('afterprint', () => { const inner = $('#gantt .g-inner'); if (inner) inner.style.zoom = ''; });
}

bindChrome(); bindView(); bindQuick(); bindBatch(); bindTpl(); bindQuotes(); bindIO(); bindSettings();
renderAll();
if (gh.on()) pull(true);
window.__plan = { parseLine, parseWhen, csvToTasks, G, UI, get data() { return data; } };   // 方便除錯與自動測試
})();
