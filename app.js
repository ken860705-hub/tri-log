/* ROAD TO KONA｜三鐵備賽紀錄 */
'use strict';

const SPORTS = {
  swim: { name: '游泳', short: '游', color: 'var(--swim)', hex: '#338ced' },
  bike: { name: '自行車', short: '騎', color: 'var(--bike)', hex: '#e76624' },
  run: { name: '跑步', short: '跑', color: 'var(--run)', hex: '#00a888' },
  strength: { name: '肌力', short: '肌', color: 'var(--strength)', hex: '#d28e05' },
  other: { name: '其他', short: '其', color: 'var(--other)', hex: '#7a7f88' },
  rest: { name: '休息', short: '休', color: '#3a3f47', hex: '#3a3f47' },
};
const MAIN4 = ['swim', 'bike', 'run', 'strength'];
const ZONE_HEX = ['#9dc8f7', '#6aabf1', '#338ced', '#2370cd', '#1757ac'];
const WD = ['日', '一', '二', '三', '四', '五', '六'];
const LS_BASE = 'trilog.baseHist', LS_SET = 'trilog.settings', LS_PLAN = 'trilog.manualPlan', LS_GH = 'trilog.github';

const S = { cfg: null, acts: [], plan: [], well: [], meta: {}, week: 0, logFilter: 'all', range: 12, charts: [] };
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/* ---------- 工具 ---------- */
const store = {
  get(k, d) { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} },
};
const todayStr = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Taipei' });
const addDays = (d, n) => { const t = new Date(d + 'T00:00:00Z'); t.setUTCDate(t.getUTCDate() + n); return t.toISOString().slice(0, 10); };
const diffDays = (a, b) => Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 86400e3);
const weekStart = d => { const w = new Date(d + 'T00:00:00Z').getUTCDay(); return addDays(d, -((w + 6) % 7)); };
const wday = d => WD[new Date(d + 'T00:00:00Z').getUTCDay()];
const md = d => `${+d.slice(5, 7)}/${+d.slice(8, 10)}`;
const toSec = s => { const [m, x] = String(s).split(':').map(Number); return m * 60 + (x || 0); };
const mmss = s => { s = Math.round(s); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
const dur = s => { if (s == null || !Number.isFinite(+s)) return '—'; if (s > 0 && s < 60) return `${Math.round(s)} 秒`; const t = Math.round(s / 60), h = Math.floor(t / 60), m = t % 60; return h ? `${h}時${String(m).padStart(2, '0')}分` : `${m}分`; }; // 不到 1 分鐘顯示秒數；沒有資料顯示 —
const distStr = a => !(+a.distance > 0) ? '—' : a.sport === 'swim' || a.distance < 1000 ? `${Math.round(a.distance).toLocaleString()} m` : `${km(a.distance)} km`; // 不到 1 公里用公尺
const hrs = s => (s / 3600).toFixed(1);
const km = m => (m / 1000).toFixed(m >= 10000 ? 0 : 1);

const CFG_DEF = { weightKg: 65, ftp: 200, cssPer100m: '2:00', runThresholdPace: '5:00', maxHr: 190, lthr: 170 };
function cfg() {
  const ok = o => Object.fromEntries(Object.entries(o || {}).filter(([, v]) => v !== '' && v != null && !(typeof v === 'number' && (!Number.isFinite(v) || v <= 0))));
  const own = { ...ok(S.cfg), ...ok(window.ACCT_STUDENT ? window.ACCT_SET || {} : store.get(LS_SET, {})) };
  const c = { ...CFG_DEF, races: [], ...own };
  if (!/^\d{1,2}:\d{2}$/.test(c.cssPer100m)) { c.cssPer100m = CFG_DEF.cssPer100m; delete own.cssPer100m; }
  if (!/^\d{1,2}:\d{2}$/.test(c.runThresholdPace)) { c.runThresholdPace = CFG_DEF.runThresholdPace; delete own.runThresholdPace; }
  c.css = toSec(c.cssPer100m); c.runT = toSec(c.runThresholdPace);
  c.unset = Object.keys(CFG_DEF).filter(k => !(k in own)); // 還沒填、正在用預設值的項目
  // 要提醒填的：只算有練的運動（只跑步的人不會一直被叫去填 FTP、CSS）；unset 本身照實保留，計算和「預設」標示照舊
  const sp = Array.isArray(c.sports) && c.sports.some(x => SPORT3.includes(x)) ? c.sports : SPORT3, rel = { ftp: 'bike', cssPer100m: 'swim', runThresholdPace: 'run' };
  c.need = c.unset.filter(k => !rel[k] || sp.includes(rel[k]));
  return c;
}
/* ---------- 使用者練哪些運動（跑步／自行車／游泳） ----------
   只決定畫面先給他看什麼：能力基準、區間、分析分頁、賽事選單。手錶同步進來的每一筆紀錄都照常保存、照常算 TSS 和體能，
   偶爾練一次沒勾的運動也一樣算進去，疲勞才不會少算。沒選過的（現有使用者）＝三項都有。 */
const SPORT3 = ['swim', 'bike', 'run'];
function mySports() { const s = cfg().sports, v = Array.isArray(s) ? SPORT3.filter(x => s.includes(x)) : []; return v.length ? v : SPORT3; }
const doSport = k => mySports().includes(k);
const allThree = () => mySports().length === 3;
const sportsChosen = () => Array.isArray(store.get(LS_SET, {}).sports);
function saveSports(list) { const v = SPORT3.filter(x => list.includes(x)); store.set(LS_SET, { ...store.get(LS_SET, {}), sports: v.length ? v : SPORT3 }); }
// 畫面上要列出的運動：有勾的，加上這段期間真的有紀錄的（例如只勾跑步、但上週騎了一次車，也要列出來）
const sportsShown = (list = S.acts) => MAIN4.filter(s => s === 'strength' || doSport(s) || list.some(a => a.sport === s));
/* 心率區間：儲備心率（Karvonen）＝安靜心率＋%×（最大心率−安靜心率） */
const HRR_PCT = [0.5, 0.6, 0.7, 0.8, 0.9, 1];
function restHrAt(d) {
  const c = cfg(); if (c.restHr) return { v: c.restHr, src: '自己設定' };
  const w = S.well.filter(x => x.rhr && x.date <= d && x.date > addDays(d, -7)).map(x => x.rhr);
  if (w.length) return { v: Math.round(w.reduce((a, b) => a + b, 0) / w.length), src: 'Garmin 7 天平均' };
  const any = [...S.well].filter(x => x.rhr).sort((a, b) => Math.abs(diffDays(a.date, d)) - Math.abs(diffDays(b.date, d)))[0];
  return any ? { v: any.rhr, src: 'Garmin' } : { v: 60, src: '預設' };
}
function hrBounds(d) { const mx = (d ? cfgAt(d) : cfg()).maxHr, r = restHrAt(d || todayStr()).v; return HRR_PCT.map(p => Math.round(r + p * (mx - r))); }
function zonesOf(a) { // 回傳 [Z1..Z5 秒數]；有 FIT 逐秒心率就用儲備心率重算，否則用 Garmin 手錶的區間
  const hh = S.an?.[a.id]?.hh;
  if (hh) { const b = hrBounds(a.date), z = [0, 0, 0, 0, 0]; for (const [h, s] of Object.entries(hh)) { const v = +h; if (v < b[0]) { z[0] += s; continue; } let i = b.findIndex((x, k) => k > 0 && v < x) - 1; if (i < 0) i = 4; z[Math.min(4, i)] += s; } return { z, hrr: true }; }
  return a.hrZones?.length ? { z: a.hrZones.slice(0, 5), hrr: false } : null;
}
function mainRace() { const c = cfg(), t = todayStr(), rs = c.races || []; return rs.find(r => r.main && r.date >= t) || rs.filter(r => r.date >= t).sort((a, b) => a.date.localeCompare(b.date))[0] || rs.find(r => r.main) || rs[0]; }
/* ---------- 賽事目標：三鐵、路跑、自行車、游泳都可以加 ---------- */
const RACE_TYPES = [['226', '三鐵 226（全程）', 'tri', ['3.8K', '180K', '42.2K']], ['113', '三鐵 113（半程）', 'tri', ['1.9K', '90K', '21.1K']], ['51', '三鐵 51.5（標準）', 'tri', ['1.5K', '40K', '10K']], ['25', '三鐵 25.75（短距離）', 'tri', ['750m', '20K', '5K']],
  ['42', '全程馬拉松', 'run', ['42.195K']], ['21', '半程馬拉松', 'run', ['21.0975K']], ['10', '10K 路跑', 'run', ['10K']], ['5', '5K 路跑', 'run', ['5K']], ['trail', '越野跑', 'run', null],
  ['bike', '自行車賽', 'bike', null], ['swim', '游泳／公開水域', 'swim', null], ['other', '其他', 'other', null]];
const raceType = r => RACE_TYPES.find(x => x[0] === r?.type) || (/113|70\.3/i.test(r?.name || '') ? RACE_TYPES[1] : /226|ironman|full/i.test(r?.name || '') ? RACE_TYPES[0] : /馬拉松|marathon/i.test(r?.name || '') ? (/半|half/i.test(r.name) ? RACE_TYPES[5] : RACE_TYPES[4]) : RACE_TYPES[11]);
const RACE_ICON = { tri: '鐵', run: '跑', bike: '騎', swim: '游', other: '賽' };
const canEditRaces = () => mode() !== 'coach' && !window.ACCT_STUDENT;
/* 賽事出現在課表（週曆、月曆、手機週清單）：資料來自「目標 → 賽事目標」 */
function racesOn(d) { return (cfg().races || []).filter(r => r.date === d); }
function raceItem(r) { return `<div class="item race-it" data-race-go="1"><div class="t"><span class="race-b">賽</span>${esc(r.name)}</div><div class="m">${raceType(r)[1]}${r.goal ? ` · 目標 ${esc(r.goal)}` : ''}</div></div>`; }
document.addEventListener('click', e => { if (e.target.closest('[data-race-go]')) { e.stopPropagation(); window.goSection ? window.goSection('goal') : document.querySelector('nav.bottom [data-tab="goal"]')?.click(); } }, true);
async function saveRaces(races) {
  races = races.sort((a, b) => a.date.localeCompare(b.date));
  if (ghCfg()) {
    try { S.cfg = await ghSaveJson('config.json', c => ({ ...c, races }), '更新賽事目標'); const l = store.get(LS_SET, {}); if (l.races) { delete l.races; store.set(LS_SET, l); } toast('已存到 GitHub'); }
    catch (e) { store.set(LS_SET, { ...store.get(LS_SET, {}), races }); toast(e.message + '，先存在這支手機'); }
  } else { store.set(LS_SET, { ...store.get(LS_SET, {}), races }); toast('已儲存'); }
  closeSheet(); renderAll();
}
function raceTypesFor(cur) { return RACE_TYPES.filter(t => t[0] === cur || t[2] === 'other' || (t[2] === 'tri' ? allThree() : doSport(t[2]))); }
function openRaceForm(i) {
  const list = [...(cfg().races || [])], r = i != null ? list[i] : null, types = raceTypesFor(r ? raceType(r)[0] : null), ty = r ? raceType(r)[0] : types[0][0];
  const ph = allThree() ? '例：Challenge Taiwan、台北馬拉松' : doSport('run') ? '例：台北馬拉松、渣打馬' : doSport('bike') ? '例：台灣自行車登山王' : '例：日月潭泳渡';
  openSheet(`<div class="grab"></div><h3>${r ? '編輯賽事' : '新增賽事'}</h3>
    <form class="form" id="raceForm">
      <label class="full">項目<select name="type">${types.map(([k, n]) => `<option value="${k}" ${k === ty ? 'selected' : ''}>${n}</option>`).join('')}</select></label>
      <label class="full">賽事名稱<input name="name" required value="${esc(r?.name || '')}" placeholder="${ph}"></label>
      <label>比賽日期<input type="date" name="date" required value="${r?.date || ''}"></label>
      <label>目標<input name="goal" value="${esc(r?.goal || '')}" placeholder="例：Sub-12、3:30、完賽"></label>
      <label class="full" style="flex-direction:row;align-items:center;gap:8px"><input type="checkbox" name="main" ${r?.main || !list.length ? 'checked' : ''} style="width:auto">設為主要賽事（首頁倒數、備賽進程用這場）</label>
    </form>
    <div class="row-btns"><button class="btn" id="raceSave">儲存</button>${r ? '<button class="btn danger" id="raceDel">刪除</button>' : ''}<button class="btn ghost" data-close>取消</button></div>`);
  $('#raceSave').onclick = () => {
    const f = $('#raceForm'); if (!f.reportValidity()) return;
    const d = Object.fromEntries(new FormData(f)), item = { name: d.name.trim(), type: d.type, date: d.date, goal: d.goal.trim(), main: !!d.main };
    let next = i != null ? list.map((x, k) => k === i ? item : x) : [...list, item];
    if (item.main) next = next.map(x => x === item ? x : { ...x, main: false });
    saveRaces(next);
  };
  if (r) $('#raceDel').onclick = e => { const b = e.target; if (!b.dataset.sure) { b.dataset.sure = 1; b.textContent = '確定刪除？'; return; } saveRaces(list.filter((_, k) => k !== i)); };
}

function paceOf(a) {
  if (!a.distance || !a.moving || badDistance(a)) return null;
  if (a.sport === 'swim') return a.moving / a.distance * 100; // 秒/100m
  if (a.sport === 'run') return a.moving / a.distance * 1000; // 秒/km
  return null;
}
function summary(a) {
  const p = paceOf(a), bits = [];
  if (a.distance) bits.push(distStr(a) + (badDistance(a) ? '（距離異常）' : ''));
  bits.push(dur(a.moving));
  if (a.sport === 'run' && p) bits.push(`${mmss(p)}/km`);
  if (a.sport === 'swim' && p) bits.push(`${mmss(p)}/100m`);
  if (a.sport === 'bike' && okField(a, 'power')) { if (a.avgW) bits.push(`AVG ${a.avgW} W`); if (a.np) bits.push(`NP ${a.np} W`); }
  const hr = avgHrShow(a); if (hr) bits.push(`♥ ${hr.v}`);
  return bits.join(' · ');
}

/* 同一趟訓練被 Garmin、Strava、CT 訓練室重複上傳時，合併成一筆 */
const tsMs = a => Date.parse(a.start + 'Z');
function dedupe(list) {
  const sorted = [...list].sort((a, b) => a.start.localeCompare(b.start)), out = [];
  const named = x => /ctyeh|CT 訓練室|CT訓練室/.test(x.desc || '') || !/^(晨間|午間|下午|傍晚|晚間|夜間|Morning|Afternoon|Evening|Lunch|Night)/i.test(x.name || '');
  for (const a of sorted) {
    const twin = out.find(b => b.sport === a.sport && b.date === a.date && Math.abs(tsMs(a) - tsMs(b)) < 20 * 60e3 &&
      Math.abs(a.moving - b.moving) < Math.max(a.moving, b.moving) * 0.25);
    if (!twin) { out.push({ ...a, ids: [a.id] }); continue; }
    const name = named(a) && !named(twin) ? a.name : twin.name;
    for (const k of Object.keys(a)) if (twin[k] == null || twin[k] === '') twin[k] = a[k];
    if (a.src === 'garmin') for (const k of ['avgHr', 'maxHr', 'avgW', 'np', 'hrZones', 'load', 'aeTE', 'anTE']) if (a[k] != null) twin[k] = a[k];
    twin.name = name; twin.desc = twin.desc || a.desc; twin.ids.push(a.id); twin.dup = true;
    twin.moving = Math.max(twin.moving, a.moving); twin.distance = Math.max(twin.distance || 0, a.distance || 0);
  }
  return out.sort((a, b) => b.start.localeCompare(a.start));
}

/* 訓練壓力分數（TSS）：規則在 core.js 的 intensity()，每個運動只用自己的閾值；距離是否可信看 core.js 的 dq() */
function badDistance(a) { return !!dq(a).bad.distance; }
function tss(a) { return intensity(a).tss; }

/* 體能（CTL）、疲勞（ATL）、狀態（TSB） */
function fitness() {
  if (!S.acts.length) return [];
  const daily = {};
  for (const a of S.acts) daily[a.date] = (daily[a.date] || 0) + tss(a);
  const start = S.acts.map(a => a.date).sort()[0], end = todayStr();
  return pmcRun(daily, start, end); // core.js：全站同一套 CTL／ATL／TSB
}

/* 課表與實際訓練配對 */
function allPlan() { if (mode() === 'coach' || window.ACCT_STUDENT) return [...S.plan]; if (window.ACCT_BETA && store.get('trilog.migrated', false)) return store.get(LS_PLAN, []).map(x => ({ ...x, src: 'local' })); const loc = store.get(LS_PLAN, []), ids = new Set(loc.map(x => x.id)); return [...S.plan.filter(p => !ids.has(p.id)), ...loc.map(x => ({ ...x, src: 'local' }))]; }
function dayView(d) {
  const plans = allPlan().filter(p => p.date === d).sort((a, b) => (a.time || '99').localeCompare(b.time || '99'));
  const acts = S.acts.filter(a => a.date === d).sort((a, b) => a.start.localeCompare(b.start));
  const used = new Set(), t = todayStr();
  const rows = plans.map(p => {
    let m = null;
    if (p.sport !== 'rest') {
      const ok = [p.sport, ...(p.alt || [])];
      m = acts.find(a => !used.has(a.id) && ok.includes(a.sport)) || (p.sport === 'other' ? acts.find(a => !used.has(a.id)) : null);
      if (m) used.add(m.id);
    }
    const st = p.sport === 'rest' ? 'rest' : m ? 'done' : d < t ? 'miss' : d === t ? 'today' : 'up';
    return { p, a: m, st };
  });
  const extra = acts.filter(a => !used.has(a.id));
  return { rows, extra };
}
const CHIP = { done: ['done', '✓ 完成'], miss: ['miss', '✕ 未完成'], today: ['today', '今天'], up: ['', '待訓練'], rest: ['', '休息日'] };

/* ---------- 載入 ---------- */
function applyData(cfg, acts, plan, meta, well, ext = {}) {
  S.cfg = cfg || {}; S.plan = plan || []; S.meta = meta || {}; S.well = well || [];
  S.an = ext.an || {}; S.base = [...(ext.base || []), ...(window.ACCT_STUDENT ? [] : store.get(LS_BASE, []))];
  // 別人複製這份網站、還沒第一次同步前，不顯示原主人的數據
  const owner = location.hostname.endsWith('github.io') ? location.hostname.split('.')[0].toLowerCase() : null;
  S.copied = !S.meta.browser && !!(owner && S.meta.repo && S.meta.repo.split('/')[0].toLowerCase() !== owner);
  if (S.copied) { acts = []; S.plan = []; S.well = []; S.an = {}; S.base = []; }
  S.acts = dedupe((acts || []).map(fixTime)); // 沒有移動時間的紀錄改用經過時間（core.js）
  document.querySelector('.brand').textContent = S.cfg.siteTitle || 'TRI LOG';
  document.title = `${S.cfg.siteTitle || 'TRI LOG'}｜訓練紀錄`;
  const f = t => t ? new Date(t).toLocaleString('zh-TW', { timeZone: 'Asia/Taipei', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false }) : '尚未同步';
  const last = [S.meta.garminSyncedAt, S.meta.stravaSyncedAt].filter(Boolean).sort().pop();
  S.statusText = mode() === 'coach' ? `教練模式 · ${S.cfg.athlete || '學生'}的數據${last ? `（${f(last)} 更新）` : ''}` : S.copied ? '尚未設定' : S.meta.browser ? (!gKey() && !gLinked() && fileSrc() ? '手錶檔案 · 點 ↻ 上傳新的訓練' : S.meta.garminSyncedAt ? `我的 Garmin 更新：${f(S.meta.garminSyncedAt)}` : '我的 Garmin：尚未同步') : S.meta.sample ? '示範數據' : `${S.meta.garminSyncedAt ? 'Garmin' : 'Strava'} 更新：${f(last)}`;
  if (!S.syncing) $('#syncInfo').textContent = S.statusText;
  renderAll();
  document.body.classList.add('booted');
}
async function load() {
  if (window.ACCT_STUDENT) return; // 教練正在看學生：不要用自己的資料蓋掉
  if (ghCfg()) return loadFromGitHub();
  if (gKey() || gLinked() || fileSrc()) {
    const bust = '?t=' + Date.now(), j = async (u, d) => { try { const r = await fetch(u + bust); return r.ok ? await r.json() : d; } catch { return d; } };
    const [c0, ra, rp, rm, rw, an, base] = await Promise.all([j('config.json', {}), j('data/activities.json', []), j('data/plan.json', []), j('data/meta.json', {}), j('data/wellness.json', []), j('data/analysis.json', {}), j('data/baselines.json', [])]);
    S.baseCfg = c0; S.repo = { acts: ra, plan: rp, meta: rm, well: rw, an, base };
    applyBrowserData();
    const d = store.get(LS_GDATA, null);
    if (gKey() && (!d || !d.syncedAt || d.v !== BROWSER_V || Date.now() - Date.parse(d.syncedAt) > 3600e3)) browserSync(!d || d.v !== BROWSER_V);
    return;
  }
  const bust = '?t=' + Date.now();
  const j = async (u, d) => { try { const r = await fetch(u + bust); return r.ok ? await r.json() : d; } catch { return d; } };
  if (window.ACCT_BETA) { const c = await j('config.json', {}); S.baseCfg = c; return applyData({ siteTitle: c.siteTitle, proxyUrl: c.proxyUrl, races: [] }, [], [], { browser: true }, [], {}); } // 帳號版：還沒貼金鑰前不顯示網站主人的數據
  const [cfg, acts, plan, meta, well, an, base] = await Promise.all([j('config.json', {}), j('data/activities.json', []), j('data/plan.json', []), j('data/meta.json', {}), j('data/wellness.json', []), j('data/analysis.json', {}), j('data/baselines.json', [])]);
  applyData(cfg, acts, plan, meta, well, { an, base });
}
function renderAll() {
  renderWelcome();
  renderHome(); renderPlan(); renderLog(); renderGoal(); if ($('#tab-stats').classList.contains('active')) renderStats(); }

/* ---------- 天氣預報（Open-Meteo，免費、不需金鑰） ---------- */
const LS_WXLOC = 'trilog.wxLoc', LS_WX = 'trilog.wx';
const WX_CITIES = [['台北', 25.033, 121.565], ['新北', 25.012, 121.466], ['基隆', 25.128, 121.739], ['桃園', 24.994, 121.301], ['新竹', 24.804, 120.968], ['苗栗', 24.560, 120.821], ['台中', 24.148, 120.674], ['彰化', 24.081, 120.539], ['南投', 23.910, 120.684], ['雲林', 23.709, 120.431], ['嘉義', 23.480, 120.449], ['台南', 22.999, 120.227], ['高雄', 22.627, 120.301], ['屏東', 22.672, 120.488], ['宜蘭', 24.757, 121.753], ['花蓮', 23.977, 121.604], ['台東', 22.756, 121.150]];
function wxLoc() { return store.get(LS_WXLOC, null) || S.cfg?.weather || { name: '台北', lat: 25.033, lon: 121.565 }; }
function wxInfo(c) {
  if (c === 0) return ['☀️', '晴'];
  if (c === 1) return ['🌤️', '晴時多雲'];
  if (c === 2) return ['⛅', '多雲'];
  if (c === 3) return ['☁️', '陰'];
  if (c === 45 || c === 48) return ['🌫️', '霧'];
  if (c >= 51 && c <= 57) return ['🌦️', '毛毛雨'];
  if (c === 65 || c === 67 || c === 82) return ['🌧️', '大雨'];
  if (c >= 61 && c <= 67) return ['🌧️', '雨'];
  if (c >= 80 && c <= 82) return ['🌦️', '陣雨'];
  if (c >= 95) return ['⛈️', '雷雨'];
  if (c >= 71 && c <= 77 || c === 85 || c === 86) return ['❄️', '雪'];
  return ['🌡️', '–'];
}
async function loadWeather(force) {
  const loc = wxLoc(), key = `${loc.lat},${loc.lon}`, old = store.get(LS_WX, null);
  if (!force && old && old.key === key && Date.now() - old.at < 3 * 3600e3) { S.wx = old; return; }
  try {
    const q = new URLSearchParams({ latitude: loc.lat, longitude: loc.lon, timezone: 'Asia/Taipei', forecast_days: 14,
      daily: 'weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,precipitation_sum,wind_speed_10m_max,uv_index_max',
      hourly: 'temperature_2m,apparent_temperature,precipitation_probability,precipitation,weather_code,wind_speed_10m' });
    const r = await fetch('https://api.open-meteo.com/v1/forecast?' + q);
    if (!r.ok) throw new Error(r.status);
    const j = await r.json(), D = j.daily, H = j.hourly, days = {};
    D.time.forEach((d, i) => days[d] = { code: D.weather_code[i], hi: D.temperature_2m_max[i], lo: D.temperature_2m_min[i], rain: D.precipitation_probability_max[i], mm: D.precipitation_sum[i], wind: D.wind_speed_10m_max[i], uv: D.uv_index_max[i], hours: [] });
    H.time.forEach((t, i) => { const d = t.slice(0, 10), h = +t.slice(11, 13); if (days[d]) days[d].hours.push({ h, t: H.temperature_2m[i], feel: H.apparent_temperature[i], rain: H.precipitation_probability[i], mm: H.precipitation[i], code: H.weather_code[i], wind: H.wind_speed_10m[i] }); });
    for (const d of Object.values(days)) { // 早上 5–9 點（平常練習的時段）
      const m = d.hours.filter(x => x.h >= 5 && x.h <= 9);
      if (m.length) d.am = { t: Math.round(m.reduce((a, x) => a + x.t, 0) / m.length), rain: Math.max(...m.map(x => x.rain ?? 0)), wind: Math.round(Math.max(...m.map(x => x.wind ?? 0))) };
    }
    S.wx = { key, at: Date.now(), name: loc.name, days };
    store.set(LS_WX, S.wx);
  } catch { S.wx = old && old.key === key ? old : null; }
}
/* 這堂課在不在戶外：自行車要明確標「室外騎」才算戶外；跑步除非寫跑步機；游泳只有開放水域；肌力都在室內 */
function planOutdoor(p) {
  const t = `${p.title || ''} ${p.note || ''}`;
  if (p.sport === 'bike') return !!p.outdoor || /戶外|室外|外騎|路線|公路|爬坡/.test(t) && !/室內|訓練台|飛輪|trainer|zwift/i.test(t);
  if (p.sport === 'run') return !/跑步機|室內|treadmill/i.test(t);
  if (p.sport === 'swim') return /開放水域|公開水域|海泳|湖泳|open ?water/i.test(t);
  return false;
}
/* 天氣提醒：只看「還沒練、在戶外」的課，提醒內容依運動分開寫；已完成或室內的課不提醒
   rows：dayView(d).rows（含配對到的活動）。沒有傳 rows（沒有課表的日子）就給一般提醒 */
function wxTips(w, sports = [], plans = [], rows = null) {
  if (!w) return [];
  const pending = rows ? rows.filter(r => !r.a && r.st !== 'rest' && r.p.sport !== 'rest').map(r => r.p) : plans;
  if (rows && rows.length && !pending.length) return []; // 這天的課都練完了
  const out = pending.filter(planOutdoor), has = k => out.some(p => p.sport === k);
  if (pending.length && !out.length) return []; // 剩下的課都在室內
  const general = !pending.length; // 沒有課表：一般提醒
  const timed = out.filter(p => /^\d{1,2}:\d{2}/.test(p.time || ''));
  let h1 = 5, h2 = 9, label = '早上 5–9 點';
  if (timed.length) { h1 = Math.min(...timed.map(p => +p.time.slice(0, 2))); h2 = Math.max(...timed.map(p => +p.time.slice(0, 2) + Math.ceil((p.mins || 60) / 60))); label = `課表時段 ${h1}–${h2} 點`; }
  const H = (w.hours || []).filter(x => x.h >= h1 && x.h <= h2);
  const rain = H.length ? Math.max(...H.map(x => x.rain ?? 0)) : w.rain, temp = H.length ? Math.round(H.reduce((a, x) => a + x.t, 0) / H.length) : null;
  const tips = [], what = general ? '' : has('bike') && has('run') ? '騎車和跑步' : has('bike') ? '騎車' : has('run') ? '跑步' : '開放水域游泳';
  if (rain >= 60) tips.push(['bad', `${label}降雨機率 ${rain}%（全天最高 ${w.rain}%）${has('bike') ? '，戶外騎車可以改室內訓練台' : ''}${has('run') ? '，跑步注意路面濕滑' : ''}${has('swim') ? '，下雨打雷不要下水' : ''}`]);
  else if (rain >= 30) tips.push(['warn', `${label}可能有雨（${rain}%，全天最高 ${w.rain}%）${has('bike') || has('run') ? '，帶件防風外套' : ''}`]);
  if ((temp ?? w.lo) <= 12) tips.push(['warn', `${label}約 ${temp ?? Math.round(w.lo)}°，偏冷${has('bike') ? '，騎車加袖套、手套' : ''}${has('run') ? '，跑步熱身拉長' : ''}${has('swim') ? '，開放水域穿防寒衣' : ''}`]);
  if (w.wind >= 35) tips.push(['warn', `陣風可達 ${Math.round(w.wind)} km/h${has('bike') ? '，騎車注意側風' : ''}${has('run') ? '，跑步逆風配速看心率就好' : ''}${has('swim') ? '，開放水域浪會比較大' : ''}`]);
  if (w.uv >= 8) tips.push(['warn', `紫外線很強（${Math.round(w.uv)}）${what ? `，${what}記得防曬` : '，記得防曬'}`]);
  if (w.hi >= 32) tips.push(['warn', `高溫 ${Math.round(w.hi)}°${what ? `，${what}盡量早點出發` : ''}，多補水和電解質`]);
  return tips;
}
function wxMini(d) {
  const w = S.wx?.days?.[d]; if (!w) return '';
  const [ic] = wxInfo(w.code);
  return `<button class="wx-mini" data-wx="${d}">${ic} ${Math.round(w.lo)}–${Math.round(w.hi)}°${w.rain >= 30 ? ` <b class="${w.rain >= 60 ? 'r2' : 'r1'}">☂ ${w.rain}%</b>` : ''}</button>`;
}
function weatherCard() {
  const loc = wxLoc(), t = todayStr();
  if (!S.wx) return `<div class="card"><h2>天氣 <small><button class="link" id="wxLoc">📍 ${esc(loc.name)}</button></small></h2><div class="empty">天氣暫時讀不到，稍後再試。</div></div>`;
  const days = Object.keys(S.wx.days).filter(d => d >= t).slice(0, 7);
  const strip = days.map(d => {
    const w = S.wx.days[d], [ic, tx] = wxInfo(w.code);
    return `<button class="wx-day${d === t ? ' on' : ''}" data-wx="${d}"><span class="wd">${d === t ? '今天' : wday(d)}</span><span class="dt">${md(d)}</span><span class="ic" title="${tx}">${ic}</span>
      <span class="hi">${Math.round(w.hi)}°</span><span class="lo">${Math.round(w.lo)}°</span><span class="rp ${w.rain >= 60 ? 'r2' : w.rain >= 30 ? 'r1' : ''}">☂${w.rain ?? 0}%</span></button>`;
  }).join('');
  const bad = days.filter(d => (S.wx.days[d].am?.rain ?? S.wx.days[d].rain) >= 60);
  const note = bad.length ? `<div class="state" style="margin-top:12px"><span style="color:var(--warn)">●</span> ${bad.map(d => `${wday(d)}`).join('、')} 早上很可能下雨，戶外課可以考慮改室內或換天。</div>` : `<div class="state" style="margin-top:12px"><span style="color:var(--good)">●</span> 未來 7 天早上大多不太會下雨，適合戶外訓練。</div>`;
  // 七天預報預設收起來，只留一行今天的摘要；展開的狀態記在這支手機
  const w0 = S.wx.days[t], open = store.get('trilog.wxOpen', false);
  return `<div class="card wx-card"><details class="wx-det"${open ? ' open' : ''}><summary><span class="wx-sum-t">天氣</span><span class="wx-sum-d">${w0 ? `今天 ${wxInfo(w0.code)[0]} ${Math.round(w0.lo)}–${Math.round(w0.hi)}° ☂${w0.rain ?? 0}%` : ''}</span><span class="wx-sum-m">未來 7 天 ▾</span></summary>
    <div style="margin-top:8px"><button class="link" id="wxLoc">📍 ${esc(S.wx.name || loc.name)} ▾</button></div>
    <div class="wx-strip">${strip}</div>${note}<p class="small muted" style="margin:8px 0 0">點一天看早上 5–9 點的細節。資料：Open-Meteo</p></details></div>`;
}
function openWeatherDay(d) {
  const w = S.wx?.days?.[d]; if (!w) return;
  const [ic, tx] = wxInfo(w.code), sports = dayView(d).rows.flatMap(x => [x.p.sport, ...(x.p.alt || [])]);
  const hrs = w.hours.filter(x => x.h >= 5 && x.h <= 20 && x.h % 1 === 0);
  const tips = wxTips(w, sports, [], dayView(d).rows);
  openSheet(`<h3>${ic} ${md(d)}（${wday(d)}）${tx}</h3>
    <div class="tiles"><div class="tile"><div class="k">氣溫</div><div class="v">${Math.round(w.lo)}–${Math.round(w.hi)}<small>°C</small></div></div>
      <div class="tile"><div class="k">全天最高降雨</div><div class="v">${w.rain ?? 0}<small>%</small></div><div class="h muted">${w.mm ? `雨量 ${w.mm.toFixed(1)} mm` : '幾乎沒雨'}</div></div>
      <div class="tile"><div class="k">最大風速</div><div class="v">${Math.round(w.wind)}<small>km/h</small></div></div></div>
    ${tips.length ? `<div style="margin-top:12px">${tips.map(([c, x]) => `<div class="state" style="margin-top:6px"><span style="color:var(--${c})">●</span> ${x}</div>`).join('')}</div>` : '<div class="state" style="margin-top:12px"><span style="color:var(--good)">●</span> 天氣不錯，照課表練就好。</div>'}
    <div class="wx-hours">${hrs.map(x => `<div class="${x.h >= 5 && x.h <= 9 ? 'am' : ''}"><span>${x.h}點</span><span>${wxInfo(x.code)[0]}</span><b>${Math.round(x.t)}°</b><span class="${x.rain >= 60 ? 'r2' : x.rain >= 30 ? 'r1' : 'muted'}">${x.rain ?? 0}%</span></div>`).join('')}</div>
    <p class="small muted" style="line-height:1.6">標橘色的是早上 5–9 點。預報越遠越不準，排課以 3 天內的預報最可靠。</p>
    <div class="row-btns"><button class="btn ghost" data-close>關閉</button></div>`);
}
function openWeatherLoc() {
  const cur = wxLoc();
  openSheet(`<h3>天氣地點</h3><p class="small muted" style="line-height:1.6">選你平常訓練的地方。比賽前也可以先換成比賽地點看看。</p>
    <div class="wx-cities"><button class="btn ghost" id="wxGeo">📍 用我現在的位置</button>${WX_CITIES.map(([n, la, lo]) => `<button class="chip-btn${cur.name === n ? ' on' : ''}" data-city="${n}" data-la="${la}" data-lo="${lo}">${n}</button>`).join('')}</div>
    <div class="row-btns"><button class="btn ghost" data-close>關閉</button></div>`);
  const pick = async loc => {
    store.set(LS_WXLOC, loc); closeSheet(); toast(`天氣地點：${loc.name}`);
    if (ghCfg()) { try { S.cfg = await ghSaveJson('config.json', c => ({ ...c, weather: loc }), '更新天氣地點'); } catch {} }
    await loadWeather(true); renderAll();
  };
  $('#sheet').querySelectorAll('[data-city]').forEach(b => b.onclick = () => pick({ name: b.dataset.city, lat: +b.dataset.la, lon: +b.dataset.lo }));
  $('#wxGeo').onclick = () => {
    if (!navigator.geolocation) return toast('這個瀏覽器不能取得位置');
    navigator.geolocation.getCurrentPosition(p => pick({ name: '我的位置', lat: +p.coords.latitude.toFixed(3), lon: +p.coords.longitude.toFixed(3) }), () => toast('沒有取得位置權限，請改選城市'), { timeout: 10000 });
  };
}
/* ---------- 共用元件 ---------- */
function dot(sport) { const s = SPORTS[sport] || SPORTS.other; return `<div class="dot" style="background:${s.color}">${s.short}</div>`; }
/* 今日課表的一堂：標題＋狀態、項目與場地、預計／實際／時間達成率、主要數據、間歇組數 */
function woStats(p, a) {
  const w = p.wo; if (!w || !a || w.z || p.sport === 'swim') return null;
  const act = woActual(p.sport, a), R = woSets(p.sport, w, a, act), n = Math.max(1, +w.sets || 1); if (!R.sets.length || n < 2) return null;
  const c = cfgAt(a.date), J = R.sets.map(x => woJudge(x, w, +w.work)), av = R.sets.reduce((x, y) => x + y.avg, 0) / R.sets.length;
  const f = x => p.sport === 'bike' ? `${Math.round(x * c.ftp / 100)} W` : `${mmss(c.runT * 100 / x)}/km`;
  return { n, found: R.sets.length, done: J.filter(x => x.full).length, ok: J.filter(x => x.ok).length, src: R.src, tgt: w.lo ? woTarget(p.sport, w, c) : '', avg: f(av) };
}
const woTarget = (sport, w, c) => sport === 'bike' ? `${Math.round(c.ftp * w.lo / 100)}–${Math.round(c.ftp * (w.hi || w.lo) / 100)} W` : `${mmss(c.runT * 100 / w.lo)}–${mmss(c.runT * 100 / (w.hi || w.lo))}/km`;
function todayRow({ p, a, st }) {
  const [cls, txt] = CHIP[st], sp = SPORTS[p.sport] || SPORTS.other;
  const place = p.sport === 'bike' ? (planOutdoor(p) ? '室外' : '室內訓練台') : p.sport === 'run' ? (planOutdoor(p) ? '戶外' : '跑步機') : p.sport === 'swim' ? (planOutdoor(p) ? '開放水域' : '泳池') : '';
  const g = rows => `<div class="td-g">${rows.filter(x => x[1] != null && x[1] !== '').map(([k, v]) => `<div><span>${k}</span><b>${v}</b></div>`).join('')}</div>`;
  const pm = +p.mins || 0, am = a ? a.moving / 60 : 0, I = a ? intensity(a) : null, ws = woStats(p, a);
  let body = g([['預計', pm ? `${pm} 分` : '—'], ['實際', a ? dur(a.moving) : '還沒練'], ['時間達成率', a && pm ? `${Math.round(am / pm * 100)}%` : null], [a ? null : '預估 TSS', a ? null : Math.round(planTss(p)) || null]]);
  if (a) body += g([['距離', +a.distance > 0 ? distStr(a) : null], ['平均配速', paceOf(a) ? `${mmss(paceOf(a))}${a.sport === 'swim' ? '/100m' : '/km'}` : null], ['平均功率', a.sport === 'bike' && a.avgW && okField(a, 'power') ? `${a.avgW} W` : null], ['NP', a.sport === 'bike' && a.np && okField(a, 'power') ? `${a.np} W` : null], ['心率', a.avgHr ? `${a.avgHr} bpm` : null], ['TSS', dq(a).skip ? '—' : Math.round(I.tss)]]);
  if (ws) body += g([['目標組數', `${ws.n} 組`], ['辨識', `${ws.found} 組`], ['完成', `${ws.done} 組`], ['達標', `${ws.ok} 組`], ['目標', ws.tgt], ['主課平均', ws.avg]]) + (ws.src === 'curve' ? '<div class="td-note">組數由功率曲線自動辨識（沒有可用的分圈），點進去可以看每一組的範圍</div>' : '');
  return `<div class="item td-row" data-plan="${esc(p.id)}" data-act="${a ? a.id : ''}">${dot(p.sport)}
    <div class="main"><div class="td-h"><b>${esc(p.title)}</b><span class="chip ${cls}">${txt}</span></div>
    <div class="td-sub">${[sp.name, place, p.time].filter(Boolean).join('｜')}</div>${p.sport === 'rest' ? '' : body}</div></div>`;
}
function planRow({ p, a, st }) {
  const [cls, txt] = CHIP[st];
  const meta = [p.time, p.mins ? `${p.mins} 分` : '', a ? summary(a) : ''].filter(Boolean).join(' · ');
  return `<div class="item" data-plan="${esc(p.id)}" data-act="${a ? a.id : ''}">${dot(p.sport)}
    <div class="main"><div class="t">${esc(p.title)}</div><div class="m">${esc(meta) || SPORTS[p.sport]?.name || ''}</div></div>
    <span class="chip ${cls}">${txt}</span></div>`;
}
function actRow(a, chip = '') {
  return `<div class="item" data-act="${a.id}">${dot(a.sport)}
    <div class="main"><div class="t">${esc(a.name)}${dqFlagged(a) ? ' <span class="chip dq" title="有欄位資料異常，沒有算進統計">資料異常</span>' : ''}</div><div class="m">${md(a.date)}（${wday(a.date)}）· ${esc(summary(a))}${(() => { const t = dq(a).skip ? 0 : Math.round(tss(a)); return t ? ` · <span class="tss">TSS ${t}</span>` : ''; })()}</div></div>${feelChip(a)}${chip}</div>`;
}
function sampleBanner() {
  if (window.ACCT_BETA || window.ACCT_STUDENT) return ''; // 帳號版不會顯示別人的資料；教練看學生時也不顯示
  if (mode() === 'visitor' && !S.meta.sample && !S.copied) return `<div class="banner">這是網站主人的訓練紀錄。想看<b>你自己的</b>？開啟 Garmin 直接同步就可以。<div style="margin-top:8px"><button class="btn" id="ghSet">用我的 Garmin</button></div></div>`;
  if (S.copied || (S.meta.sample && !ghCfg())) return `<div class="banner">${S.copied ? '歡迎使用！' : '目前顯示的是<b>示範數據</b>。'}設定好 GitHub 和 Garmin 直接同步，按一下同步，就會換成你自己的紀錄。<div style="margin-top:8px"><button class="btn" id="ghSet">開始設定</button></div></div>`;
  return S.meta.sample ? `<div class="banner">目前顯示的是<b>示範數據</b>。照著設定教學接上 Garmin 後，就會換成你自己的紀錄。</div>` : '';
}

/* ---------- 恢復數據（Garmin） ---------- */
const HRV_ST = { BALANCED: ['平衡', 'var(--good)'], UNBALANCED: ['不平衡', 'var(--warn)'], LOW: ['偏低', 'var(--bad)'], POOR: ['差', 'var(--bad)'], NONE: ['基準建立中', 'var(--text-secondary)'] };
function hm(sec) { if (sec == null) return '–'; const t = Math.round(sec / 60); return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`; }
/* 睡眠「多久」用「5 小時 36 分」，不用 5:36，免得看起來像起床時間 */
function hmLen(sec, tile = true) { if (sec == null) return '–'; const t = Math.round(sec / 60), h = Math.floor(t / 60), m = t % 60, u = x => tile ? `<small class="u">${x}</small>` : x; return h ? `<span class="nw">${h}${u('時')}</span><span class="nw">${String(m).padStart(2, '0')}${u('分')}</span>` : `<span class="nw">${m}${u('分')}</span>`; } // 和訓練時間「2時48分」同一種寫法
function hmDiff(sec) { const t = Math.round(Math.abs(sec) / 60), h = Math.floor(t / 60), m = t % 60; return h ? `${h} 小時 ${m} 分` : `${m} 分`; }
function avgOf(list, k) { const v = list.map(w => w[k]).filter(x => typeof x === 'number'); return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null; }
function recoveryCard() {
  const w = [...S.well].sort((a, b) => b.date.localeCompare(a.date));
  const d = w[0];
  if (!d) return '';
  const prev = w.slice(1, 8), rhrAvg = avgOf(prev, 'rhr'), sleepAvg = avgOf(prev, 'sleepS');
  const flags = [];
  const hrvDrop = d.hrv != null && d.hrvWeek ? Math.round((1 - d.hrv / d.hrvWeek) * 100) : null;
  if (d.hrv != null && ((d.hrvLow != null && d.hrv < d.hrvLow) || (hrvDrop != null && hrvDrop >= 10))) flags.push(hrvDrop != null && hrvDrop > 0 ? `昨晚 HRV 比 7 天平均低 ${hrvDrop}%${d.hrvLow != null && d.hrv < d.hrvLow ? '，也低於你的平衡範圍' : ''}` : 'HRV 低於你的平衡範圍');
  else if (['UNBALANCED', 'LOW', 'POOR'].includes(d.hrvStatus)) flags.push(`HRV 狀態${(HRV_ST[d.hrvStatus] || [''])[0]}`);
  if (d.sleepS != null && d.sleepS < 6 * 3600) flags.push('睡不到 6 小時');
  if (d.rhr != null && rhrAvg && d.rhr >= rhrAvg + 5) flags.push('安靜心率偏高');
  if (d.bbHigh != null && d.bbHigh < 50) flags.push('Body Battery 偏低');
  const [verdict, vc] = !flags.length ? ['恢復良好，可以照課表練', 'var(--good)'] : flags.length === 1 ? [`留意：${flags[0]}`, 'var(--warn)'] : [`恢復不足（${flags.join('、')}），強度課先跟教練討論`, 'var(--bad)'];
  const st = HRV_ST[d.hrvStatus] || null;
  const diff = (v, base, unit, inv) => v == null || base == null ? '' : (() => { const x = v - base; const good = inv ? x <= 0 : x >= 0; return `<span style="color:${good ? 'var(--good)' : 'var(--warn)'}">${x > 0 ? '+' : ''}${Math.round(x)}${unit}</span> vs 平均`; })();
  return `<div class="card"><h2>今日恢復 <small>${md(d.date)} 起床 · Garmin</small></h2>
    <div class="tiles">
      <div class="tile"><div class="k">睡眠時間</div><div class="v len">${hmLen(d.sleepS)}</div><div class="h muted">${d.sleepScore != null ? `睡眠分數 ${d.sleepScore}` : ''}${sleepAvg && d.sleepS != null ? (() => { const x = d.sleepS - sleepAvg; return `${d.sleepScore != null ? '<br>' : ''}<span style="color:${x >= 0 ? 'var(--good)' : 'var(--warn)'}">${window.LANG === 'en' ? `<span class="nw">${hmDiff(x)} ${x >= 0 ? 'more' : 'less'}</span> <span class="nw">than avg</span>` : `<span class="nw">比平均</span><span class="nw">${x >= 0 ? '多' : '少'} ${hmDiff(x)}</span>`}</span>`; })() : ''}</div></div>
      <div class="tile"><div class="k">HRV</div><div class="v">${d.hrv ?? '–'}<small style="font-size:12px"> ms</small></div><div class="h">${d.hrvWeek ? `<span class="muted">7天 ${d.hrvWeek}</span>${hrvDrop ? ` <span style="color:${hrvDrop >= 10 ? 'var(--warn)' : 'var(--text-secondary)'}">${hrvDrop > 0 ? '−' : '+'}${Math.abs(hrvDrop)}%</span>` : ''}` : ''}${st ? `<br><span class="muted">週狀態 </span><span style="color:${st[1]}">${st[0]}</span>` : ''}</div></div>
      <div class="tile"><div class="k">安靜心率</div><div class="v">${d.rhr ?? '–'}</div><div class="h muted">${diff(d.rhr, rhrAvg, '', true)}</div></div>
    </div>
    ${d.bbHigh != null || d.bbWake != null ? `<div class="tiles" style="margin-top:8px;grid-template-columns:1fr 1fr">
      <div class="tile"><div class="k">Body Battery</div><div class="v">${d.bbWake ?? d.bbHigh}</div><div class="h muted">${d.bbWake != null ? '起床時' : '當天最高'}</div></div>
      <div class="tile"><div class="k">平均壓力</div><div class="v">${d.stress ?? '–'}</div><div class="h muted">0–100</div></div></div>` : ''}
    <div class="state"><span style="color:${vc}">●</span> ${esc(verdict)}</div>
    <p class="small muted" style="margin:8px 0 0">判斷是網站依常用門檻估算的參考，不是醫療建議。</p></div>`;
}

/* ---------- 總覽 ---------- */
document.addEventListener('toggle', e => { if (e.target.classList?.contains('wx-det')) store.set('trilog.wxOpen', e.target.open); }, true);
function todayWxNote(t) {
  const v = dayView(t), tips = wxTips(S.wx?.days?.[t], [], [], v.rows);
  return v.rows.length && tips.length ? `<div class="wx-warn">${tips.slice(0, 2).map(([c, x]) => `<span class="${c}">${x}</span>`).join('')}</div>` : '';
}
// 依 TSB＋今天的恢復數據給白話建議（不排課表，強度調整請跟教練討論）
function fitAdvice(fit) {
  const last = fit[fit.length - 1], tsb = last.ctl - last.atl, wk = fit[fit.length - 8], ramp = wk ? last.ctl - wk.ctl : 0;
  const w = [...S.well].sort((a, b) => b.date.localeCompare(a.date)), d = w[0] && diffDays(w[0].date, todayStr()) <= 1 ? w[0] : null, prev = w.slice(1, 8);
  const bad = [];
  if (d) {
    const drop = d.hrv != null && d.hrvWeek ? (1 - d.hrv / d.hrvWeek) * 100 : 0;
    if (d.hrv != null && ((d.hrvLow != null && d.hrv < d.hrvLow) || drop >= 10)) bad.push('HRV 偏低');
    if (d.sleepS != null && d.sleepS < 6 * 3600) bad.push('睡不到 6 小時');
    else if (d.sleepScore != null && d.sleepScore < 60) bad.push('睡眠品質差');
    const ra = avgOf(prev, 'rhr'); if (d.rhr != null && ra && d.rhr >= ra + 5) bad.push('安靜心率偏高');
    if (d.bbHigh != null && d.bbHigh < 50) bad.push('Body Battery 偏低');
  }
  const r = mainRace(), left = r ? diffDays(todayStr(), r.date) : 999;
  const rec = bad.length ? `今天的恢復數據：${bad.join('、')}。` : d ? '今天的恢復數據（HRV、睡眠、Body Battery、安靜心率）都正常。' : '';
  let o;
  if (tsb < -30 || (tsb < -20 && bad.length >= 2)) o = { icon: '●', color: 'var(--bad)', title: '疲勞過高，今天以休息為主', tips: ['建議在家休息，或只做 20–30 分鐘很輕鬆的恢復（散步、伸展、Z1 輕踩）。', '課表如果是高強度或長距離，先跟教練討論要不要延後或降強度。', '多睡、補充碳水和蛋白質，明天再看 HRV 有沒有回來。'] };
  else if (tsb < -10) o = bad.length ? { icon: '●', color: 'var(--warn)', title: '正在累積訓練，但今天恢復不太夠', tips: ['可以照課表練，但強度課注意心率，覺得撐不住就降一級。', '有氧、技術課照做沒問題；間歇、閾值課如果身體很沉重，先跟教練討論。', '今晚早點睡，這種狀態最需要睡眠來吸收訓練。'] }
    : { icon: '●', color: 'var(--warn)', title: '正在累積訓練，訓練效果增加中', tips: ['這是讓體能進步的正常區間，照教練的課表練就好。', '會覺得有點累是正常的，重點是睡眠和補給要跟上。', '如果連續幾天 HRV 下降或睡不好，就是該休息的訊號。'] };
  else if (tsb <= 5) o = bad.length ? { icon: '●', color: 'var(--warn)', title: '負荷平衡，但今天恢復數據偏差', tips: ['訓練量本身不高，今天的疲勞可能來自睡眠、工作或生活壓力。', '照課表練，強度課先熱身久一點，看心率反應再決定。'] }
    : { icon: '●', color: 'var(--good)', title: '狀態良好，負荷與恢復平衡', tips: ['身體吸收訓練的效果最好，照課表練就對了。', '今天適合品質課（間歇、閾值）或長距離。'] };
  else if (tsb <= 25) o = { icon: '●', color: 'var(--swim)', title: '身體新鮮，適合高品質訓練或測試', tips: ['精神和體力都充足，適合做測試（FTP、CSS、5K）或比賽。', left <= 21 ? `離比賽 ${left} 天，現在正值是減量的好結果。` : '如果不是刻意減量，連續好幾週都是正值，代表訓練量偏少，可以跟教練討論加量。'] };
  else o = { icon: '●', color: 'var(--text-secondary)', title: '休息比較多，體能可能在下降', tips: [left <= 14 ? `比賽前 ${left} 天，休息多是正常的減量。` : '最近訓練量明顯比平常少，體能（CTL）會慢慢掉。', '如果是生病或受傷，先以恢復為主；身體沒問題的話，可以跟教練討論怎麼回到正常訓練。'] };
  if (rec) o.tips.unshift(rec);
  if (ramp > 7) o.tips.push(`體能一週上升 ${ramp.toFixed(0)}（超過 7），增加得很快，留意受傷風險。`);
  return o;
}
// 加入主畫面提示（主畫面 App 的資料不會被瀏覽器自動清掉）
function isStandalone() { return navigator.standalone === true || matchMedia('(display-mode: standalone)').matches; }
function inAppBrowser() { return /FBAN|FBAV|Instagram|Messenger|MicroMessenger| Line\//i.test(navigator.userAgent); }
function installBanner() {
  if (isStandalone() || store.get('trilog.a2hsHide', false)) return '';
  const k = devKind();
  if (inAppBrowser()) return `<div class="banner a2hs"><b>請改用${k === 'android' ? ' Chrome' : ' Safari'} 打開</b><br>在 LINE、IG、FB 裡打開的網頁常常不保存資料，登入狀態和資料常常不保存。點右上角「⋯」→「用瀏覽器開啟」。</div>`;
  return ''; // 首頁保持乾淨：加到主畫面、下載 App 的說明放在首頁介紹（tri.kangyuzt.com）
  if (k === 'android') return `<div class="banner a2hs"><button class="a2hs-x" id="a2hsX" aria-label="關閉">✕</button><b>下載 TRI LOG Android App</b><br>裝好之後從桌面的 TRI LOG 圖示打開，就不用再開瀏覽器。<div style="margin-top:8px"><a class="btn" href="/app/trilog.apk" download="TRI-LOG.apk" style="text-decoration:none">下載 App</a></div></div>`;
  const how = k === 'ios' ? '點網址列旁的「<b>⋯</b>」→「<b>分享</b>」→「<b>加入主畫面</b>」（較舊的 iOS 直接點下方的分享鈕）' : '點 Chrome 右上角「<b>⋮</b>」→「<b>加到主畫面</b>」或「<b>安裝應用程式</b>」';
  return `<div class="banner a2hs"><button class="a2hs-x" id="a2hsX" aria-label="關閉">✕</button><b>加到主畫面，像 App 一樣打開</b><br>${how}。之後從主畫面的 TRI LOG 圖示打開就好。</div>`;
}
/* 教練看學生：這週有沒有照課表練、哪幾堂沒練、累不累、學生自己的感覺、下一堂 */
function coachFocusCard() {
  const st = window.ACCT_STUDENT; if (!st) return '';
  const t = todayStr(), ws = weekStart(t), W = weekStats(ws, t);
  // 到今天為止到期的課：綠＝時間 80–120%、黃＝差一點、紅＝沒練或差很多
  const n = W.due, g = W.g, y = W.y, r = W.r + W.miss.length, miss = W.miss;
  const allWeek = W.n;
  const fit = fitness(), L = fit[fit.length - 1], tsb = L ? L.ctl - L.atl : 0;
  const state = !L ? ['還沒有訓練數據', 'muted'] : tsb < -30 ? ['很累，留意恢復', 'bad'] : L.ctl > 5 && L.atl / L.ctl > 1.5 ? ['負荷上升太快', 'warn'] : tsb > 25 ? ['休息偏多', 'muted'] : ['狀態正常', 'good'];
  const feels = S.acts.filter(a => a.date >= addDays(t, -6) && feelOf(a.id)?.r).slice(0, 3).map(a => { const f = feelOf(a.id); return `<div class="cf-feel"><span class="rpe-chip" style="background:${rpeColor(f.r)}">RPE ${f.r}</span> ${md(a.date)} ${esc(a.name)}${f.n ? `<span class="muted">「${esc(f.n)}」</span>` : ''}</div>`; }).join('');
  const next = allPlan().filter(p => p.sport !== 'rest' && (p.date > t || p.date === t && !dayView(t).rows.find(x => x.p.id === p.id)?.a)).sort((a, b) => (a.date + (a.time || '')).localeCompare(b.date + (b.time || '')))[0];
  const w = k => n ? k / n * 100 : 0;
  return `<div class="card coach-focus"><div class="cf-h"><span class="cf-av">${esc((st.name || '學')[0])}</span><div class="cf-who"><b>${esc(st.name)}</b><small>教練模式 · 能力基準只能看 · <button class="link cf-back" id="cfBack">回到我自己</button></small></div><button class="btn" id="cfPlan">排課表</button></div>
    <div class="cf-row"><span class="k">本週到今天</span><span class="ch-bar"><i class="g" style="width:${w(g)}%"></i><i class="y" style="width:${w(y)}%"></i><i class="r" style="width:${w(r)}%"></i></span><b>${n ? `${W.dueDone}/${n} 堂` : '—'}</b></div><div class="cf-sub2 muted">整週 ${wsTxt.week(W)}</div>
    <div class="cf-line">${miss.length ? `<span style="color:var(--bad)">沒練</span>　${miss.slice(0, 4).map(p => `${md(p.date)} ${esc(p.title)}`).join('、')}${miss.length > 4 ? ` 等 ${miss.length} 堂` : ''}` : n ? '<span style="color:var(--good)">●</span> 到今天為止都有練' : allWeek ? '這週的課還沒開始' : '<span style="color:var(--warn)">●</span> 這週還沒排課表'}</div>
    <div class="cf-line"><span class="cf-st ${state[1]}">${state[0]}</span>${L ? `　${(F => `<span title="底層用完整小數計算，每個數字各自四捨五入">體能 ${F.ctl} · 疲勞 ${F.atl} · 狀態 ${F.op === '≈' ? '≈ ' : ''}${F.tsb}</span>`)(pmcFmt(L, 1))}` : ''}</div>
    <div class="cf-sub">最近 7 天的感覺</div>${feels || '<div class="cf-line muted">還沒打分</div>'}
    <div class="cf-sub">下一堂</div><div class="cf-line">${next ? `${md(next.date)}（${wday(next.date)}）${esc(next.title)}${next.time ? ` · ${esc(next.time)}` : ''}${next.mins ? ` · ${dur(next.mins * 60)}` : ''}` : '<span style="color:var(--warn)">還沒排</span>'}</div></div>`;
}
function renderHome() {
  const t = todayStr(), r = mainRace();
  let hero = '';
  if (r) {
    const left = diffDays(t, r.date), total = 365;
    const pct = Math.max(0, Math.min(100, (1 - left / total) * 100));
    const legs = raceType(r)[3];
    hero = `<div class="card hero">
      <div class="hero-top"><span class="race">${esc(r.name)}</span><span class="goal">目標 ${esc(r.goal)}</span></div>
      <div class="hero-mid"><div class="days">${left > 0 ? left : 0}</div><div class="days-u">天<small>${r.date.replace(/-/g, '/')}</small></div></div>
      ${legs?.length === 3 ? `<div class="legs"><span class="leg swim">游 ${legs[0]}</span><span class="leg bike">騎 ${legs[1]}</span><span class="leg run">跑 ${legs[2]}</span></div>` : legs ? `<div class="legs"><span class="leg run">跑 ${legs[0]}</span></div>` : ''}
      <div class="hero-prog"><div class="bar"><i style="width:${pct}%"></i></div><div class="bar-l"><span title="從賽前 365 天開始算的時間進度，不是訓練完成度">倒數進度 <small>（賽前一年起算的時間，不是訓練完成度）</small></span><span>${Math.round(pct)}%</span></div>
      ${(() => { const nx = (cfg().races || []).filter(x => x.date >= t && x !== r && x.date < r.date).sort((a, b) => a.date.localeCompare(b.date))[0]; return nx ? `<div class="hero-next">下一場：${esc(nx.name)} · ${md(nx.date)} · 還有 ${diffDays(t, nx.date)} 天</div>` : ''; })()}</div></div>`;
  }
  const tv = dayView(t);
  const todayHtml = tv.rows.length || tv.extra.length
    ? tv.rows.map(todayRow).join('') + tv.extra.map(a => actRow(a, tv.rows.length ? '<span class="chip extra">課表外</span>' : '')).join('')
    : [...Array(7)].some((_, i) => dayView(addDays(weekStart(t), i)).rows.length) ? '<div class="rest-day"><span>休</span>今天是休息日<small>好好恢復，睡飽吃好</small></div>' : '<div class="empty">今天沒有排課表。</div>';

  // 本週進度
  const ws = weekStart(t); let planned = 0, done = 0;
  const per = Object.fromEntries(MAIN4.map(s => [s, { plan: 0, done: 0 }]));
  for (let i = 0; i < 7; i++) {
    const v = dayView(addDays(ws, i));
    for (const x of v.rows) {
      if (x.st === 'rest') continue;
      planned++; if (x.a) done++;
      if (per[x.p.sport]) per[x.p.sport].plan += (x.p.mins || 0) * 60;
      if (x.a && per[x.a.sport]) per[x.a.sport].done += x.a.moving;
    }
    for (const a of v.extra) if (per[a.sport]) per[a.sport].done += a.moving;
  }
  const maxDone = Math.max(1, ...MAIN4.map(k => per[k].done));
  const totalDone = MAIN4.reduce((x, k) => x + per[k].done, 0);
  const prog = MAIN4.filter(s => per[s].plan || per[s].done).map(s => {
    const { plan, done } = per[s], w = plan ? Math.min(100, done / plan * 100) : done / maxDone * 100;
    return `<div class="prog-row"><span>${SPORTS[s].name}</span><div class="track"><i style="width:${w}%;background:${SPORTS[s].color}"></i></div>
      <span class="num">${plan ? `${hrs(done)} / ${hrs(plan)} 時` : dur(done)}</span></div>`;
  }).join('');
  const W = weekStats(ws); // core.js：首頁、週曆、月曆、週報、教練都用同一個定義
  const weekTitle = W.n ? `<h2>本週課表 <small>${wsTxt.week(W)} · ${wsTxt.due(W)}</small></h2>` : `<h2>本週訓練 <small>共 ${dur(totalDone)} · 未排課</small></h2>`;

  // 體能狀態
  const fit = fitness(), last = fit[fit.length - 1];
  let fitHtml = '<div class="empty">還沒有訓練數據。</div>';
  if (last) {
    const tsb = last.ctl - last.atl;
    const ad = fitAdvice(fit);
    const pos = tsb < -30 ? Math.max(1, 14 * (1 - (-30 - tsb) / 20)) : tsb < -10 ? 14 + (tsb + 30) / 20 * 29 : tsb < 5 ? 43 + (tsb + 10) / 15 * 21 : tsb < 25 ? 64 + (tsb - 5) / 20 * 22 : Math.min(99, 86 + (tsb - 25) / 15 * 14);
    fitHtml = `<div class="tiles">
      <div class="tile"><div class="k">體能 CTL</div><div class="v">${last.ctl.toFixed(0)}</div><div class="h muted">近 6 週累積的底子</div></div>
      <div class="tile"><div class="k">疲勞 ATL</div><div class="v">${last.atl.toFixed(0)}</div><div class="h muted">近 1 週練了多少</div></div>
      <div class="tile"><div class="k">狀態 TSB</div><div class="v" style="color:${ad.color}">${pmcFmt(last, 0).op === '≈' ? '<small>≈</small>' : ''}${pmcFmt(last, 0).tsb}</div><div class="h muted">底子 − 疲勞</div></div></div>
      <p class="small muted pmc-exact">${(F => `精確值：體能 ${F.ctl} − 疲勞 ${F.atl} ${F.op} 狀態 ${F.tsb}`)(pmcFmt(last, 2))}（${last.d.slice(5).replace('-', '/')}，含當天已完成的訓練）。底層用完整小數計算；每個數字各自四捨五入（上面三格到整數、這一行到小數第二位），所以相減可能差一點，這時候用「≈」。</p>
      <div class="tsb-scale"><div class="tsb-bar"><i style="left:${pos}%"></i></div><div class="tsb-l"><span>很累<br>＜−30</span><span>累積中<br>−30～−10</span><span>平衡<br>−10～+5</span><span>新鮮<br>+5～+25</span><span>休太多<br>＞+25</span></div></div>
      <div class="advice" style="border-color:${ad.color}"><div class="ad-h"><span style="color:${ad.color}">${ad.icon}</span> ${ad.title}</div>
        <ul>${ad.tips.map(x => `<li>${x}</li>`).join('')}</ul></div>
      <details class="explain"><summary>這三個數字是什麼意思？怎麼算的？</summary><p><b>體能 CTL</b>：每天訓練壓力（TSS）的指數加權平均，時間常數 42 天。越近的訓練影響越大，6 週前那天的影響剩約三分之一。代表你的「底子」，越高能承受的訓練越多。慢慢往上爬是好事，一週增加超過 5–7 通常太快。</p><p><b>疲勞 ATL</b>：同樣的算法，時間常數 7 天，所以反應很快：剛練完大課會突然升高，休息幾天就降下來。</p><p><b>狀態 TSB</b>＝同一天的體能 − 疲勞（含今天已經練的）。負數代表最近練得比平常多（累），正數代表比平常少（新鮮）。平常訓練落在 −10～−30 是正常的累積；比賽前 1–2 週減量，讓它回到 +5～+20 最適合比賽。</p><p><b>怎麼算</b>：休息日和沒戴錶的日子都算 0；從你第一筆紀錄那天由 0 開始累積，所以紀錄不到 6 週時體能會偏低。每筆 TSS 的算法（功率、配速或心率）寫在每次訓練的詳情裡。</p></details>
      <p class="small muted" style="margin:8px 0 0;line-height:1.6">依 Garmin 的時間、功率、配速、心率估算（TSS 模型），僅供參考。${fit.length < 42 ? `目前只有 ${fit.length} 天數據（不到 6 週），體能 CTL 會偏低。` : ''}${S.acts.some(a => dq(a).bad.distance) ? `有 ${S.acts.filter(a => dq(a).bad.distance).length} 筆距離明顯有誤的紀錄，那幾筆的 TSS 改用心率估算，距離不算進統計。` : ''}</p>`;
  }

  // 第一列：比賽倒數（整列）；第二列：今日課表｜今日恢復；第三列：體能趨勢｜本週進度；第四列：最近訓練｜天氣
  $('#tab-home').innerHTML = `${installBanner()}${sampleBanner()}${coachFocusCard()}${feelPrompt()}
    <div class="home-grid">
      <div class="hg-full">${hero}${riskCard()}${sportHintCard()}${baselineCard()}</div>
      <div class="hg-a"><div class="card today-card"><h2>今日課表 <small>${md(t)}（${wday(t)}）</small></h2>${todayHtml}${todayWxNote(t)}</div></div>
      <div class="hg-b">${recoveryCard()}</div>
      <div class="hg-a"><div class="card"><h2>體能狀態</h2>${fitHtml}</div></div>
      <div class="hg-b"><div class="card">${weekTitle}<div class="prog">${prog || '<div class="empty">本週還沒有訓練紀錄。</div>'}</div></div></div>
      <div class="hg-a"><div class="card"><h2>最近訓練</h2>${S.acts.slice(0, 5).map(a => actRow(a)).join('') || '<div class="empty">還沒有紀錄。</div>'}</div></div>
      <div class="hg-b">${weatherCard()}</div>
    </div>`;
  $('#cfPlan')?.addEventListener('click', () => window.goSection ? window.goSection('plan') : document.querySelector('nav.bottom [data-tab="plan"]')?.click());
  $('#cfBack')?.addEventListener('click', () => window.ACCT_BACK_SELF ? window.ACCT_BACK_SELF() : location.reload());
}

/* ---------- 課表 ---------- */
function renderPlan() {
  const t = todayStr(), ws = addDays(weekStart(t), S.week * 7), stu = window.ACCT_STUDENT;
  let html = '', hero = '', planned = 0, done = 0;
  const weekPlans = [...Array(7)].some((_, i) => dayView(addDays(ws, i)).rows.length);
  const sess = ({ p, a, st }) => {
    const s = SPORTS[p.sport] || SPORTS.other, [cls, txt] = CHIP[st];
    const meta = [p.time, p.mins ? `${p.mins} 分` : '', a ? summary(a) : ''].filter(Boolean).join(' · ');
    return `<div class="item ps" data-plan="${esc(p.id)}" data-act="${a ? a.id : ''}"><div class="t">${p.sport === 'rest' ? '' : s.short + ' · '}${esc(p.title)}${p.outdoor ? ` <span class="chip out">外騎${p.routeName && !p.title.includes(p.routeName) ? ' · ' + esc(p.routeName) : ''}</span>` : ''}</div>
      <div class="m">${esc(meta) || s.name}${st === 'done' || st === 'miss' ? ` <span class="chip ${cls}">${txt}</span>` : ''}</div></div>`;
  };
  const extraRow = a => `<div class="item ps" data-act="${a.id}"><div class="t">${(SPORTS[a.sport] || SPORTS.other).short} · ${esc(a.name)} <span class="chip extra">課表外</span></div><div class="m">${esc(summary(a))}</div></div>`;
  for (let i = 0; i < 7; i++) {
    const d = addDays(ws, i), v = dayView(d), real = v.rows.filter(x => x.st !== 'rest');
    planned += real.length; done += v.rows.filter(x => x.a).length;
    const wt = wxTips(S.wx?.days?.[d], [], [], v.rows);
    const tips = wt.length ? `<div class="wx-warn sm">${wt.slice(0, 1).map(([c, x]) => `<span class="${c}">${x}</span>`).join('')}</div>` : ''; // 只有還沒練的戶外課才會有
    const add = ''; // 教練看學生：每一天右邊一顆「＋」（不再用整條虛線按鈕）
    const rc = racesOn(d), body = rc.map(raceItem).join('') + v.rows.map(sess).join('') + v.extra.map(extraRow).join('') + add;
    if (d === t && !stu) {
      const nx = [...Array(6)].map((_, k) => addDays(t, k + 1)).map(x => [x, dayView(x).rows.filter(r => r.st !== 'rest')]).find(([, r]) => r.length);
      const nxw = nx ? wxTips(S.wx?.days?.[nx[0]], [], [], nx[1])[0] : null;
      hero = `<div class="card ptoday"><div class="pt-h"><span>今天 ${md(d)}（${wday(d)}）</span><span class="pt-hr">${wxMini(d)}<button class="padd" data-padd="${d}" aria-label="新增今天的課表">＋</button></span></div>
        ${real.length || v.extra.length || rc.length ? body : `<div class="pt-rest">休息日 😴<small>好好恢復，睡飽吃好</small></div>`}
        ${tips}
        ${nx ? `<div class="pt-next">${nx[0] === addDays(t, 1) ? '明天' : `${md(nx[0])}（${wday(nx[0])}）`} ${esc([nx[1][0].p.time, (SPORTS[nx[1][0].p.sport] || SPORTS.other).short + ' · ' + nx[1][0].p.title].filter(Boolean).join(' '))}${nxw ? `<br>${nxw[1]}` : ''}</div>` : ''}</div>`;
      continue;
    }
    const sp = [...new Set([...real.map(x => x.p.sport), ...v.extra.map(a => a.sport)])].map(k => (SPORTS[k] || SPORTS.other).hex || '#7a7f88');
    const stripe = sp.length ? (sp.length === 1 ? sp[0] : `linear-gradient(${sp.map((c, j) => `${c} ${j / sp.length * 100}% ${(j + 1) / sp.length * 100}%`).join(',')})`) : '#3a3e45';
    html += `<div class="prow ${d < t ? 'past' : ''}${d === t ? ' ptd' : ''}"><div class="pd">${d === t && stu ? '今天' : wday(d)}<b>${+d.slice(8)}</b></div><div class="pstripe" style="background:${stripe}"></div>
      <div class="pbody">${v.rows.length || v.extra.length || rc.length ? body : `<div class="prest">${stu ? '還沒排' : weekPlans ? '休息' : '沒有課表'}</div>`}${stu ? '' : tips}</div>${stu ? '' : `<div class="pwx">${wxMini(d)}</div>`}<button class="padd" data-padd="${d}" aria-label="新增 ${md(d)}（${wday(d)}）的課表">＋</button></div>`; // 每一天右邊一顆「＋」：手動新增、休息日、貼上 LINE 課表都從這裡
  }
  const label = S.week === 0 ? '本週' : S.week === -1 ? '上週' : S.week === 1 ? '下週' : `${S.week > 0 ? '+' : ''}${S.week} 週`;
  const localN = store.get(LS_PLAN, []).length;
  const upBanner = !localN || mode() === 'coach' || window.ACCT_BETA ? '' : ghCfg() // 帳號版：課表存在帳號裡，教練本來就看得到
    ? `<div class="banner">這支手機有 <b>${localN} 筆課表</b>只存在手機裡，教練看不到。<div style="margin-top:8px"><button class="btn" id="upLocal">上傳到 GitHub，讓教練也看得到</button></div></div>`
    : S.meta.ownerLinked ? `<div class="banner">這支手機有 <b>${localN} 筆課表</b>還沒上傳，<b>教練看不到</b>。轉送站更新後會自動上傳；等不及的話，也可以用 GitHub 登入一次（網站主人登入）上傳。<div style="margin-top:8px"><button class="btn" id="upLogin">網站主人登入</button></div></div>` : '';
  $('#tab-plan').innerHTML = `${upBanner}${sampleBanner()}
    <div class="weeknav"><button data-wk="-1" aria-label="上一週">‹</button>
      <div class="wk">${label}<small>${md(ws)} – ${md(addDays(ws, 6))} · ${wsTxt.week(weekStats(ws))}</small></div>
      <button data-wk="1" aria-label="下一週">›</button></div>
    ${hero}<div class="card plist">${html}</div>
    ${S.week !== 0 ? '<div class="row-btns"><button class="btn ghost" data-wk="0">回到本週</button></div>' : ''}`;
}

/* 課表存到 GitHub（data/plan.json），所有裝置都看得到 */
function ghCfg() { const g = store.get(LS_GH, null); return g && g.repo && g.token ? g : null; }
async function ghSavePlan(mutate) { return ghSaveJson('data/plan.json', mutate, '更新課表'); }
async function ghSaveJson(path, mutate, msg) {
  const g = ghCfg(), api = `https://api.github.com/repos/${g.repo}/contents/${path}`;
  const h = { Authorization: `Bearer ${g.token}`, Accept: 'application/vnd.github+json' };
  for (let i = 0; i < 2; i++) {
    const cur = await fetch(api + '?ref=main&t=' + Date.now(), { headers: h, cache: 'no-store' });
    if (!cur.ok) throw new Error(cur.status === 401 ? 'GitHub 金鑰無效或過期' : `讀取失敗（${cur.status}）`);
    const j = await cur.json();
    const list = JSON.parse(decodeURIComponent(escape(atob(j.content.replace(/\n/g, '')))) || '[]');
    const next = mutate(list);
    const put = await fetch(api, { method: 'PUT', headers: { ...h, 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: msg, content: btoa(unescape(encodeURIComponent(JSON.stringify(next, null, 1)))), sha: j.sha, branch: 'main' }) });
    if (put.ok) return next;
    if (put.status !== 409) throw new Error(put.status === 403 || put.status === 404 ? 'GitHub 金鑰沒有寫入權限' : `儲存失敗（${put.status}）`);
  }
  throw new Error('儲存衝突，請再試一次');
}
async function upsertPlan(p) {
  if (mode() === 'coach') {
    S.plan = (await coachCall({ action: 'upsert', item: p })).plan;
    toast('已存進學生的課表');
  } else if (ghCfg()) {
    S.plan = await ghSavePlan(list => [...list.filter(x => x.id !== p.id), p]);
    toast('已存到 GitHub，約 1 分鐘後其他裝置也會看到');
  } else if (ownerWrite() && await ownerCall({ action: 'upsert', item: { ...p, src: 'manual' } }).then(() => true, () => false)) {
    store.set(LS_PLAN, store.get(LS_PLAN, []).filter(x => x.id !== p.id)); applyBrowserData(); toast('已存到 GitHub，教練看得到');
    return;
  } else {
    const list = store.get(LS_PLAN, []).filter(x => x.id !== p.id); list.push(p); store.set(LS_PLAN, list);
    toast(window.ACCT_BETA ? '已存到你的帳號' : '已存在這支手機');
  }
  renderAll();
}
async function removePlan(p) {
  if (mode() === 'coach') S.plan = (await coachCall({ action: 'delete', item: { id: p.id } })).plan;
  else if (ghCfg() && p.src !== 'local') S.plan = await ghSavePlan(list => list.filter(x => x.id !== p.id));
  else if (ownerWrite() && p.src !== 'local') { await ownerCall({ action: 'delete', item: { id: p.id } }); applyBrowserData(); toast('已刪除'); return; }
  else store.set(LS_PLAN, store.get(LS_PLAN, []).filter(x => x.id !== p.id));
  renderAll(); toast('已刪除');
}
/* ---------- 路線地圖（OpenStreetMap + Leaflet，依功率／配速上色） ---------- */
let leafletP = null;
function loadLeaflet() {
  if (window.L) return Promise.resolve();
  return leafletP ||= new Promise((ok, no) => {
    const css = document.createElement('link'); css.rel = 'stylesheet'; css.href = 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.min.css'; document.head.appendChild(css);
    const js = document.createElement('script'); js.src = 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.min.js'; js.onload = ok; js.onerror = no; document.head.appendChild(js);
  });
}
function decPoly(str) {
  const out = []; let i = 0, la = 0, lo = 0;
  const nx = () => { let r = 0, sh = 0, b; do { b = str.charCodeAt(i++) - 63; r |= (b & 0x1f) << sh; sh += 5; } while (b >= 0x20); return r & 1 ? ~(r >> 1) : r >> 1; };
  while (i < str.length) { la += nx(); lo += nx(); out.push([la / 1e5, lo / 1e5]); }
  return out;
}
async function drawRoute(a, el = $('#routeMap'), leg = $('#routeLeg')) {
  const rt = S.an?.[a.id]?.route; if (!el || !rt) return;
  try { await loadLeaflet(); } catch { el.innerHTML = '<p class="small muted" style="padding:12px">地圖載入失敗，請檢查網路。</p>'; return; }
  if (!document.body.contains(el)) return;
  const pts = decPoly(rt.e), c = cfgAt(a.date);
  const med = [...rt.c].filter(x => x > 0).sort((x, y) => x - y)[Math.floor(rt.c.length / 2)] || 1;
  // 每個運動用自己的閾值：自行車功率 ÷ 自行車 FTP；跑步功率 ÷ 跑步功率閾值（沒設定就看相對高低）；跑步速度 ÷ 閾值配速
  const mode = rt.k === 'p' ? (a.sport === 'bike' ? 'bp' : a.sport === 'run' && c.runFtp ? 'rp' : 'rel') : a.sport === 'run' ? 'rv' : 'rel';
  const pct = v => mode === 'bp' ? v / c.ftp * 100 : mode === 'rp' ? v / c.runFtp * 100 : mode === 'rv' ? v / 100 / (1000 / c.runT) * 100 : v / med * 75;
  const map = L.map(el, { zoomControl: false, attributionControl: true, zoomSnap: 0.25, dragging: false, touchZoom: false, scrollWheelZoom: false, doubleClickZoom: false, boxZoom: false, keyboard: false, tap: false });
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 18, attribution: '© OpenStreetMap' }).addTo(map);
  for (let i = 1; i < pts.length; i++) L.polyline([pts[i - 1], pts[i]], { color: WO_ZC(pct(rt.c[i])), weight: 5, opacity: .95 }).addTo(map);
  L.circleMarker(pts[0], { radius: 6, color: '#fff', weight: 2, fillColor: '#0aac23', fillOpacity: 1 }).addTo(map).bindTooltip('起點');
  L.circleMarker(pts.at(-1), { radius: 6, color: '#fff', weight: 2, fillColor: '#eb3b3b', fillOpacity: 1 }).addTo(map).bindTooltip('終點');
  map.fitBounds(L.latLngBounds(pts), { padding: [16, 16] });
  const fit = () => { map.invalidateSize(); map.fitBounds(L.latLngBounds(pts), { padding: [18, 18] }); };
  setTimeout(fit, 350); setTimeout(fit, 900);
  const k = { bp: '依功率上色（%自行車 FTP）', rp: '依跑步功率上色（%跑步功率閾值）', rv: '依配速上色（對照閾值配速）', rel: rt.k === 'p' ? '依功率相對高低上色（還沒設定跑步功率閾值）' : '依速度上色（沒有功率計）' }[mode];
  if (leg) leg.innerHTML = `<span><i style="background:#7a7f88"></i>慢／恢復</span><span><i style="background:#338ced"></i>Z2</span><span><i style="background:#0aac23"></i>Z3</span><span><i style="background:#d9b300"></i>閾值</span><span><i style="background:#e76624"></i>VO2max</span><span><i style="background:#eb3b3b"></i>最強</span><span>· ${k}</span>`;
}
/* ---------- 課表強度圖（像 Zwift 的方塊圖），練完疊上實際功率／配速 ---------- */
const WO_ZC = p => ['#7a7f88', '#338ced', '#0aac23', '#d9b300', '#e76624', '#eb3b3b', '#eb3b3b'][ZONE_DEF.power.cut.findIndex(x => p < x * 100) < 0 ? 6 : ZONE_DEF.power.cut.findIndex(x => p < x * 100)]; // 和功率區間同一組邊界
const WO_ZP = [50, 68, 83, 98, 112];
function woSegs(sport, w) {
  const c = cfg(), sets = Math.max(1, +w.sets || 1), mid = w.z ? WO_ZP[w.z - 1] : ((+w.lo || 70) + (+w.hi || +w.lo || 70)) / 2;
  const work = sport === 'swim' ? (+w.work || 0) / 100 * c.css / 60 : +w.work || 0, s = [];
  if (+w.wu) s.push({ d: +w.wu, a: 45, b: 72 });
  for (let i = 0; i < sets; i++) { if (work) s.push({ d: work, a: mid, b: mid, on: 1 }); if (+w.rest && i < sets - 1) s.push({ d: +w.rest, a: 48, b: 48 }); }
  if (+w.cd) s.push({ d: +w.cd, a: 65, b: 42 });
  return s;
}
/* ---------- 文字寫的游泳課表：從標題和內容讀出暖身、主課每一組（距離、配速、器材）、組間休息、緩和 ----------
   例：「400*4 間歇30秒／暖身200m 空裝 輕鬆／400m 第一組 呼吸管 2:10／…／緩和200m」。只讀不存，原本的課表內容不變 */
const SWIM_SEC = x => { const m = String(x).match(/(\d{1,2}):([0-5]\d)/); return m ? +m[1] * 60 + +m[2] : null; };
function woFromText(p) {
  if (!p || p.wo || p.sport !== 'swim') return null;
  const txt = [p.title, p.note].filter(Boolean).join('\n'); if (!txt) return null;
  const hd = txt.match(/(?<![\d/:])(\d{2,4})\s*(?:m|公尺|米)?\s*[*xX×]\s*(\d{1,2})(?![\d:])/) || null, hd2 = !hd && txt.match(/(?<![\d/:])(\d{1,2})\s*[*xX×]\s*(\d{2,4})\s*(?:m|公尺|米)?(?![\d:])/);
  let sets = hd ? +hd[2] : hd2 ? +hd2[1] : null, setM = hd ? +hd[1] : hd2 ? +hd2[2] : null;
  if (setM && setM < 25) { [sets, setM] = [setM, sets]; }
  const RR = /(?:間歇|間休|組間休息?|休息|休|rest)\s*(\d+(?:\.\d+)?)\s*(秒|s|sec|分鐘|分|min)/i, rr = txt.match(RR);
  const rest = rr ? Math.round(+rr[1] * (/分|min/i.test(rr[2]) ? 60 : 1)) : null;
  const steps = [];
  for (const raw of txt.split(/\n+/)) {
    const line = raw.trim(), m = line.match(/(?<![\d/:])(\d{2,4})\s*(?:m|M|公尺|米)(?![a-zA-Z])/);
    if (!m) continue;
    const d = +m[1]; if (d < 25 || d > 5000) continue;
    const k = /暖身|熱身|warm/i.test(line) ? 'wu' : /緩和|收操|cool/i.test(line) ? 'cd' : 'work';
    const pc = line.match(/(\d{1,2}:[0-5]\d)(?:\s*[–~\-－～]\s*(\d{1,2}:[0-5]\d))?/);
    let pace = pc ? [SWIM_SEC(pc[1]), SWIM_SEC(pc[2] || pc[1])].sort((x, y) => x - y) : null;
    if (pace && (pace[0] < 50 || pace[1] > 240)) pace = null;
    const rep = line.match(/(\d{1,2})\s*[*xX×]\s*\d{2,4}|\d{2,4}\s*(?:m|公尺)?\s*[*xX×]\s*(\d{1,2})(?![\d:])/), n = rep ? +(rep[1] || rep[2]) : 1;
    const tag = line.replace(rep?.[0] || '\u0000', '').replace(m[0], '').replace(pc?.[0] || '\u0000', '').replace(RR, '').replace(/第\s*[一二三四五六七八九十\d]+\s*(組|趟)|暖身|熱身|緩和|收操|主課|[：:、，,]|(^|\s)(m|公尺|米)(?=\s|$)/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 12);
    for (let i = 0; i < Math.min(n, 20); i++) steps.push({ k, m: d, pace, tag, easy: /輕鬆|easy|放鬆/i.test(line) });
  }
  let work = steps.filter(x => x.k === 'work');
  if (!work.length && sets && setM) { const at = steps.findIndex(x => x.k === 'cd'), gp = txt.match(/(\d{1,2}:[0-5]\d)(?:\s*[–~\-－～]\s*(\d{1,2}:[0-5]\d))?/), g = gp ? [SWIM_SEC(gp[1]), SWIM_SEC(gp[2] || gp[1])].sort((x, y) => x - y) : null; const add = Array.from({ length: sets }, () => ({ k: 'work', m: setM, pace: g && g[0] >= 50 && g[1] <= 240 ? g : null, tag: '', easy: false })); steps.splice(at < 0 ? steps.length : at, 0, ...add); work = add; }
  else if (sets && work.length === 1 && sets > 1) { const i = steps.indexOf(work[0]); steps.splice(i + 1, 0, ...Array.from({ length: sets - 1 }, () => ({ ...work[0] }))); work = steps.filter(x => x.k === 'work'); }
  if (!work.length) return null;
  return { txt: 1, steps, rest, sets: work.length, setM: setM || work[0].m, totalM: steps.reduce((x, y) => x + y.m, 0) };
}
/* ---------- 文字寫的自行車／跑步課表（CT 訓練室、教練的 LINE 行程）：從每一行讀出時間和強度，畫成方塊圖 ----------
   例：「漸進暖身 7 分：45% → 85% FTP」「第 1 組 4 分：8 趟 × 20 秒 120%，每趟之間休 10 秒 50%」「輕鬆踩 3 分：50%」；
   跑步：「跑 90 分鐘」＋「配速 5:30–5:40/km」。箭頭（→）是漸進，橫線（–）是範圍取中間。只讀不存，原本的課表內容不變 */
function woFromTextBR(p) {
  if (!p || p.wo || !['bike', 'run'].includes(p.sport)) return null;
  const c = cfg(), bike = p.sport === 'bike';
  const nz = t => String(t || '').replace(/[０-９]/g, x => String.fromCharCode(x.charCodeAt(0) - 0xFEE0)).replace(/：/g, ':').replace(/／/g, '/').replace(/[～〜]/g, '~').replace(/[–—－]/g, '-').replace(/％/g, '%');
  const prep = t => String(t || '').split(/\n+/).map(l => nz(l).replace(/^\s*\d+\s*[.、)）]\s*/, '').trim()).filter(Boolean);
  const paceP = (m, s2) => c.runT / (+m * 60 + +s2) * 100; // 跑步：配速換成閾值速度的 %
  const ARROW = /→|->|⇒|到/;
  // 一段文字裡的強度 → [起, 訖]；沒有就回傳 null
  const inten = t => {
    let m = t.match(/(\d{2,3})\s*%?\s*(→|->|⇒|到|~|-)\s*(\d{2,3})\s*%/); if (m) return ARROW.test(m[2]) ? [+m[1], +m[3]] : [(+m[1] + +m[3]) / 2, (+m[1] + +m[3]) / 2];
    if (bike && c.ftp) { m = t.match(/(\d{2,4})\s*W?\s*(→|->|⇒|到|~|-)\s*(\d{2,4})\s*W\b/i); if (m) { const x = +m[1] / c.ftp * 100, y = +m[3] / c.ftp * 100; return ARROW.test(m[2]) ? [x, y] : [(x + y) / 2, (x + y) / 2]; } }
    m = t.match(/(\d{2,3})\s*%/); if (m) return [+m[1], +m[1]];
    m = t.match(/(?<![A-Za-z])Z([1-5])(?![0-9])/i); if (m) return [WO_ZP[m[1] - 1], WO_ZP[m[1] - 1]];
    if (bike && c.ftp) { m = t.match(/(\d{2,4})\s*W\b/i); if (m) return [+m[1] / c.ftp * 100, +m[1] / c.ftp * 100]; }
    if (!bike && c.runT) { m = t.match(/(\d{1,2}):([0-5]\d)(?:\s*(?:~|-)\s*(\d{1,2}):([0-5]\d))?\s*(?:\/\s*)?(?:km|公里)/i); if (m) { const x = paceP(m[1], m[2]), y = m[3] ? paceP(m[3], m[4]) : x; return [(x + y) / 2, (x + y) / 2]; } }
    return null;
  };
  const unit = (n, u) => /秒|s(ec)?$/i.test(u) ? +n / 60 : /小時|hr|h$/i.test(u) ? +n * 60 : +n;
  const durOf = t => { const m = t.match(/(\d+(?:\.\d+)?)\s*(小時|hr|h(?![a-z])|分鐘|分(?![鐘速])|min|秒|sec|s(?![a-z]))/i); return m ? unit(m[1], m[2]) : null; };
  const parse = lines => {
    const steps = [], glob = [];
    for (const l of lines) {
      if (/換算|=|共\s*\d|總|全程|合計|配速員|pacer/i.test(l)) continue; // 換算說明、總時間、配速員不是一段課表
      const kind = /暖身|熱身|warm/i.test(l) ? 'wu' : /緩和|收操|cool/i.test(l) ? 'cd' : /輕鬆|恢復|休息|easy|recovery/i.test(l) ? 'easy' : 'work';
      const rh = l.match(/(\d+)\s*(?:趟|次|下|組)?\s*[×xX*]\s*(\d+(?:\.\d+)?)\s*(秒|sec|s(?![a-z])|分鐘|分(?![鐘速])|min)/i);
      if (rh) { // 重複：「8 趟 × 20 秒 120%，每趟之間休 10 秒 50%」「4×12分 Z4，組間休 4 分」「2 × 15 分 162–173W，組間休 5 分 95W」
        const n = Math.min(40, +rh[1]), on = unit(rh[2], rh[3]), after = l.slice(rh.index + rh[0].length), ri = after.search(/休/);
        const I1 = inten(ri >= 0 ? after.slice(0, ri) : after), rt = ri >= 0 ? after.slice(ri) : '', off = rt ? durOf(rt) || 0 : 0, I2 = rt ? inten(rt.replace(/^休(息)?\s*\d+(\.\d+)?\s*(秒|sec|s|分鐘|分|min)/i, '')) : null;
        const tot = durOf(l.slice(0, rh.index));
        const nOff = off && tot ? (Math.abs(n * (on + off) - tot) <= Math.abs(n * on + (n - 1) * off - tot) ? n : n - 1) : off ? n - 1 : 0;
        for (let i = 0; i < n; i++) { steps.push({ d: on, a: I1?.[0], b: I1?.[1], on: 1, k: 'work', noI: !I1 }); if (i < nOff) steps.push({ d: off, a: I2 ? I2[0] : 50, b: I2 ? I2[1] : 50, rest: 1, k: 'rest' }); }
        continue;
      }
      const d = durOf(l), I = inten(l);
      if (d && d <= 360) steps.push({ d, a: I?.[0], b: I?.[1], k: kind, on: kind === 'work' ? 1 : 0, noI: !I });
      else if (I && !d) glob.push(I);
    }
    return { steps, glob };
  };
  let { steps, glob } = parse(prep(p.note));
  if (!steps.length) ({ steps, glob } = parse(prep(p.title))); // 內容沒有段落才看標題（例如「Easy Run 1.5 小時」）
  if (!steps.length) return null;
  const g = glob.length === 1 ? glob[0] : null; // 另外一行只寫強度（例如「配速約 5:30–5:40/km」）→ 套到沒寫強度的段落
  for (const x of steps) if (x.noI) { if (g) [x.a, x.b] = g; else if (x.k === 'wu') [x.a, x.b] = [45, 72]; else if (x.k === 'cd') [x.a, x.b] = [65, 42]; else if (x.k === 'easy') [x.a, x.b] = [55, 55]; }
  if (!steps.some(x => x.a != null && !x.noI) && !g) return null; // 完全沒有強度 → 不畫，免得畫出假的圖
  // 跑步：閾值速度的 % 換成和功率圖同一套高度／顏色（跑步配速區間的邊界對到功率區間的邊界）
  const R2P = [[0, 0], [100 / 1.29, 55], [100 / 1.14, 75], [100 / 1.06, 90], [100 / .99, 105], [112, 120], [130, 150]];
  const r2p = v => { for (let i = 1; i < R2P.length; i++) if (v <= R2P[i][0]) { const [x0, y0] = R2P[i - 1], [x1, y1] = R2P[i]; return y0 + (y1 - y0) * (v - x0) / (x1 - x0); } return 150; };
  const segs = steps.filter(x => x.a != null).map(x => ({ d: x.d, a: bike ? x.a : r2p(x.a), b: bike ? x.b : r2p(x.b), ra: x.a, on: x.on, rest: x.rest,
    lab: x.rest || x.d < 1.5 ? '' : bike ? (x.a === x.b ? `${Math.round(x.a * c.ftp / 100)}W` : `${Math.round(x.a * c.ftp / 100)}→${Math.round(x.b * c.ftp / 100)}W`) : x.a === x.b ? mmss(c.runT * 100 / x.a) : '' }));
  const T = segs.reduce((x, y) => x + y.d, 0); if (T < 3) return null;
  return { txt: 2, segs, T, max: Math.max(...steps.filter(x => x.a != null).map(x => Math.max(x.a, x.b))) };
}
function brTxtCard(p, t, a) {
  const c = a ? cfgAt(a.date) : cfg(), bike = p.sport === 'bike', act = a ? woActual(p.sport, a) : null;
  const tssE = t.segs.reduce((x, g) => { const f = (g.a + g.b) / 200; return x + g.d / 60 * f * f * 100; }, 0);
  const cells = [['預估時間', `約 ${Math.round(t.T)} 分`], ['預估 TSS', `≈ ${Math.round(tssE)}`]];
  if (bike) cells.push(['最高強度', `${Math.round(t.max)}%（${Math.round(t.max * c.ftp / 100)} W）`]);
  else { const w = t.segs.filter(x => x.on && x.a === x.b); if (w.length) cells.push(['主課配速', `${mmss(c.runT * 100 / Math.max(...w.map(x => x.ra)))}/km`]); }
  if (a && bike && a.np) cells.push(['標準化功率 NP', `${a.np}W`]);
  const hrs = a ? woHrSeries(a) : null, T = Math.max(t.T, act?.v ? act.v.length / 4 : 0, hrs ? hrs.length / 4 : 0);
  return `<div class="wo-card">${woSvg(p.sport, {}, { segs: t.segs, act, h: 140, T, noAxis: !!hrs, lab: 1 })}${hrs ? woHrSvg(a, T) : ''}${WO_LEG}${act ? `<span>— ${act.k}</span>` : ''}</div>
    <div class="wo-kv">${cells.map(([k, v]) => `<div>${k}<b>${esc(v)}</b></div>`).join('')}</div>
    <p class="small muted">${bike ? `圖是從課表內容讀出來的：高度和顏色是 %FTP（FTP ${c.ftp}W），寬度是時間；寫瓦數的段落用 FTP 換成 %。` : `圖是從課表內容讀出來的：高度和顏色是配速對照你的閾值配速 ${c.runThresholdPace || mmss(c.runT)}，寬度是時間。`}${a && act ? `<span>${act.hr ? '白線是實際的心率。' : bike ? '白線是實際的功率。' : '白線是實際的配速。'}</span>` : ''}</p>`;
}
const SWIM_PCT = [[25, 40], [13, 55], [7, 75], [3, 90], [-2, 105], [-8, 120], [-20, 135]]; // CSS ＋幾秒 → 和功率圖同一套高度／顏色（Z1–Z5 邊界一樣）
function swimPct(pace, css) { const off = pace - css; if (off >= SWIM_PCT[0][0]) return SWIM_PCT[0][1]; for (let i = 1; i < SWIM_PCT.length; i++) { const [x0, y0] = SWIM_PCT[i - 1], [x1, y1] = SWIM_PCT[i]; if (off >= x1) return y0 + (y1 - y0) * (x0 - off) / (x0 - x1); } return 135; }
function swimStepPace(x, css) { return x.pace ? (x.pace[0] + x.pace[1]) / 2 : x.k === 'work' && !x.easy ? css : css + 18; }
function woSegsTxt(t, c = cfg()) {
  const s = [], work = t.steps.filter(x => x.k === 'work');
  t.steps.forEach(x => {
    const pace = swimStepPace(x, c.css), pct = swimPct(pace, c.css), d = x.m / 100 * pace / 60;
    s.push({ d, a: pct, b: pct, on: x.k === 'work' ? 1 : 0, lab: x.pace ? (x.pace[0] === x.pace[1] ? mmss(x.pace[0]) : `${mmss(x.pace[0])}–${mmss(x.pace[1])}`) : x.easy ? '輕鬆' : '', tag: x.tag && x.tag !== '輕鬆' ? x.tag.replace(/\s*輕鬆\s*/, ' ').trim() : '', m: x.m });
    if (x.k === 'work' && t.rest && x !== work[work.length - 1]) s.push({ d: t.rest / 60, a: 30, b: 30, rest: 1 });
  });
  return s;
}
/* 練完：用手錶的分圈（Garmin 泳池的每一段）照順序對課表每一段（暖身、每一組、緩和），距離差 12% 以內才算對上 */
function swimSets(t, a) {
  const laps = (S.an?.[a.id]?.laps || []).filter(l => l.d > 0 && l.t > 0), hit = new Map(), out = [];
  let j = 0;
  for (const st of t.steps) {
    let k = j; while (k < laps.length && Math.abs(laps[k].d - st.m) > st.m * .12) k++;
    if (k >= laps.length) { if (st.k === 'work') continue; else continue; }
    // 暖身／緩和對不到時不要把後面的分圈吃掉：只有主課可以往後找
    if (st.k !== 'work' && k !== j) continue;
    const l = laps[k]; j = k + 1;
    const pace = l.t / l.d * 100;
    hit.set(st, { l, pace });
    if (st.k === 'work') {
      const v = !st.pace ? 'done' : pace > st.pace[1] + 2 ? 'slow' : pace < st.pace[0] - 4 ? 'fast' : 'ok';
      out.push({ st, l, pace, v: l.d < st.m * .9 ? 'short' : v });
    }
  }
  return { out, hit, laps: laps.length };
}
function swimTxtCard(p, t, a) {
  const c = a ? cfgAt(a.date) : cfg(), segs = woSegsTxt(t, c), T = segs.reduce((x, g) => x + g.d, 0), work = t.steps.filter(x => x.k === 'work');
  const pr = work.filter(x => x.pace), lo = pr.length ? Math.min(...pr.map(x => x.pace[0])) : null, hi = pr.length ? Math.max(...pr.map(x => x.pace[1])) : null;
  const cells = [['總距離', `${t.totalM.toLocaleString()} m`], ['主課', `${t.sets} × ${t.setM} m`]];
  if (t.rest) cells.push(['組間休息', t.rest >= 60 ? `${+(t.rest / 60).toFixed(1)} 分` : `${t.rest} 秒`]);
  if (lo) cells.push(['主課配速', `${lo === hi ? mmss(lo) : `${mmss(lo)}–${mmss(hi)}`} /100m`]);
  cells.push(['預估時間', `約 ${Math.round(T)} 分`]);
  let table = '', R = null, sum = '';
  if (a) {
    // 整趟跟課表比：距離完成多少、整趟平均配速（含暖身緩和）
    const dist = okDist(a) ? a.distance : null, mv = a.moving || a.elapsed;
    if (dist) {
      const pct = Math.round(dist / t.totalM * 100), pace = mv ? mv / dist * 100 : null;
      cells.push(['實際距離', `${dist.toLocaleString()} m（${pct}%）`]);
      if (pace) cells.push(['整趟平均', `${mmss(pace)} /100m`]);
      const notes = [];
      if (pct < 90) notes.push(`這次游了 ${dist.toLocaleString()} m，是課表 ${t.totalM.toLocaleString()} m 的 ${pct}%。`);
      else if (pct > 115) notes.push(`這次游了 ${dist.toLocaleString()} m，比課表的 ${t.totalM.toLocaleString()} m 多。`);
      if (pace && lo && pace < lo - 4) notes.push(`整趟平均 ${mmss(pace)}/100m（含暖身、緩和），比主課目標 ${mmss(lo)}–${mmss(hi)} 還快，這堂可能游得比課表要的強度高。`);
      if (notes.length) sum = `<p class="small" style="margin:8px 0 0;line-height:1.6">${notes.join('')}</p>`;
    }
    R = swimSets(t, a);
    if (R.out.length) {
      const V = { ok: ['達標', ''], slow: ['偏慢', 'miss'], fast: ['偏快', 'miss'], short: ['距離不足', 'miss'], done: ['完成', ''] };
      cells.push(['辨識組數', `${R.out.length}/${t.sets} 組`]);
      if (pr.length) cells.push(['達標組數', `${R.out.filter(x => x.v === 'ok').length}/${t.sets}`]);
      table = `<div class="wo-sets-wrap"><table class="tight wo-sets"><tr><th>組</th><th>距離</th><th>時間</th><th>配速/100m</th><th>目標</th><th>判定</th></tr>${R.out.map((x, k) => `<tr class="${V[x.v][1]}"><td>${k + 1}${x.st.tag ? `<br><small class="muted">${esc(x.st.tag)}</small>` : ''}</td><td>${x.l.d} m</td><td>${mmss(x.l.t)}</td><td><b>${mmss(x.pace)}</b></td><td>${x.st.pace ? (x.st.pace[0] === x.st.pace[1] ? mmss(x.st.pace[0]) : `${mmss(x.st.pace[0])}–${mmss(x.st.pace[1])}`) : '—'}</td><td><b>${V[x.v][0]}</b>${x.l.hr ? `<br><small class="muted">♥ ${x.l.hr}</small>` : ''}</td></tr>`).join('')}</table></div>
        <p class="small muted">每一段照順序對手錶的分圈（距離和課表差 12% 以內），圖上的白線是實際配速。配速比目標慢 2 秒以上算偏慢、快 4 秒以上算偏快，兩種都不算達標（課表要的強度沒照著游）。</p>`;
    } else {
      const st = S.an?.[a.id], btn = fitBtn(a, 4);
      table = `<p class="small muted">${st?.err ? `手錶檔案分析失敗：${esc(st.why || '原因不明')}` : R.laps ? '手錶的分圈對不上課表每一段的距離（例如整趟游完才按一次）。下次每組游完按一下分圈，或用手錶的泳池間歇模式，就能逐組比對。' : '手錶檔案分析完、有分圈資料後，這裡會逐組比對配速。'}</p>${R.laps ? '' : btn}`;
    }
  }
  const marks = R?.hit?.size ? t.steps.map(st => { const h = R.hit.get(st); return h ? swimPct(h.pace, c.css) : null; }) : null;
  // 實際游的：有分圈就畫每一段，沒有就畫整趟一條；和課表用同一條時間軸，長短可以直接比
  let actBox = '', TT = T;
  if (a) {
    const laps = (S.an?.[a.id]?.laps || []).filter(l => l.d > 0 && l.t > 0), dist = okDist(a), mv = a.moving || a.elapsed;
    const asegs = laps.length ? laps.map(l => { const pc = l.t / l.d * 100, q = swimPct(pc, c.css); return { d: l.t / 60, a: q, b: q, lab: mmss(pc), m: l.d }; })
      : dist && mv ? [{ d: mv / 60, a: swimPct(mv / dist * 100, c.css), b: swimPct(mv / dist * 100, c.css), lab: mmss(mv / dist * 100), m: dist }] : [];
    if (asegs.length) {
      TT = Math.max(T, asegs.reduce((x, g) => x + g.d, 0));
      actBox = `<div class="wo-ttl"><b>實際</b><span class="muted">${dist ? `${dist.toLocaleString()} m · ` : ''}${mv ? `${mClock(mv / 60)}` : ''}${dist && mv ? ` · 平均 ${mmss(mv / dist * 100)}/100m` : ''}${laps.length ? ` · ${laps.length} 段` : ' · 整趟'}</span></div>
        <div class="wo-card">${woSvg('swim', {}, { segs: asegs, h: 110, T: TT, lab: 1 })}</div>`;
    }
  }
  return `${actBox}${actBox ? '<div class="wo-ttl"><b>課表</b></div>' : ''}<div class="wo-card">${woSvg('swim', {}, { segs, h: 140, T: TT, lab: 1, marks })}<div class="wo-leg">${[['#7a7f88', 'Z1 恢復'], ['#338ced', 'Z2 有氧'], ['#0aac23', 'Z3 節奏'], ['#d9b300', 'Z4 閾值'], ['#e76624', 'Z5 速度']].map(([c2, n]) => `<span><i style="background:${c2}"></i>${n}</span>`).join('')}${marks ? '<span>— 實際配速</span>' : ''}</div></div>
    <div class="wo-kv">${cells.map(([k, v]) => `<div>${k}<b>${esc(v)}</b></div>`).join('')}</div>${sum}${table}
    <p class="small muted">圖是從課表內容讀出來的：高度和顏色是配速對照你的 CSS ${c.cssPer100m}（越高越快），寬度是預估時間；沒寫配速的段落用 CSS 估算。</p>`;
}
function woActual(sport, a) { // 回傳每 15 秒的強度 %（自行車 %FTP、跑步 %閾值速度）；沒有功率計時改用心率
  const an = a && S.an?.[a.id], c = a ? cfgAt(a.date) : cfg();
  if (sport === 'bike' && an?.ps?.length && an.hasPower !== false && an.ps.some(x => x > 0)) return { v: an.ps.map(x => x / c.ftp * 100), k: '實際功率' };
  if (sport === 'run' && an?.vs?.length) return { v: an.vs.map(x => x / 100 / (1000 / c.runT) * 100), k: '實際配速' };
  if (an?.hs?.some(x => x > 0)) { // 心率換算到同樣的顏色區間（Z1–Z5 對應恢復、Z2、Z3、閾值、VO2max）
    const b = hrBounds(a.date), P = [45, 56, 76, 91, 106, 135];
    const f = h => { if (!h) return null; if (h <= b[0]) return 45 * h / b[0]; for (let i = 1; i < b.length; i++) if (h <= b[i]) return P[i - 1] + (P[i] - P[i - 1]) * (h - b[i - 1]) / (b[i] - b[i - 1]); return 135; };
    return { v: an.hs.map(f), k: '實際心率', hr: true };
  }
  return null;
}
function woSvg(sport, w, opt = {}) {
  const s = opt.segs || woSegs(sport, w); if (!s.length) return '';
  const act = opt.act?.v || opt.act, W = 340, H = opt.h || 120, T = opt.T || Math.max(s.reduce((x, g) => x + g.d, 0), act ? act.length / 4 : 0), M = 135;
  const X = m => m / T * W, Y = p => H - Math.min(p, M) / M * H;
  let o = '', x = 0, mi = 0;
  o += `<line x1="0" x2="${W}" y1="${Y(100)}" y2="${Y(100)}" stroke="#666" stroke-dasharray="3 3"/><text x="${W - 2}" y="${Y(100) - 4}" fill="#9c9c9c" font-size="10" text-anchor="end">${sport === 'bike' ? `FTP ${cfg().ftp}W` : sport === 'run' ? `閾值 ${cfg().runThresholdPace}` : sport === 'swim' ? `CSS ${cfg().cssPer100m}` : '閾值'}</text>`;
  for (const g of s) {
    const gw = X(g.d);
    if (g.a !== g.b) { const n = 6; for (let k = 0; k < n; k++) { const p = g.a + (g.b - g.a) * (k + .5) / n; o += `<rect x="${(x + gw * k / n).toFixed(1)}" y="${Y(p).toFixed(1)}" width="${(gw / n + .4).toFixed(1)}" height="${(H - Y(p)).toFixed(1)}" fill="${WO_ZC(p)}"/>`; } }
    else o += `<rect x="${(x + .6).toFixed(1)}" y="${Y(g.a).toFixed(1)}" width="${Math.max(1, gw - 1.2).toFixed(1)}" height="${(H - Y(g.a)).toFixed(1)}" rx="2" fill="${WO_ZC(g.a)}"/>`;
    if (opt.marks && !g.rest) { const mv = opt.marks[mi++]; if (mv != null) { const yy = Y(mv).toFixed(1); o += `<line x1="${(x + 2).toFixed(1)}" x2="${(x + gw - 2).toFixed(1)}" y1="${yy}" y2="${yy}" stroke="#fff" stroke-width="2.4" stroke-linecap="round"/>`; } }
    if (opt.lab && !g.rest) {
      if (g.lab && gw > 26) o += `<text x="${(x + gw / 2).toFixed(1)}" y="${(Y(g.a) - 5).toFixed(1)}" fill="#cfd2d6" font-size="${gw > 60 ? 10 : 8.5}" text-anchor="middle">${esc(g.lab)}</text>`;
      if (g.m && gw > 24) o += `<text x="${(x + gw / 2).toFixed(1)}" y="${(H - 6).toFixed(1)}" fill="#fff" font-size="9.5" font-weight="700" text-anchor="middle">${g.m}</text>`;
      if (g.tag && gw > 40 && H - Y(g.a) > 34) o += `<text x="${(x + gw / 2).toFixed(1)}" y="${(H - 19).toFixed(1)}" fill="rgba(255,255,255,.85)" font-size="9" text-anchor="middle">${esc(g.tag.slice(0, 6))}</text>`;
    }
    x += gw;
  }
  if (act) { const r = Math.max(1, Math.round(act.length / 140)), sm = act.map((v, i) => { const q = act.slice(Math.max(0, i - r), i + r + 1).filter(x => x != null); return q.length ? q.reduce((a, b) => a + b, 0) / q.length : 0; }); const pts = sm.map((v, i) => `${X((i + .5) / 4).toFixed(1)},${Y(v).toFixed(1)}`).join(' '); o += `<polyline points="${pts}" fill="none" stroke="#111418" stroke-width="4" stroke-linejoin="round" opacity=".8"/><polyline points="${pts}" fill="none" stroke="#fff" stroke-width="1.8" stroke-linejoin="round"/>`; }
  if (!opt.noAxis) o += `<text x="0" y="${H + 13}" fill="#9c9c9c" font-size="10">0</text><text x="${W}" y="${H + 13}" fill="#9c9c9c" font-size="10" text-anchor="end">${Math.round(T)} 分</text>`;
  return `<svg class="wo-svg" viewBox="0 0 ${W} ${H + (opt.noAxis ? 4 : 16)}" preserveAspectRatio="none">${o}</svg>`;
}
/* 心率山坡圖：跟課表方塊圖用同一條時間軸，看每一組心率怎麼爬上去 */
const HR_HEX = '#ef5b73';
function woHrSeries(a) { // 心率帶沒訊號的那幾段（比平常低很多）當成空白，不畫成掉到底
  const hs = a && S.an?.[a.id]?.hs; if (!hs?.some(x => x > 30)) return null;
  const ok = hs.filter(x => x > 30).sort((x, y) => x - y), cut = Math.max(30, ok[ok.length >> 1] * .6), v = hs.map(x => x > cut ? x : null), r = Math.max(1, Math.round(v.length / 160));
  return v.map((x, i) => { if (x == null) return null; const q = v.slice(Math.max(0, i - r), i + r + 1).filter(y => y != null); return q.reduce((s2, y) => s2 + y, 0) / q.length; });
}
function areaPaths(vals, X, Y, H) { // 有空白就斷開，各段各自塗滿
  let f = '', l = '', run = [];
  const flush = () => { if (run.length) { const p = run.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`); f += `M${run[0][0].toFixed(1)},${H} L${p.join(' L')} L${run.at(-1)[0].toFixed(1)},${H} Z `; l += `M${p.join(' L')} `; } run = []; };
  vals.forEach((v, i) => { if (v == null) flush(); else run.push([X((i + .5) / 4), Y(v)]); }); flush();
  return { f, l };
}
function woHrRange(sm) { const ok = sm.filter(x => x != null), lo = Math.max(40, Math.floor((Math.min(...ok) - 8) / 10) * 10); return [lo, Math.max(Math.ceil((Math.max(...ok) + 4) / 10) * 10, lo + 40)]; }
function woHrSvg(a, T) {
  const sm = woHrSeries(a); if (!sm) return '';
  const W = 340, H = 76, [lo, hi] = woHrRange(sm), c = cfg(), X = m => m / T * W, Y = h => H - (C0(h, lo, hi) - lo) / (hi - lo) * H;
  const ap = areaPaths(sm, X, Y, H);
  let o = `<path d="${ap.f}" fill="${HR_HEX}" fill-opacity=".28"/><path d="${ap.l}" fill="none" stroke="${HR_HEX}" stroke-width="1.6" stroke-linejoin="round"/>`;
  if (c.lthr > lo && c.lthr < hi) o += `<line x1="0" x2="${W}" y1="${Y(c.lthr)}" y2="${Y(c.lthr)}" stroke="#666" stroke-dasharray="3 3"/><text x="${W - 2}" y="${Y(c.lthr) < 14 ? Y(c.lthr) + 12 : Y(c.lthr) - 4}" fill="#9c9c9c" font-size="10" text-anchor="end">閾值心率 ${c.lthr}</text>`;
  o += `<text x="2" y="10" fill="#9c9c9c" font-size="10">${hi}</text><text x="2" y="${H - 3}" fill="#9c9c9c" font-size="10">${lo}</text>`;
  o += `<text x="0" y="${H + 13}" fill="#9c9c9c" font-size="10">0</text><text x="${W}" y="${H + 13}" fill="#9c9c9c" font-size="10" text-anchor="end">${Math.round(T)} 分</text>`;
  return `<svg class="wo-svg wo-hr" viewBox="0 0 ${W} ${H + 16}" preserveAspectRatio="none">${o}</svg>`;
}
const C0 = (v, a, b) => Math.min(b, Math.max(a, v));
function woT(sport, w, act, a, segs) { const hs = a && S.an?.[a.id]?.hs; return Math.max((segs || woSegs(sport, w)).reduce((x, g) => x + g.d, 0), act?.v ? act.v.length / 4 : 0, hs?.length ? hs.length / 4 : 0); }
/* 間歇課表：辨識實際每一組
   1. Garmin 分圈（手錶的 Lap／結構化課表的每一步）：時間接近每組長度（±25%）、不是休息／熱身／緩和的分圈，
      數量夠（≥ 課表組數）才用；不夠就改看功率曲線，並註明。
   2. 功率曲線：先找出整條曲線上「所有」高強度平台（不看預定熱身多久，實際熱身比較長或比較短都可以），
      再照時間順序和課表比對（組數、每組長度、組間休息），一次選出最合理的一組組合，
      不會因為從某個位置往後找最強的一段，而漏掉前面的組。
   3. 時間軸：運動時間（不含暫停）；有 FIT 經過時間的話，另外列出手錶上的時間。
   回傳 { src, sets: [{ i, n, avg, w, t, lap?, e0? }], extra: [沒有算進課表的高強度片段], why } */
function woSets(sport, w, a, act) {
  const out = { src: '', sets: [], extra: [], why: '' }, sets = Math.max(1, +w.sets || 1), work = +w.work || 0;
  if (!a || !act || act.hr || w.z || sport === 'swim' || !work) return out;
  const an = S.an?.[a.id] || {}, c = cfgAt(a.date), lo = +w.lo || 70, hi = +w.hi || lo, len = Math.round(work * 4), rest = Math.round((+w.rest || 0) * 4);
  const et = Array.isArray(an.et) ? an.et : null, ps = sport === 'bike' && an.ps ? an.ps : null;
  const mk = (i, n, extra = {}) => { const sl = act.v.slice(i, i + n), avg = sl.reduce((x, y) => x + (y || 0), 0) / (sl.length || 1); return { i, n, avg, t: n * 15, w: ps ? Math.round(ps.slice(i, i + n).reduce((x, y) => x + (y || 0), 0) / (n || 1)) : null, e0: et?.[i] ?? null, e1: et ? (et[i + n] ?? (et[i + n - 1] != null ? et[i + n - 1] + 15 : null)) : null, ...extra }; };
  // 照時間順序選出 k 組：每組長度像不像、強度夠不夠、組和組之間的休息像不像（動態規劃，整條一起看）
  const pick = (C, k) => {
    if (C.length <= k) return C;
    const sc = x => 1 - Math.min(1, Math.abs(x.n - len) / len) + 0.5 * Math.min(1.2, x.avg / lo);
    const gp = (x, y) => rest > 0 ? 0.6 * Math.min(2, Math.abs((y.i - (x.i + x.n)) - rest) / rest) : 0;
    const D = C.map(x => [sc(x)]), B = C.map(() => []);
    for (let q = 1; q < k; q++) C.forEach((y, b) => { let best = -1e9, from = -1; for (let a2 = 0; a2 < b; a2++) { const v = D[a2][q - 1]; if (v == null || C[a2].i + C[a2].n > y.i) continue; const t = v - gp(C[a2], y); if (t > best) { best = t; from = a2; } } if (from >= 0) { D[b][q] = best + sc(y); B[b][q] = from; } });
    let end = -1, bv = -1e9; C.forEach((_, b) => { if (D[b][k - 1] != null && D[b][k - 1] > bv) { bv = D[b][k - 1]; end = b; } });
    const r = []; for (let q = k - 1, b = end; q >= 0 && b >= 0; b = B[b][q], q--) r.unshift(C[b]);
    return r;
  };
  // 1. 分圈
  const laps = (an.laps || []).filter(l => l.t > 0 && !lapBad(sport, l));
  const pct = l => sport === 'bike' ? (l.p > 0 ? l.p / c.ftp * 100 : null) : (l.v > 0 ? l.v / (1000 / c.runT) * 100 : null);
  if (laps.length >= 2) {
    let cum = 0; const L = laps.map((l, k) => { const x = { ...l, i: Math.round(cum / 15), k: k + 1 }; cum += l.t; return x; });
    const fit = L.filter(l => !['rest', 'recovery', 'warmup', 'cooldown'].includes(l.int) && Math.abs(l.t - work * 60) <= work * 60 * .25 && pct(l) != null && pct(l) >= lo * .6);
    if (fit.length >= sets) {
      out.src = 'laps';
      out.sets = pick(fit.map(l => ({ i: l.i, n: Math.round(l.t / 15), avg: pct(l), w: sport === 'bike' ? l.p : null, t: l.t, lap: l.k, e0: et?.[l.i] ?? null, e1: null })), sets);
      return out;
    }
    if (fit.length) out.why = `手錶分圈只有 ${fit.length} 圈和課表對得上，改看功率曲線辨識。`;
  }
  // 2. 功率（跑步看速度）曲線
  const v = act.v; if (!v?.length || v.length < Math.min(len, 4)) return out;
  const srt = v.filter(x => x > 0).sort((x, y) => x - y); if (srt.length < 8) return out;
  const q = f => srt[Math.min(srt.length - 1, Math.floor(srt.length * f))], high = q(.9), low = q(.5);
  const runs = (thr, busy) => { const R = []; let st = -1, gap = 0;
    for (let k = 0; k <= v.length; k++) { const on = k < v.length && v[k] >= thr && !busy[k];
      if (on) { if (st < 0) st = k; gap = 0; } else if (st >= 0) { gap++; if (gap > 2 || k === v.length) { const e = k - gap + 1; R.push([st, e - st]); st = -1; gap = 0; } } }
    // 邊緣修齊：開頭、結尾那一格如果明顯低於這一段的平台（< 90%），多半是熱身爬升或結束後的下降，不算進這一組
    const trim = ([st, n]) => { if (n < 3) return [st, n]; const core = v.slice(st + 1, st + n - 1).reduce((x, y) => x + (y || 0), 0) / (n - 2);
      while (n > 2 && v[st] < core * .9) { st++; n--; } while (n > 2 && v[st + n - 1] < core * .9) n--; return [st, n]; };
    return R.map(trim).filter(([, n]) => n >= Math.max(2, len * .5) && n <= len * 1.8); };
  const busy = new Uint8Array(v.length);
  let C = runs(Math.max((high + low) / 2, lo * .85), busy).map(([i, n]) => mk(i, n));
  C.forEach(x => { for (let k = x.i; k < x.i + x.n; k++) busy[k] = 1; });
  // 組數還不夠：放寬門檻找沒達標、但確實有做的組（例如掉功率的最後一組），已經找到的不重複用
  if (C.length < sets) C = [...C, ...runs(Math.max((high + low) / 2 * .9, lo * .7), busy).map(([i, n]) => mk(i, n, { low: 1 }))].sort((x, y) => x.i - y.i);
  // 3. 照課表每組長度開窗（2026.12.31 加）：功率在組內上下起伏、或實際休息比預定短的時候，門檻法會把一組切成好幾段而漏掉。
  //    改成在整條曲線上找出 N 段「每組長度」、互不重疊、照時間順序、平均最高的區段，再把頭尾修齊。
  //    兩種結果比較：完整（時間 ≥ 80%）的組比較多的勝；一樣多時看組數，再一樣看整體分數（強度＋開始時間不早於預定熱身的一半）。
  //    預定熱身 ≥ 5 分鐘時，比預定熱身一半還早開始的段落不當成組（多半是熱身裡的開腿），兩種方法都一樣。
  const wu0 = +w.wu >= 5 ? Math.round(+w.wu * 2) : 0; // 格數：預定熱身的一半
  const W = woWin(v, len, sets, rest, lo, wu0).map(([i, n]) => mk(i, n, { win: 1 }));
  const Cw = wu0 ? C.filter(x => x.i >= wu0) : C, old = Cw.length ? pick(Cw, sets) : [];
  const full = P => P.filter(x => x.n >= len * .8).length;
  const score = P => P.reduce((t, x) => t + Math.min(1.2, x.avg / lo), 0);
  const useW = W.length && (full(W) > full(old) || (full(W) === full(old) && (W.length > old.length || (W.length === old.length && score(W) > score(old) + 1e-6))));
  if (!old.length && !W.length) { out.why = '功率曲線上找不到和課表長度相近的高強度段。'; return out; }
  out.src = 'curve';
  if (useW) { out.how = 'win'; out.sets = W; out.extra = C.filter(x => !W.some(y => x.i < y.i + y.n && y.i < x.i + x.n)); }
  else { out.sets = old; out.extra = C.filter(x => !out.sets.includes(x)); }
  return out;
}
/* 在每 15 秒一點的強度曲線上，找出 k 段長度 len、互不重疊、照時間順序、平均最高的區段（動態規劃）。
   - 組間休息只在強度幾乎一樣時拿來比（實際休息比預定長或短都可以），不會為了湊預定休息把區段拉離實際的平台
   - 開始時間早於 wu0 格的區段不選（呼叫端傳入預定熱身的一半，避免把熱身裡的開腿當成第一組）
   - 頭尾修齊：開頭或結尾明顯低於這一段的平台（< 85%）就切掉，所以沒做完的組會顯示實際時間；接著的平台夠高（≥ 92%）就延長，最多 1.5 倍
   - 組數從 1 往上加，平均強度掉超過 5% 就停；平均低於其他組 80%、或低於目標 70% 的區段也不算（例如只做 3 組時，不會硬湊出第 4 組）
   回傳 [[開始格, 格數], …] */
const _woWin = new Map(); // 同一筆紀錄＋同一份課表在月曆、首頁、詳細頁會算很多次，記住結果
function woWin(v, len, k, rest, lo, wu0) {
  let sum = 0; for (const x of v) sum += x || 0;
  const key = [len, k, rest, lo, wu0, v.length, Math.round(sum * 1000)].join('|');
  if (!_woWin.has(key)) { if (_woWin.size > 300) _woWin.clear(); _woWin.set(key, woWin0(v, len, k, rest, lo, wu0)); }
  return _woWin.get(key).map(r => [...r]);
}
function woWin0(v, len, k, rest, lo, wu0) {
  const N = v.length; if (!len || N < len) return [];
  k = Math.min(k, Math.floor(N / len)); if (k < 1) return [];
  const M = N - len + 1; if (k * M * M > 6e7) return [];
  const pre = [0]; for (const x of v) pre.push(pre.at(-1) + (x || 0));
  const A = i => (pre[i + len] - pre[i]) / len, sc = i => Math.min(1.2, A(i) / lo);
  const gp = g => rest > 0 ? .002 * Math.min(2, Math.abs(g - rest) / rest) : 0;
  let D = Array.from({ length: M }, (_, i) => i >= wu0 ? sc(i) : null); const B = [], L = [D];
  for (let q = 1; q < k; q++) {
    const E = new Array(M).fill(null), F = new Int32Array(M).fill(-1);
    for (let i = Math.max(len, wu0); i < M; i++) { let best = -1e9, from = -1; for (let j = 0; j + len <= i; j++) { if (D[j] == null) continue; const t = D[j] - gp(i - j - len); if (t > best) { best = t; from = j; } } if (from >= 0) { E[i] = best + sc(i); F[i] = from; } }
    B.push(F); D = E; L.push(E);
  }
  // 每一種組數（1…k）各自最好的排法；組數往上加時，平均強度掉超過 5% 就停（多出來的一段多半是硬塞進熱身、休息或緩和）
  const best = q => { let end = -1, bv = -1e9; L[q].forEach((x, i) => { if (x != null && x > bv) { bv = x; end = i; } }); if (end < 0) return null; const st = [end]; for (let r = q - 1; r >= 0; r--) st.unshift(B[r][st[0]]); return st; };
  const mean = st => st.reduce((t, i) => t + A(i), 0) / st.length;
  let st = best(0); if (!st) return [];
  for (let q = 1; q < k; q++) { const nx = best(q); if (!nx || mean(nx) < mean(st) * .95) break; st = nx; }
  const avg = (i, n) => (pre[i + n] - pre[i]) / n;
  let R = st.map(i => [i, len]);
  R = R.map(([i, n], j) => { const core = avg(i, n);
    while (n > 2 && (v[i] || 0) < core * .85) { i++; n--; } while (n > 2 && (v[i + n - 1] || 0) < core * .85) n--;
    const prevEnd = j ? R[j - 1][0] + R[j - 1][1] : 0, nextSt = j < R.length - 1 ? R[j + 1][0] : N;
    while (n < len * 1.5 && i > Math.max(prevEnd, wu0) && (v[i - 1] || 0) >= core * .92) { i--; n++; }
    while (n < len * 1.5 && i + n < nextSt && (v[i + n] || 0) >= core * .92) n++;
    return [i, n]; });
  const av = R.map(([i, n]) => avg(i, n)), med = [...av].sort((x, y) => x - y)[Math.floor(av.length / 2)];
  return R.filter((_, j) => av[j] >= Math.max(lo * .7, med * .8));
}
/* 每一組的判定：時間夠不夠（≥ 80% 才算完成）、平均有沒有落在目標（下限 −3%、上限 +5% 容許） */
function woJudge(x, w, work) {
  const lo = +w.lo || 0, hi = +w.hi || lo, full = x.t >= work * 60 * .8;
  const dev = !lo ? null : x.avg < lo ? (x.avg - lo) / lo * 100 : x.avg > hi ? (x.avg - hi) / hi * 100 : 0;
  const inT = lo && x.avg >= lo * .97 && x.avg <= hi * 1.05;
  return { full, dev, ok: full && inT, txt: !full ? '時間不足' : inT ? '達標' : x.avg < lo ? '偏低' : '偏高' };
}
function woAlign(sport, w, act, a) {
  const segs = woSegs(sport, w);
  if (!act || act.hr || w.z || sport === 'swim') return segs;
  const R = woSets(sport, w, a, act), st = R.sets, mid = ((+w.lo || 70) + (+w.hi || +w.lo || 70)) / 2, v = act.v;
  if (!st.length || st.length !== Math.max(1, +w.sets || 1)) return segs; // 組數對不上就照課表畫，不硬對
  const out = [];
  if (st[0].i > 0) out.push({ d: st[0].i / 4, a: 45, b: 72 });
  st.forEach((x, k) => { out.push({ d: x.n / 4, a: mid, b: mid, on: 1 }); const end = x.i + x.n, nx = st[k + 1]; if (nx && nx.i > end) out.push({ d: (nx.i - end) / 4, a: 48, b: 48 }); });
  const tail = v.length - (st.at(-1).i + st.at(-1).n); if (tail > 0) out.push({ d: tail / 4, a: 65, b: 42 });
  out.aligned = R.src;
  return out;
}
const WO_LEG = `<div class="wo-leg"><span><i style="background:#7a7f88"></i>恢復</span><span><i style="background:#338ced"></i>Z2</span><span><i style="background:#0aac23"></i>Z3</span><span><i style="background:#d9b300"></i>閾值</span><span><i style="background:#e76624"></i>VO2max</span><span><i style="background:#eb3b3b"></i>無氧</span>`;
function woBest(arr, len, k) { // 找出 k 段不重疊、平均最高的 len 格（每格 15 秒），回傳每段平均
  if (!len || arr.length < len) return [];
  const pre = [0]; for (const v of arr) pre.push(pre.at(-1) + v);
  const avg = i => (pre[i + len] - pre[i]) / len, used = new Uint8Array(arr.length), out = [];
  const cand = [...Array(arr.length - len + 1).keys()].sort((x, y) => avg(y) - avg(x));
  for (const i of cand) { if (out.length >= k) break; let free = true; for (let j = i; j < i + len; j++) if (used[j]) { free = false; break; } if (!free) continue; for (let j = i; j < i + len; j++) used[j] = 1; out.push(avg(i)); }
  return out;
}
/* 活動圖表（像 Garmin Connect 的「圖表」）：功率、心率、速度／配速、踏頻，每 15 秒一點，共用時間軸 */
const mClock = m => { const t = Math.round(m * 60), h = Math.floor(t / 3600), mm = Math.floor(t % 3600 / 60), ss = t % 60; return h ? `${h}:${String(mm).padStart(2, '0')}:${String(ss).padStart(2, '0')}` : `${mm}:${String(ss).padStart(2, '0')}`; };
function actHill(v, { col, T, fmt = x => Math.round(x), lo0 = 0, gap = false, marks = null }) {
  const ok = v.filter(x => x > 0); if (ok.length < 8) return '';
  const srt = [...ok].sort((x, y) => x - y), cut = gap ? srt[srt.length >> 1] * .6 : 0, vv = gap ? v.map(x => x > cut ? x : null) : v;
  const r = Math.max(1, Math.round(v.length / 170)), sm = vv.map((x, i) => { if (x == null) return null; const q = vv.slice(Math.max(0, i - r), i + r + 1).filter(y => y != null && (gap || y > 0)); return q.length ? q.reduce((a, b) => a + b, 0) / q.length : 0; });
  const nz = sm.filter(x => x > 0), mx = Math.max(...nz), mn = Math.min(...nz), step = [1, 2, 5, 10, 20, 25, 50, 100, 200].find(s => (mx - (lo0 === null ? mn : 0)) / s <= 4) || 500;
  const lo = lo0 === null ? Math.max(0, Math.floor((mn - step / 2) / step) * step) : 0, hi = Math.ceil(mx / step) * step || 1;
  const W = 340, H = 104, X = m => m / T * W, Y = y => H - (Math.max(lo, y) - lo) / (hi - lo) * H;
  let o = '';
  for (let g = lo; g <= hi + 1e-9; g += step) o += `<line x1="0" x2="${W}" y1="${Y(g).toFixed(1)}" y2="${Y(g).toFixed(1)}" stroke="var(--line)" stroke-width="1"/>${Y(g) < 12 && H * step / (hi - lo) < 28 ? '' : `<text x="2" y="${(Y(g) < 12 ? Y(g) + 10 : Y(g) - 3).toFixed(1)}" fill="#9c9c9c" font-size="9">${fmt(g)}</text>`}`;
  // 間歇：每一組辨識到的範圍（讓你直接確認演算法對不對）
  if (marks?.length) for (const m of marks) { const x0 = X(m.x0), x1 = X(m.x1); o += `<rect x="${x0.toFixed(1)}" y="0" width="${Math.max(1, x1 - x0).toFixed(1)}" height="${H}" fill="${m.ok ? '#c5f800' : '#f2a600'}" fill-opacity=".16" stroke="${m.ok ? '#c5f800' : '#f2a600'}" stroke-opacity=".7" stroke-width="1"/><text x="${((x0 + x1) / 2).toFixed(1)}" y="11" fill="${m.ok ? '#c5f800' : '#f2a600'}" font-size="10" font-weight="700" text-anchor="middle">${m.label}</text>`; }
  const ap = areaPaths(sm, X, Y, H);
  o += `<path d="${ap.f}" fill="${col}" fill-opacity=".45"/><path d="${ap.l}" fill="none" stroke="${col}" stroke-width="1.4" stroke-linejoin="round"/>`;
  const tm = [1, 2, 5, 10, 15, 20, 30, 60, 120].find(s => T / s <= 5) || 240; // 時間軸用整數刻度（0:00、10:00、20:00…）
  for (let m = 0; m < T - tm * .45; m += tm) o += `<text x="${X(m).toFixed(1)}" y="${H + 13}" fill="#9c9c9c" font-size="9" text-anchor="${m ? 'middle' : 'start'}">${mClock(m)}</text>`;
  o += `<text x="${W}" y="${H + 13}" fill="#9c9c9c" font-size="9" text-anchor="end">${mClock(T)}</text>`;
  return `<svg class="wo-svg" viewBox="0 0 ${W} ${H + 16}" preserveAspectRatio="none">${o}</svg>`;
}
function actCharts(a, marks = null) {
  const an = S.an?.[a.id]; if (!an || !(an.hs || an.ps || an.vs)) return '';
  const T = Math.max(...[an.hs, an.ps, an.vs, an.cs].filter(Boolean).map(x => x.length / 4));
  const head = (t, cells) => `<div class="ch-h"><b>${t}</b>${cells.filter(c => c[1] != null).map(([k, v]) => `<span><em>${v}</em>${k}</span>`).join('')}</div>`;
  const out = [];
  if (a.sport === 'run' && an.vs?.some(x => x > 0)) out.push(head('配速', [['平均', paceOf(a) ? mmss(paceOf(a)) + ' /km' : null]]) + actHill(an.vs.map(x => x / 100 * 3.6), { col: '#338ced', T, lo0: null, fmt: k => k > 0 ? mmss(3600 / k) : '', marks }));
  else if (an.vs?.some(x => x > 0)) out.push(head('速度', [['平均', a.distance && a.moving ? (a.distance / a.moving * 3.6).toFixed(1) + ' km/h' : null]]) + actHill(an.vs.map(x => x / 100 * 3.6), { col: '#338ced', T }));
  if (an.ps?.some(x => x > 0) && an.hasPower !== false) out.push(head('功率', [['平均', a.avgW ? a.avgW + ' W' : null], ['標準化', a.np ? a.np + ' W' : null]]) + actHill(an.ps, { col: '#b04fe0', T, marks: a.sport === 'bike' ? marks : null }) + (marks?.length && a.sport === 'bike' ? '<div class="wo-leg"><span><i style="background:#c5f800"></i>辨識到的組（達標）</span><span><i style="background:#f2a600"></i>辨識到的組（未達標）</span></div>' : ''));
  const hr = avgHrShow(a);
  if (an.hs?.some(x => x > 30)) out.push(head('心率', [[hr?.part ? `平均（${hr.m} 分鐘有訊號）` : '平均', hr ? hr.v + ' bpm' : null], ['最大值', a.maxHr ? a.maxHr + ' bpm' : null]]) + actHill(an.hs, { col: HR_HEX, T, lo0: null, gap: true }) + (hr?.part ? `<p class="small muted" style="margin:4px 0 0">只有 ${hr.m} 分鐘收到心率訊號（全程 ${hr.M} 分鐘），可能是心率帶或手錶中途才連上。Garmin 記錄的平均 ${hr.raw} bpm 把沒訊號的時間也算進去，這裡改用有訊號的部分。</p>` : ''));
  if (an.cs?.some(x => x > 0)) out.push(head('踏頻', [['平均', a.cad ? a.cad + ' rpm' : null]]) + actHill(an.cs, { col: '#e76624', T, lo0: null }));
  return out.map(x => `<div class="ch">${x}</div>`).join('');
}
/* 游泳：和 Garmin Connect「數據」頁一樣分組列出；手錶檔案分析完才有的欄位，沒有就不顯示 */
function fitBtn(a, mt = 8) { const st = S.an?.[a.id]; return window.ACCT_FIT_ONE && /^g\d+$/.test(a.id) ? `<button class="btn ghost" data-fit style="margin-top:${mt}px">${st?.err ? '重新分析' : '現在分析'}</button>` : ''; }
function swimStats(a) {
  const n = S.an?.[a.id], ss = n?.ss || {}, ln = (n?.ln || []).filter(x => x[1] > 5), ow = a.ow || /open_water/.test(a.type || '');
  const pool = n?.pool || a.poolLength || null, dist = okDist(a), mov = ss.mov || a.moving, el = ss.el || a.elapsed, pace = paceOf(a);
  const best = pool && ln.length ? Math.min(...ln.map(x => x[1])) / pool * 100 : null, swolf = ss.swolf ?? n?.all?.swolf ?? a.swolf;
  const act = a.cal || null, tot = ss.cal || null, rest = tot && act && tot > act ? tot - act : null;
  const G = [
    ['划水', [['總划水數', ss.str], ['平均划頻', ss.cad || a.cad ? `${ss.cad || a.cad} spm` : null], ['平均每趟划數', !ow && (ss.spl || a.spl) ? `${ss.spl || a.spl} /趟` : null]]],
    ['配速', [['平均配速', pace ? `${mmss(pace)} /100m` : null], ['最佳配速', best ? `${mmss(best)} /100m` : null]]],
    ['速度', [['平均速度', dist && mov ? `${(dist / mov * 3.6).toFixed(1)} km/h` : null], ['最高速度', ss.vmax ? `${(ss.vmax * 3.6).toFixed(1)} km/h` : null]]],
    ['計時', [['總計時間', ss.timer ? mClock(ss.timer / 60) : null], ['移動時間', mov ? mClock(mov / 60) : null], ['經過時間', el ? mClock(el / 60) : null]]],
    ['心率', [['平均心率', a.avgHr ? `${a.avgHr} bpm` : null], ['最大心率', a.maxHr ? `${a.maxHr} bpm` : null]]],
    ['訓練效果', [['有氧', ss.te ? ss.te.toFixed(1) : null], ['無氧', ss.ate ? ss.ate.toFixed(1) : null], ['運動負荷', ss.load]]],
    ['游泳動態', [['平均 SWOLF', swolf && !ow ? Math.round(swolf) : null], ['泳池長度', !ow && pool ? `${pool} m` : null], ['趟數', !ow ? n?.lengths ?? a.lengths : null]]],
    ['卡路里', [['靜態卡路里', rest], ['動態卡路里', act], ['總卡路里', tot]]],
  ].map(([h, rows]) => [h, rows.filter(r => r[1] != null && r[1] !== '')]).filter(([, rows]) => rows.length);
  if (!G.length) return '';
  const st = S.an?.[a.id], wait = !n?.ss && ['swim'].includes(a.sport) && /^g\d+$/.test(a.id);
  return `<h2 style="font-size:14px;margin:16px 0 6px">數據</h2><div class="sw-st">${G.map(([h, rows]) => `<div class="sw-g"><div class="sw-h">${h}</div>${rows.map(([k, v]) => `<div class="sw-r"><span>${k}</span><b>${esc(String(v))}</b></div>`).join('')}</div>`).join('')}</div>
    ${wait ? `<p class="small muted" style="line-height:1.6;margin:8px 0 0">${st?.err ? `手錶檔案分析失敗：${esc(st.why || '原因不明')}` : '總划水數、最佳配速、訓練效果、SWOLF 和每一趟的圖表，要等手錶檔案分析完才會出現。'}</p>${fitBtn(a)}` : ''}`;
}
// 每一趟一根長條，橫軸是經過時間（含休息），休息的地方是空的，和 Garmin 的圖一樣
function lenBars(ln, f, { col, T, fmt = x => Math.round(x), inv = false, lo0 = 0, avg = null }) {
  const v = ln.map(f), mx = Math.max(...v), mn = Math.min(...v), W = 340, H = 104, X = sec => sec / 60 / T * W;
  let step, top, bot, Y;
  if (inv) { // 配速：越快越高
    step = [5, 10, 15, 20, 30, 60].find(s => (mx - mn) / s <= 3) || 120;
    top = Math.floor(mn / step) * step; bot = Math.ceil(mx / step) * step + step; Y = p => (p - top) / (bot - top) * H;
  } else {
    step = [1, 2, 5, 10, 20, 50].find(s => (mx - (lo0 === null ? mn : 0)) / s <= 4) || 100;
    bot = lo0 === null ? Math.max(0, Math.floor((mn - step) / step) * step) : 0; top = Math.ceil(mx / step) * step || 1; Y = y => H - (y - bot) / (top - bot) * H;
  }
  let o = '', lab = '';
  const gap = H * step / Math.abs(top - bot); // 格線間距（px）：太擠就隔一條標一次，最上面那條不標，免得疊字
  let k = 0;
  for (let g = Math.min(top, bot); g <= Math.max(top, bot) + 1e-9; g += step, k++) {
    const y = Y(g); o += `<line x1="0" x2="${W}" y1="${y.toFixed(1)}" y2="${y.toFixed(1)}" stroke="var(--line)" stroke-width="1"/>`;
    if (y < 8 || y > H - 1 || (gap < 20 && k % 2)) continue;
    lab += `<text x="3" y="${(y - 3).toFixed(1)}" fill="#c8c8c8" font-size="9" stroke="#000" stroke-opacity=".6" stroke-width="2.5" paint-order="stroke">${fmt(g)}</text>`;
  }
  ln.forEach((x, i) => { const y = Math.max(0, Math.min(H - 2, Y(v[i]))); o += `<rect x="${X(x[0]).toFixed(1)}" y="${y.toFixed(1)}" width="${Math.max(1, X(x[1]) - 1).toFixed(1)}" height="${(H - y).toFixed(1)}" rx="1.5" fill="${col}"/>`; });
  if (avg != null) o += `<line x1="0" x2="${W}" y1="${Y(avg).toFixed(1)}" y2="${Y(avg).toFixed(1)}" stroke="#fff" stroke-opacity=".75" stroke-width="1" stroke-dasharray="4 3"/>`;
  o += lab;
  const tm = [1, 2, 5, 10, 15, 20, 30, 60, 120].find(s => T / s <= 5) || 240;
  for (let m = 0; m < T - tm * .45; m += tm) o += `<text x="${X(m * 60).toFixed(1)}" y="${H + 13}" fill="#9c9c9c" font-size="9" text-anchor="${m ? 'middle' : 'start'}">${mClock(m)}</text>`;
  o += `<text x="${W}" y="${H + 13}" fill="#9c9c9c" font-size="9" text-anchor="end">${mClock(T)}</text>`;
  return `<svg class="wo-svg" viewBox="0 0 ${W} ${H + 16}" preserveAspectRatio="none">${o}</svg>`;
}
function swimCharts(a) {
  const n = S.an?.[a.id]; if (!n) return '';
  const pool = n.pool || a.poolLength || null, ln = pool ? (n.ln || []).filter(x => x[1] > 5) : [], hs = n.hse?.some(x => x > 30) ? n.hse : null;
  if (ln.length < 4 && !hs) return '';
  const T = Math.max(n.ss?.el || 0, ...ln.map(x => x[0] + x[1]), (hs?.length || 0) * 15) / 60;
  const head = (t, cells) => `<div class="ch-h"><b>${t}</b>${cells.filter(c => c[1] != null).map(([k, v]) => `<span><em>${v}</em>${k}</span>`).join('')}</div>`;
  const out = [], P = x => x[1] / pool * 100, withS = ln.filter(x => x[2] > 0);
  if (ln.length >= 4) {
    const pace = paceOf(a), best = Math.min(...ln.map(P));
    out.push(head('配速', [['平均', pace ? mmss(pace) + ' /100m' : null], ['最佳', mmss(best) + ' /100m']]) + lenBars(ln, P, { col: '#338ced', T, inv: true, fmt: mmss, avg: pace || null }));
  }
  if (withS.length >= 4) { const spl = withS.reduce((s, x) => s + x[2], 0) / withS.length; out.push(head('划水數', [['平均', spl.toFixed(1) + ' /趟']]) + lenBars(withS, x => x[2], { col: '#e76624', T, avg: spl })); }
  if (hs) out.push(head('心率', [['平均', a.avgHr ? a.avgHr + ' bpm' : null], ['最大值', a.maxHr ? a.maxHr + ' bpm' : null]]) + actHill(hs, { col: HR_HEX, T, lo0: null, gap: true }));
  if (withS.length >= 4) { const sw = withS.map(x => x[1] + x[2]), av = sw.reduce((s, x) => s + x, 0) / sw.length; out.push(head('SWOLF', [['平均', Math.round(n.ss?.swolf ?? av)]]) + lenBars(withS, x => x[1] + x[2], { col: '#c43ad6', T, lo0: null, avg: av })); }
  return out.map(x => `<div class="ch">${x}</div>`).join('') + (ln.length >= 4 ? '<p class="small muted" style="margin:6px 0 0">每一根長條是一趟（池長），中間空白是休息；白色虛線是平均。</p>' : '');
}
function woFitNote(a) { // 還沒有實際曲線：說明原因，帳號版可以按一下馬上分析
  const st = S.an?.[a.id];
  return `<p class="small muted" style="line-height:1.6">${st?.err ? `手錶檔案分析失敗：${esc(st.why || '原因不明')}` : '實際功率和心率曲線，要等手錶檔案分析完才會出現。'}</p>${fitBtn(a)}`;
}
function woCard(p, a) { // 課表詳細頁用：大圖＋（練完的話）實際線與達標組數
  if (!p?.wo) { const t = woFromText(p); if (t) return swimTxtCard(p, t, a); const b = woFromTextBR(p); return b ? brTxtCard(p, b, a) : ''; }
  const act = woActual(p.sport, a), c = cfg(), w = p.wo, cells = [];
  const { note } = woCalc(p.sport, w), tgt = (note.split('\n').find(l => l.includes('@')) || '').split('@')[1]?.split('（')[0]?.trim();
  if (tgt) cells.push(['主課目標', tgt]);
  const R = a ? woSets(p.sport, w, a, act) : { src: '', sets: [] }, ca = a ? cfgAt(a.date) : c, nSets = Math.max(1, +w.sets || 1);
  const fmtV = x => p.sport === 'bike' ? `${Math.round(x * ca.ftp / 100)} W` : `${mmss(ca.runT * 100 / x)}/km`;
  let setTable = '';
  if (a) {
    if (!w.z && R.sets.length && nSets > 1) {
      const J = R.sets.map(x => woJudge(x, w, +w.work)), av = R.sets.reduce((x, y) => x + y.avg, 0) / R.sets.length;
      const tgt = w.lo ? woTarget(p.sport, w, ca) : '—', clk = sec => mClock(sec / 60);
      if (w.lo && !cells.some(x => x[0] === '主課目標')) cells.push(['目標', tgt]);
      cells.push(['目標組數', `${nSets} 組`], ['辨識組數', `${R.sets.length} 組`], ['完成組數', `${J.filter(x => x.full).length} 組`], ['達標組數', `${J.filter(x => x.ok).length}/${nSets}`], ['主課平均', fmtV(av)]);
      const pause = R.sets.some(x => x.e0 != null && Math.abs(x.e0 - x.i * 15) >= 10);
      setTable = `<div class="wo-sets-wrap"><table class="tight wo-sets"><tr><th>組</th><th>開始–結束</th><th>平均</th><th>目標</th><th>偏差</th><th>判定</th></tr>${R.sets.map((x, k) => { const j = J[k]; return `<tr class="${j.ok ? '' : 'miss'}"><td>${k + 1}${x.lap ? `<br><small class="muted">第 ${x.lap} 圈</small>` : ''}</td><td>${clk(x.i * 15)}–${clk(x.i * 15 + x.t)}${pause && x.e0 != null ? `<br><small class="muted">手錶 ${clk(x.e0)}</small>` : ''}<br><small class="muted">${mClock(x.t / 60)}</small></td><td>${x.w && p.sport === 'bike' ? `${x.w} W` : fmtV(x.avg)}</td><td>${tgt}</td><td>${j.dev == null ? '—' : j.dev === 0 ? '範圍內' : `${j.dev > 0 ? '+' : ''}${j.dev.toFixed(1)}%`}</td><td class="${j.ok ? 'good' : 'warn'}">${j.txt}</td></tr>`; }).join('')}${R.sets.length < nSets ? `<tr><td colspan="6" class="muted">只辨識到 ${R.sets.length} 組；第 ${R.sets.length + 1}–${nSets} 組在曲線上找不到和課表長度相近的高強度段</td></tr>` : ''}</table></div>
        ${R.extra.length ? `<p class="small muted">另外有 ${R.extra.length} 段高強度沒有算進課表組數：${R.extra.map(x => `${clk(x.i * 15)} 起 ${mClock(x.t / 60)}（${x.w ? x.w + ' W' : fmtV(x.avg)}）`).join('、')}</p>` : ''}
        <p class="small muted">偏差＝平均和目標範圍的差距（在範圍內算 0）；時間到每組的 80% 才算完成；完成而且平均落在目標下限 −3% 到上限 +5% 之間才算達標。開始、結束是運動時間（不含暫停）${pause ? '，「手錶」是含暫停的經過時間' : ''}。</p>`;
    } else if (p.sport === 'bike' && a.np) cells.push(['標準化功率 NP', `${a.np}W`]);
  }
  const hrs = a ? woHrSeries(a) : null, segs = a ? woAlign(p.sport, w, act, a) : null, T = woT(p.sport, w, act, a, segs);
  const hrLeg = hrs ? `<div class="wo-leg"><span><i style="background:${HR_HEX}"></i>心率</span>${(h => !h ? '' : `<span>平均 ${h.v}</span>` + (h.part ? `<span>（${h.m} 分鐘有訊號）</span>` : ''))(avgHrShow(a))}${a.maxHr ? `<span>最高 ${a.maxHr}</span>` : ''}</div>` : '';
  return `<div class="wo-card">${woSvg(p.sport, w, { act, h: 140, T, noAxis: !!hrs, segs })}${hrs ? woHrSvg(a, T) : ''}${WO_LEG}${act ? `<span>— ${act.k}</span>` : ''}</div>${hrLeg}
    ${cells.length ? `<div class="wo-kv">${cells.map(([k, v]) => `<div>${k}<b>${esc(v)}</b></div>`).join('')}</div>` : ''}
    ${setTable}
    ${R.src ? `<p class="small muted">${R.src === 'laps' ? '每一組依手錶的分圈（Garmin Lap）辨識：照順序取時間接近課表每組長度的分圈，休息、熱身、緩和的分圈不算。' : (R.how === 'win' ? `<b>自動辨識</b>：${esc(R.why || '這次沒有可用的分圈。')}照課表每組的長度，在整條功率曲線上找出平均最高、互不重疊的區段，再照時間順序排好；組間休息比預定長或短、組內功率上下起伏都不影響，頭尾明顯掉功率的地方會切掉。每一組的範圍標在上面的功率圖上。` : `<b>自動辨識</b>：${esc(R.why || '這次沒有可用的分圈。')}先找出整條功率曲線上所有高強度平台，再照時間順序和課表的組數、每組長度、組間休息比對，所以熱身比預定長或短都不影響。每一組的範圍標在上面的功率圖上。`)}${segs?.aligned ? '<span>方塊已對齊實際每一組開始的時間。</span>' : ''}</p>` : ''}
    ${a && act?.hr ? '<p class="small muted">這次沒有功率數據（外騎沒裝功率計），白線改用心率，顏色跟心率區間對應。</p>' : ''}${a && act && !act.hr && nSets > 1 && !w.z && !R.src ? '<p class="small muted">找不到和課表對得上的組數（分圈或功率／配速資料不夠），所以不判斷達標組數。</p>' : ''}</div>`;
}
/* ---------- 室外騎：路線名稱＋參考路線（從騎過的 GPS 紀錄選） ---------- */
function rideRoutes() { return S.acts.filter(a => a.sport === 'bike' && S.an?.[a.id]?.route).sort((x, y) => y.date.localeCompare(x.date)).slice(0, 40); }
function namedRoutes() { const m = new Map(); for (const p of allPlan()) if (p.routeName && p.routeRef && !m.has(p.routeName)) m.set(p.routeName, p.routeRef); return m; }
let setOut = () => {};
function routeWire(p) {
  const sp = $('#f-sport'), box = $('#routeBox'), sel = $('#f-rref'), mapEl = $('#fRouteMap');
  const named = namedRoutes();
  $('#rnames').innerHTML = [...named.keys()].map(n => `<option value="${esc(n)}">`).join('');
  sel.innerHTML = '<option value="">不指定</option>' + rideRoutes().map(a => `<option value="${a.id}" ${p?.routeRef === a.id ? 'selected' : ''}>${md(a.date)} ${esc(a.name)} · ${km(a.distance)}km · ↑${a.elev || 0}m</option>`).join('');
  let map = null;
  const show = async () => {
    const a = S.acts.find(x => x.id === sel.value);
    if (map) { map.remove(); map = null; }
    mapEl.hidden = !a; mapEl.innerHTML = '';
    if (a) { await drawRoute(a, mapEl, null); }
  };
  setOut = on => { $('#fOut').querySelectorAll('button').forEach(b => b.classList.toggle('on', (b.dataset.out === '1') === on)); box.hidden = !on; };
  $('#fOut').onclick = e => { const b = e.target.closest('[data-out]'); if (b) setOut(b.dataset.out === '1'); };
  const vis = () => { $('#outWrap').hidden = sp.value !== 'bike'; };
  sp.addEventListener('change', vis); vis();
  sel.onchange = show;
  $('#f-rname').addEventListener('change', () => { const r = named.get($('#f-rname').value.trim()); if (r && !sel.value) { sel.value = r; show(); } });
  if (p?.routeRef) show();
}
/* ---------- 常用課表：組數 × 時間 × 強度，自動算瓦數／配速／心率 ---------- */
const WO_TPL = [
  { sport: 'bike', title: '挪威4*4', sets: 4, work: 4, rest: 3, wu: 15, cd: 10, lo: 105, hi: 115 },
  { sport: 'bike', title: '長間歇4*16', sets: 4, work: 16, rest: 4, wu: 15, cd: 10, lo: 88, hi: 94 },
  { sport: 'bike', title: '甜蜜點3*15', sets: 3, work: 15, rest: 5, wu: 15, cd: 10, lo: 88, hi: 93 },
  { sport: 'bike', title: '閾值2*20', sets: 2, work: 20, rest: 5, wu: 15, cd: 10, lo: 95, hi: 100 },
  { sport: 'bike', title: 'VO2max 5*5', sets: 5, work: 5, rest: 5, wu: 15, cd: 10, lo: 106, hi: 120 },
  { sport: 'bike', title: 'Z2 耐力騎', sets: 1, work: 120, rest: 0, wu: 0, cd: 0, lo: 56, hi: 75 },
  { sport: 'bike', title: '外騎長騎 Z2', sets: 1, work: 240, rest: 0, wu: 0, cd: 0, lo: 56, hi: 75 },
  { sport: 'bike', title: '外騎節奏騎2*30', sets: 2, work: 30, rest: 10, wu: 20, cd: 15, lo: 76, hi: 90 },
  { sport: 'bike', title: '外騎爬坡5*6', sets: 5, work: 6, rest: 5, wu: 20, cd: 15, lo: 95, hi: 105 },
  { sport: 'bike', title: '比賽配速 3*40', sets: 3, work: 40, rest: 10, wu: 20, cd: 15, lo: 68, hi: 75 },
  { sport: 'run', title: '輕鬆跑 Z2', sets: 1, work: 50, rest: 0, wu: 0, cd: 0, z: 2 },
  { sport: 'run', title: '節奏跑3*10', sets: 3, work: 10, rest: 2, wu: 15, cd: 10, lo: 95, hi: 100 },
  { sport: 'run', title: '間歇6*3', sets: 6, work: 3, rest: 2, wu: 15, cd: 10, lo: 105, hi: 110 },
  { sport: 'run', title: '閾值跑2*15', sets: 2, work: 15, rest: 3, wu: 15, cd: 10, lo: 98, hi: 102 },
  { sport: 'run', title: '長距離跑 Z2', sets: 1, work: 100, rest: 0, wu: 0, cd: 0, z: 2 },
  { sport: 'swim', title: 'CSS 10*100', sets: 10, work: 100, rest: 0.33, wu: 10, cd: 5, lo: 98, hi: 102 },
];
function woCalc(sport, w) {
  const c = cfg(), r = x => Math.round(x), n = v => +v || 0;
  const sets = Math.max(1, n(w.sets)), work = n(w.work), rest = n(w.rest), wu = n(w.wu), cd = n(w.cd);
  let target = '', workMin = work;
  if (w.z) { const b = hrBounds(); target = `心率 ${b[w.z - 1]}–${b[w.z]}（Z${w.z} 儲備心率）`; }
  else if (sport === 'bike' && w.lo) target = `${r(c.ftp * w.lo / 100)}–${r(c.ftp * (w.hi || w.lo) / 100)}W（${w.lo}–${w.hi || w.lo}% FTP ${c.ftp}）`;
  else if (sport === 'run' && w.lo) target = `配速 ${mmss(c.runT * 100 / (w.hi || w.lo))}–${mmss(c.runT * 100 / w.lo)}/km（閾值 ${c.runThresholdPace}）`;
  else if (sport === 'swim' && w.lo) target = `每 100m ${mmss(c.css * 100 / (w.hi || w.lo))}–${mmss(c.css * 100 / w.lo)}（CSS ${c.cssPer100m}）`;
  if (sport === 'swim') workMin = work / 100 * c.css / 60;
  const total = r(wu + sets * workMin + Math.max(0, sets - 1) * rest + cd);
  const restTxt = rest ? (rest < 1 ? `${r(rest * 60)} 秒` : `${rest} 分`) : '';
  const main = sets > 1 ? `${sets} 組 × ${work}${sport === 'swim' ? 'm' : ' 分'}${target ? ' @ ' + target : ''}${restTxt ? `，組間休息 ${restTxt}` : ''}` : `${work}${sport === 'swim' ? 'm' : ' 分'}${target ? ' @ ' + target : ''}`;
  const note = [wu ? `熱身 ${wu} 分` : '', main, cd ? `緩和 ${cd} 分` : ''].filter(Boolean).join('\n');
  return { total, note };
}
function woRead() {
  if ($('#woBox')?.hidden) return null;
  const v = id => $('#' + id).value, o = { sets: +v('w-sets') || 1, work: +v('w-work') || 0, rest: +v('w-rest') || 0, wu: +v('w-wu') || 0, cd: +v('w-cd') || 0 };
  if ($('#woBox').dataset.z) o.z = +$('#woBox').dataset.z; else { o.lo = +v('w-lo') || 0; o.hi = +v('w-hi') || o.lo; }
  return o.work ? o : null;
}
function woWire(p) {
  const box = $('#woBox'), sp = $('#f-sport');
  const fill = w => { for (const k of ['sets', 'work', 'rest', 'wu', 'cd', 'lo', 'hi']) $('#w-' + k).value = w[k] ?? ''; if (w.z) box.dataset.z = w.z; else delete box.dataset.z; box.hidden = false; upd(); };
  const upd = (writeNote = true) => {
    const s = sp.value, w = woRead(); if (!w) { $('#woOut').textContent = ''; $('#woChart').innerHTML = ''; return; }
    $('#w-wl').textContent = s === 'swim' ? '每組（公尺）' : '每組（分）';
    $('#w-il').textContent = box.dataset.z ? `心率區間 Z${box.dataset.z}` : s === 'bike' ? '強度 %FTP' : s === 'run' ? '強度 %閾值速度' : s === 'swim' ? '強度 %CSS 速度' : '強度 %';
    $('#w-lo').closest('label').style.display = box.dataset.z ? 'none' : '';
    const { total, note } = woCalc(s, w);
    $('#woOut').innerHTML = `總共約 <b>${total} 分</b><br>${esc(note).replace(/\n/g, '<br>')}`;
    $('#woChart').innerHTML = woSvg(s, w);
    if (writeNote) $('#f-note').value = note;
    const st = $('#f-time').value; if (st) { const [h, m] = st.split(':').map(Number), e = h * 60 + m + total; $('#f-end').value = `${String(Math.floor(e / 60) % 24).padStart(2, '0')}:${String(e % 60).padStart(2, '0')}`; }
  };
  const chips = () => {
    const list = WO_TPL.map((t, i) => [t, i]).filter(([t]) => t.sport === sp.value);
    $('#tplWrap').hidden = !['bike', 'run', 'swim'].includes(sp.value);
    $('#tpls').innerHTML = list.map(([t, i]) => `<button type="button" class="tpl tpl-${t.sport}" data-tpl="${i}">${esc(t.title)}</button>`).join('') + '<button type="button" class="tpl" data-tpl="custom">＋ 自訂課表</button>';
    document.querySelectorAll('.tpl').forEach(b => b.onclick = () => {
      document.querySelectorAll('.tpl').forEach(x => x.classList.toggle('on', x === b));
      if (b.dataset.tpl === 'custom') { const d = { bike: { lo: 90, hi: 100, work: 5 }, run: { lo: 95, hi: 100, work: 5 }, swim: { lo: 95, hi: 100, work: 100, rest: 0.25 } }[sp.value] || {}; return fill({ sets: 4, rest: 3, wu: 15, cd: 10, ...d }); }
      const t = WO_TPL[+b.dataset.tpl]; $('#f-title').value = t.title; fill(t); if (t.sport === 'bike') setOut(/外騎|比賽/.test(t.title));
    });
  };
  chips();
  box.querySelectorAll('input').forEach(i => i.addEventListener('input', () => upd()));
  sp.addEventListener('change', () => { chips(); if (!['bike', 'run', 'swim'].includes(sp.value)) box.hidden = true; else upd(); }); $('#f-time').addEventListener('change', () => upd());
  routeWire(p);
  if (p?.wo) { for (const k of ['sets', 'work', 'rest', 'wu', 'cd', 'lo', 'hi']) $('#w-' + k).value = p.wo[k] ?? ''; if (p.wo.z) box.dataset.z = p.wo.z; upd(false); }
}
const PF_ICON = { swim: '🏊', bike: '🚴', run: '🏃', strength: '🏋️', rest: '😴', other: '➕' };
function openPlanForm(p, init = {}) {
  if (!p && !init.sport) { openSheet(`<h3>新增課表${init.date ? ` <small class="muted" style="font-size:14px;font-weight:500">${md(init.date)}（${wday(init.date)}）</small>` : ''}</h3>
    <p class="small muted" style="margin:0 0 12px">選項目手動新增，或選「休息日」；教練傳的 LINE 課表可以一次貼上好幾堂。</p>
    <div class="pf-pick">${Object.entries(SPORTS).map(([k, sp]) => `<button type="button" data-pfs="${k}" style="--sc:${sp.hex}"><span>${PF_ICON[k] || '•'}</span>${sp.name}</button>`).join('')}</div>
    <div class="row-btns"><button class="btn ghost" id="pastePlan">📋 貼上 LINE 課表（一次排好幾堂）</button><button class="btn ghost" data-close>取消</button></div>`); document.querySelectorAll('[data-pfs]').forEach(b => b.onclick = () => openPlanForm(null, { ...init, sport: b.dataset.pfs })); return; }
  const sport0 = p?.sport || init.sport || 'bike';
  const opts = sel => Object.entries(SPORTS).map(([k, s]) => `<option value="${k}" ${k === sel ? 'selected' : ''}>${s.name}</option>`).join('');
  const alts = MAIN4.map(k => `<label class="chk"><input type="checkbox" name="alt" value="${k}" ${(p?.alt || []).includes(k) ? 'checked' : ''}>${SPORTS[k].name}</label>`).join('');
  const m0 = +p?.mins || 0;
  openSheet(`<h3>${p ? '編輯課表' : '新增課表'}</h3>${mode() === 'coach' || window.ACCT_STUDENT ? '<p class="small muted" style="margin:0 0 8px">會存進學生的課表，學生馬上看得到。</p>' : ''}
    <div class="pf-sp" id="pfSp">${Object.entries(SPORTS).map(([k, sp]) => `<button type="button" data-pfsw="${k}" class="${k === sport0 ? 'on' : ''}" style="--sc:${sp.hex}">${PF_ICON[k]}<small>${sp.name}</small></button>`).join('')}</div>
    <form class="form pf" id="planForm">
      <select id="f-sport" name="sport" hidden>${opts(sport0)}</select>
      <label class="full">標題<input id="f-title" name="title" required value="${esc(p?.title || '')}" placeholder="例：挪威 4×4、Z2 長騎"></label>
      <label>日期<input type="date" id="f-date" name="date" value="${p?.date || init.date || todayStr()}" required></label>
      <label>開始時間<input type="time" id="f-time" name="time" value="${p?.time || '06:30'}"></label>
      <input type="hidden" id="f-end" name="end" value="${p?.end || ''}">
      <div class="full pf-plan"><div class="pf-h">計畫</div>
        <div class="pf-g"><label>時長<span class="pf-dur"><input type="number" inputmode="numeric" id="f-dh" min="0" max="12" value="${m0 ? Math.floor(m0 / 60) : ''}" placeholder="0">時<input type="number" inputmode="numeric" id="f-dm" min="0" max="59" value="${m0 ? m0 % 60 : ''}" placeholder="0">分</span></label>
        <label>距離（km）<input type="number" inputmode="decimal" id="f-km" name="km" min="0" step="any" value="${p?.km ?? ''}" placeholder="選填"></label>
        <div class="pf-tss"><span>預估 TSS</span><b id="pfTss">–</b><small id="pfEnd"></small></div></div></div>
      <details class="full pf-sec" id="tplWrap" ${p ? '' : 'open'}><summary>課表庫 <small class="muted">選一個自動帶入，數字都能改</small></summary><div class="tpls" id="tpls"></div></details>
      <div class="full wo" id="woBox" ${p?.wo ? '' : 'hidden'}><div class="pf-h">結構化課表</div>
        <div class="wo-g"><label>組數<input type="number" inputmode="numeric" id="w-sets" min="1" max="50"></label>
        <label><span id="w-wl">每組（分）</span><input type="number" inputmode="decimal" id="w-work" min="0" step="any"></label>
        <label>組間休息（分）<input type="number" inputmode="decimal" id="w-rest" min="0" step="any"></label>
        <label>熱身（分）<input type="number" inputmode="decimal" id="w-wu" min="0" step="any"></label>
        <label>緩和（分）<input type="number" inputmode="decimal" id="w-cd" min="0" step="any"></label>
        <label><span id="w-il">強度 %FTP</span><span class="wo-r"><input type="number" inputmode="numeric" id="w-lo">–<input type="number" inputmode="numeric" id="w-hi"></span></label></div>
        <div class="wo-out" id="woOut"></div><div id="woChart"></div></div>
      <div class="full" id="outWrap"><div class="seg2" id="fOut"><button type="button" data-out="0" class="${p?.outdoor ? '' : 'on'}">🏠 室內訓練台</button><button type="button" data-out="1" class="${p?.outdoor ? 'on' : ''}">🚴 室外騎</button></div>
        <div id="routeBox" ${p?.outdoor ? '' : 'hidden'} style="margin-top:10px">
          <label class="small muted" style="display:block">路線名稱<input id="f-rname" value="${esc(p?.routeName || '')}" placeholder="例：環大台北、風櫃嘴、北宜" list="rnames"></label><datalist id="rnames"></datalist>
          <label class="small muted" style="display:block;margin-top:8px">參考路線（選一次騎過的，地圖會畫出來）<select id="f-rref"></select></label>
          <div id="fRouteMap" class="route-map" hidden style="height:220px"></div></div></div>
      <label class="full">說明（可直接從 LINE 複製貼上）<textarea id="f-note" name="note">${esc(p?.note || '')}</textarea></label>
      <details class="full pf-sec"><summary>進階</summary><div class="small muted" style="margin-top:6px">也算完成的項目（例如「輕鬆跑或輕鬆游」就再勾游泳）</div><div class="chks">${alts}</div></details>
    </form><div class="row-btns pf-foot"><button class="btn" id="savePlan">儲存</button><button class="btn ghost" data-close>取消</button></div>`);
  woWire(p);
  const durM = () => (+$('#f-dh').value || 0) * 60 + (+$('#f-dm').value || 0);
  const setDur = m => { m = Math.round(m || 0); $('#f-dh').value = m ? Math.floor(m / 60) : ''; $('#f-dm').value = m ? m % 60 : ''; };
  const refresh = () => {
    const sp = $('#f-sport').value, wo = woRead(), m = durM(), t = typeof planTss === 'function' ? Math.round(planTss({ sport: sp, mins: m, wo })) : 0;
    $('#pfTss').textContent = t || '–';
    const st = $('#f-time').value; if (st && m) { const [h, mi] = st.split(':').map(Number), e = h * 60 + mi + m; $('#f-end').value = `${String(Math.floor(e / 60) % 24).padStart(2, '0')}:${String(e % 60).padStart(2, '0')}`; $('#pfEnd').textContent = `約 ${$('#f-end').value} 結束`; } else $('#pfEnd').textContent = '';
    $('#outWrap').hidden = sp !== 'bike'; document.querySelector('.pf-plan').hidden = sp === 'rest';
    if (sp === 'rest' && !$('#f-title').value) $('#f-title').value = '休息';
  };
  // 選課表庫或改結構化課表 → 時長跟著更新
  const fromWo = () => { const wo = woRead(); if (wo) setDur(woCalc($('#f-sport').value, wo).total); refresh(); };
  $('#woBox').addEventListener('input', fromWo); $('#tpls').addEventListener('click', () => setTimeout(fromWo, 0));
  ['f-dh', 'f-dm', 'f-time'].forEach(id => $('#' + id).addEventListener('input', refresh));
  document.querySelectorAll('[data-pfsw]').forEach(b => b.onclick = () => {
    document.querySelectorAll('[data-pfsw]').forEach(x => x.classList.toggle('on', x === b));
    const sel = $('#f-sport'); sel.value = b.dataset.pfsw; sel.dispatchEvent(new Event('change')); refresh();
  });
  if (!m0 && p?.wo) fromWo(); else refresh();
  $('#savePlan').onclick = async () => {
    const fd = new FormData($('#planForm')), f = Object.fromEntries(fd);
    f.sport = $('#f-sport').value;
    if (!f.title) { const t = $('#f-title'); t.focus(); return toast('請填標題'); }
    if (!f.date) return toast('請選日期');
    const mins = durM() || null;
    if (mins && mins > 720) return toast('時長超過 12 小時，請確認一下');
    const btn = $('#savePlan'); btn.disabled = true; btn.textContent = '儲存中…';
    const st = f.time || null, en = st && mins ? $('#f-end').value : null;
    const item = { id: p?.id || ('m' + Date.now().toString(36)), date: f.date, time: st, end: en, mins, sport: f.sport,
      alt: fd.getAll('alt').filter(x => x !== f.sport), title: f.title.trim(), note: f.note || '', src: mode() === 'coach' ? 'coach' : ghCfg() ? 'manual' : 'local' };
    if (+f.km > 0) item.km = +f.km;
    const wo = woRead(); if (wo) item.wo = wo;
    if (f.sport === 'bike' && $('#fOut .on')?.dataset.out === '1') { item.outdoor = true; const rn = $('#f-rname').value.trim(), rr = $('#f-rref').value; if (rn) item.routeName = rn; if (rr) item.routeRef = rr; }
    try { await upsertPlan(item); closeSheet(); } catch (e) { btn.disabled = false; btn.textContent = '儲存'; toast(e.message); }
  };
}

/* ---------- 紀錄 ---------- */
/* ---------- 紀錄：運動分類＋（收起來的）進階篩選：日期、關鍵字、室內外、RPE、異常 ---------- */
S.logQ = { from: '', to: '', kw: '', io: '', rpe: '', dq: false };
const isIndoorAct = a => !!a.trainer || /indoor|virtual|treadmill|lap_swimming|strength|hiit|yoga|breath/.test(a.type || '') || a.sport === 'strength';
function logList() {
  const f = S.logFilter, q = S.logQ, kw = q.kw.trim().toLowerCase();
  return S.acts.filter(a => (f === 'all' || (f === 'other' ? !MAIN4.includes(a.sport) : a.sport === f))
    && (!q.from || a.date >= q.from) && (!q.to || a.date <= q.to)
    && (!kw || `${a.name} ${a.desc || ''} ${a.type || ''} ${dayView(a.date).rows.find(r => r.a?.id === a.id)?.p.title || ''}`.toLowerCase().includes(kw))
    && (!q.io || (q.io === 'in') === isIndoorAct(a))
    && (!q.rpe || (q.rpe === 'yes') === !!feelOf(a.id)?.r)
    && (!q.dq || dqFlagged(a)));
}
function renderLogList() {
  const list = logList(), byM = {};
  for (const a of list) (byM[a.date.slice(0, 7)] ||= []).push(a);
  let html = '';
  for (const [m, l] of Object.entries(byM).slice(0, 36)) html += `<div class="month">${m.slice(0, 4)} 年 ${+m.slice(5)} 月 <small>${l.length} 筆 · ${hrs(l.reduce((s, a) => s + a.moving, 0))} 小時 · TSS ${Math.round(l.reduce((s, a) => s + (dq(a).skip ? 0 : tss(a)), 0))}</small></div>${l.slice(0, 200).map(a => actRow(a)).join('')}`;
  const tot = list.reduce((s, a) => s + a.moving, 0), n = Object.values(S.logQ).filter(Boolean).length;
  const box = $('#logList'); if (!box) return;
  box.innerHTML = `<h2>訓練紀錄 <small>${list.length} 筆 · ${hrs(tot)} 小時${n ? ' · 已套用篩選' : ''}</small></h2>${html || `<div class="empty">${n || S.logFilter !== 'all' ? '沒有符合篩選的紀錄。' : '沒有紀錄。'}</div>`}`;
}
function renderLog() {
  const f = S.logFilter, q = S.logQ, n = Object.values(q).filter(Boolean).length;
  const btns = [['all', '全部'], ...sportsShown().map(s => [s, SPORTS[s].name]), ['other', '其他']].map(([k, nm]) => `<button data-filter="${k}" class="${f === k ? 'on' : ''}">${nm}</button>`).join('');
  const sel = (k, opts) => `<select data-lq="${k}">${opts.map(([v, t]) => `<option value="${v}"${q[k] === v ? ' selected' : ''}>${t}</option>`).join('')}</select>`;
  $('#tab-log').innerHTML = `${sampleBanner()}${mode() === 'garmin' && fileSrc() && !gKey() && !gLinked() && !S.meta.ownerLinked && !window.ACCT_STUDENT ? '<button class="btn ghost" id="logImport" style="width:100%;margin-bottom:10px">⌚ 上傳手錶檔案（COROS、Polar、Apple Watch…）</button>' : ''}<div class="filters">${btns}</div>
    <details class="log-q"${n ? ' open' : ''}><summary>篩選${n ? `（${n}）` : ''}</summary><div class="log-qg">
      <input type="search" data-lq="kw" placeholder="搜尋名稱、課表、備註" value="${esc(q.kw)}" enterkeyhint="search">
      <label>從<input type="date" data-lq="from" value="${q.from}"></label><label>到<input type="date" data-lq="to" value="${q.to}"></label>
      ${sel('io', [['', '室內＋室外'], ['in', '只看室內'], ['out', '只看室外']])}${sel('rpe', [['', 'RPE 不限'], ['yes', '已填 RPE'], ['no', '還沒填 RPE']])}
      <label class="chk"><input type="checkbox" data-lq="dq"${q.dq ? ' checked' : ''}>只看資料異常</label>
      ${n ? '<button class="btn ghost" id="lqClear" type="button">清除篩選</button>' : ''}</div></details>
    <div class="card" id="logList"></div>`;
  renderLogList();
  document.querySelectorAll('[data-lq]').forEach(el => el.addEventListener(el.type === 'search' ? 'input' : 'change', () => {
    S.logQ[el.dataset.lq] = el.type === 'checkbox' ? el.checked : el.value; renderLogList();
    const sm = $('.log-q summary'), k = Object.values(S.logQ).filter(Boolean).length; if (sm) sm.textContent = `篩選${k ? `（${k}）` : ''}`;
  }));
  $('#lqClear')?.addEventListener('click', () => { S.logQ = { from: '', to: '', kw: '', io: '', rpe: '', dq: false }; renderLog(); });
}

function openAct(id, planId) {
  const a = S.acts.find(x => String(x.id) === String(id));
  const p = allPlan().find(x => String(x.id) === String(planId)) || (a && dayView(a.date).rows.find(r => r.a && String(r.a.id) === String(a.id))?.p); // 從紀錄進來也找配對的課表
  if (!a && p) return openPlanDetail(p);
  if (!a) return;
  const c = cfg(), pace = paceOf(a), cells = [];
  const cell = (k, v) => v != null && v !== '' && cells.push(`<div class="tile"><div class="k">${k}</div><div class="v" style="font-size:18px">${v}</div></div>`);
  const q = dq(a), I = intensity(a), PW = a.sport === 'run' ? '跑步' : '';
  const flag = f => q.bad[f] ? ' <small class="dq-t">異常</small>' : '';
  cell('運動時間', a.moving > 0 ? dur(a.moving) : '—');
  if (a.elapsed && a.elapsed - a.moving >= 60) cell('經過時間<small>含暫停</small>', dur(a.elapsed));
  if (a.distance) cell('距離', distStr(a) + flag('distance'));
  if (a.sport === 'run' && pace) cell('平均配速', `${mmss(pace)}/km`);
  if (a.sport === 'swim' && pace) cell('平均配速', `${mmss(pace)}/100m`);
  if (a.sport === 'bike' && a.distance && a.moving && !q.bad.distance) cell('均速', `${(a.distance / a.moving * 3.6).toFixed(1)} km/h`);
  const hrS = avgHrShow(a); if (hrS) cell(hrS.part ? `平均心率<small>有訊號的 ${hrS.m} 分鐘</small>` : '平均心率', hrS.v + flag('hr')); cell('最高心率', a.maxHr);
  if (['bike', 'run'].includes(a.sport)) {
    if (a.avgW) cell(`${PW}平均功率 AVG`, `${a.avgW} W` + flag('power'));
    if (a.np) cell(`${PW}標準化功率 NP`, `${a.np} W` + flag('power'));
  }
  if (['bike', 'run', 'swim'].includes(a.sport)) cell(ifLabel(a.sport), I.if != null ? I.if.toFixed(2) : '—');
  if (a.cad && a.sport === 'bike') cell('踏頻', `${a.cad} rpm`);
  if (a.cad && a.sport === 'run') cell('步頻', `${a.cad} spm`);
  if (a.elev) cell('爬升', `${a.elev} m`);
  if (a.kj) cell('做功', `${a.kj} kJ`);
  if (a.cal) cell('熱量<small>手錶估算</small>', `${a.cal} kcal`);
  cell('訓練壓力 TSS', q.skip ? '—' : Math.round(I.tss));
  const calcNote = `<div class="small muted calc-note">${['bike', 'run', 'swim'].includes(a.sport) ? `<div>${I.if != null ? `${ifLabel(a.sport)} ${I.if.toFixed(2)}：${esc(I.ifSrc)}。` : `${ifLabel(a.sport)}無法計算：${esc(I.ifWhy || '沒有適用的閾值')}。`}</div>` : ''}<div>TSS ${q.skip ? '—' : Math.round(I.tss)}：${esc(I.tssSrc)}${I.capped ? '（超過每小時 150 的上限，已截在 150）' : ''}。${I.tssNote ? esc(I.tssNote) : ''}</div>${I.base ? `<div>基準：${esc(I.base)}。</div>` : ''}${I.ref ? `<div>${esc(I.ref)}</div>` : ''}</div>`;
  let zones = '';
  const zo = zonesOf(a);
  if (zo) {
    const tot = zo.z.reduce((x, y) => x + y, 0) || 1, b = hrBounds(a.date), rh = restHrAt(a.date);
    zones = `<h2 style="font-size:14px;margin:16px 0 0">心率區間 <small class="muted">${zo.hrr ? `儲備心率（安靜 ${rh.v}、最大 ${c.maxHr}）` : 'Garmin 手錶區間'}</small></h2>
      <div class="zbar">${zo.z.map((s, i) => s ? `<i style="width:${s / tot * 100}%;background:${ZONE_HEX[i] || ZONE_HEX[4]}" title="Z${i + 1}"></i>` : '').join('')}</div>
      <table>${zo.z.map((s, i) => `<tr><td><span class="zone-name">Z${i + 1}</span>${zo.hrr ? `<span class="muted">${i ? b[i] : '<' + b[1]}${i ? '–' + (i === 4 ? b[5] : b[i + 1] - 1) : ''}</span>` : ''}</td><td>${dur(s)}</td><td>${Math.round(s / tot * 100)}%</td></tr>`).join('')}</table>`;
  }
  const wsR = p?.wo && !p.wo.z && +p.wo.sets > 1 ? woSets(p.sport, p.wo, a, woActual(p.sport, a)) : null;
  const marks = wsR?.sets.map((x, k) => ({ x0: x.i / 4, x1: (x.i + x.n) / 4, label: k + 1, ok: woJudge(x, p.wo, +p.wo.work).ok })) || null;
  const swim = a.sport === 'swim', swData = swim ? swimStats(a) : '', charts = swim ? swimCharts(a) : actCharts(a, marks), needFit = !charts && !swim && ['bike', 'run'].includes(a.sport) && /^g\d+$/.test(a.id);
  const chartsBox = charts || needFit ? `<h2 style="font-size:14px;margin:16px 0 0">圖表</h2>${charts || woFitNote(a)}` : '';
  const planNote = p ? `<h2 style="font-size:14px;margin:16px 0 6px">教練課表：${esc(p.title)}</h2>${woCard(p, a)}${p.note ? `<div class="note">${esc(p.note)}</div>` : ''}` : '';
  // 訓練詳情分成幾段，上方一排可以直接跳過去：摘要、課表比對、圖表、分圈、進階、感覺、附件（內容全部保留）
  const adv = proActDetail(a), hasLaps = /id="ad-laps"/.test(adv);
  const nav = [['ad-sum', '摘要'], planNote && ['ad-plan', '課表比對'], swData && ['ad-data', '數據'], chartsBox && ['ad-chart', '圖表'], hasLaps && ['ad-laps', '分圈'], (adv || zones) && ['ad-adv', '進階'], ['ad-feel', '感覺 RPE'], ['ad-att', '照片附件']].filter(Boolean);
  openSheet(`<div class="grab"></div><h3>${esc(a.name)}</h3>
    <div class="small muted">${a.date.replace(/-/g, '/')}（${wday(a.date)}）${a.start.slice(11, 16)} · ${SPORTS[a.sport]?.name || a.type}${a.device ? ' · ' + esc(a.device) : ''}</div>
    <nav class="ad-nav" aria-label="跳到">${nav.map(([id, n]) => `<button type="button" data-jump="${id}">${n}</button>`).join('')}</nav><div id="ad-sum"></div>
    ${q.why.length ? `<div class="banner dq-b" style="margin-top:12px"><b>這筆有資料異常，下面這些沒有算進統計：</b><ul>${q.why.map(w => `<li>${esc(w)}</li>`).join('')}</ul>${q.skip ? '整筆不列入分析，但紀錄保留。' : '其他正常的欄位（例如時間、心率）照常分析。'}原始資料沒有被修改，可以到 Garmin Connect 修正後重新同步。</div>` : ''}
    <div class="kv">${cells.join('')}</div>${calcNote}
    ${S.an?.[a.id]?.route ? '<div id="routeMap" class="route-map"></div><div class="wo-leg" id="routeLeg"></div>' : ''}
    ${!a.avgHr && a.sport !== 'strength' ? '<p class="small muted">這筆沒有心率數據（可能沒戴心率帶或手錶沒測到）。</p>' : ''}${planNote ? `<section id="ad-plan">${planNote}</section>` : ''}${swData ? `<section id="ad-data">${swData}</section>` : ''}${chartsBox ? `<section id="ad-chart">${chartsBox}</section>` : ''}<section id="ad-adv">${adv}${zones}</section>
    ${a.desc ? `<div class="note" style="margin-top:12px">${esc(a.desc)}</div>` : ''}
    <section id="ad-feel">${feelCard(a)}</section><section id="ad-att">${attachBox('a:' + a.id)}</section>
    <div class="row-btns">${a.sample ? '' : String(a.id).startsWith('g') ? `<a class="btn ghost" style="text-decoration:none" href="https://connect.garmin.com/modern/activity/${encodeURIComponent(String(a.id).slice(1))}" target="_blank" rel="noopener">Garmin</a>` : `<a class="btn ghost" style="text-decoration:none" href="https://www.strava.com/activities/${encodeURIComponent(a.id)}" target="_blank" rel="noopener">Strava</a>`}<button class="btn ghost" id="shareAct">分享貼圖</button><button class="btn ghost" data-close>關閉</button></div>`);
  wireFeel(a); renderAttach('a:' + a.id);
  document.querySelectorAll('.ad-nav [data-jump]').forEach(b => b.onclick = () => document.getElementById(b.dataset.jump)?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
  if (S.an?.[a.id]?.route) drawRoute(a);
  $('#shareAct').onclick = () => openShare(a.id, p?.id);
  document.querySelectorAll('#sheet [data-fit]').forEach(fb => fb.onclick = async () => {
    document.querySelectorAll('#sheet [data-fit]').forEach(b => { b.disabled = true; b.textContent = '分析中…'; });
    const r = await window.ACCT_FIT_ONE(a.id);
    toast(r === 'ok' ? '分析完成' : r === 'busy' ? 'Garmin 暫時太忙，等一下再試' : '分析失敗：' + r);
    openAct(a.id, p?.id);
  });
}
function openPlanDetail(p) {
  openSheet(`<div class="grab"></div><h3>${esc(p.title)}</h3>
    <div class="small muted">${p.date.replace(/-/g, '/')}（${wday(p.date)}）${p.time || ''}${p.end ? '–' + p.end : ''} · ${[p.sport, ...(p.alt || [])].map(x => SPORTS[x]?.name).filter(Boolean).join(' 或 ')}</div>
    ${p.outdoor ? `<div class="small" style="margin-top:10px">🚴 室外騎${p.routeName ? ` · <b>${esc(p.routeName)}</b>` : ''}${(() => { const r = S.acts.find(x => x.id === p.routeRef); return r ? `<span class="muted"> · 參考 ${md(r.date)} ${km(r.distance)}km ↑${r.elev || 0}m</span>` : ''; })()}</div>${S.an?.[p.routeRef]?.route ? '<div id="routeMap" class="route-map" style="height:240px"></div>' : ''}` : ''}
    ${woCard(p)}
    ${p.note ? `<div class="note" style="margin-top:12px">${esc(p.note)}</div>` : '<p class="small muted">沒有詳細內容。</p>'}
    <p class="small muted">練完、手錶同步後，會自動標成完成。</p>
    ${attachBox('p:' + p.id)}
    <div class="row-btns"><button class="btn" id="editPlan">編輯</button>${zwoButton(p)}<button class="btn danger" id="delPlan">刪除</button><button class="btn ghost" data-close>關閉</button></div>`);
  if (p.outdoor && S.an?.[p.routeRef]?.route) drawRoute(S.acts.find(x => x.id === p.routeRef), $('#routeMap'), null);
  $('#editPlan').onclick = () => openPlanForm(p);
  wireZwo(p); renderAttach('p:' + p.id);
  $('#delPlan').onclick = async () => {
    const b = $('#delPlan');
    if (!b.dataset.sure) { b.dataset.sure = 1; b.textContent = '確定刪除？'; return; }
    b.disabled = true;
    try { await removePlan(p); closeSheet(); } catch (e) { toast(e.message); b.disabled = false; }
  };
}

/* ---------- 分析 ---------- */
Chart.defaults.color = '#9c9c9c';
Chart.defaults.borderColor = '#2e333b';
Chart.defaults.font.family = getComputedStyle(document.documentElement).fontFamily;
Chart.defaults.font.size = 11;
Chart.defaults.plugins.legend.display = false;
Chart.defaults.plugins.tooltip.backgroundColor = '#22262d';
Chart.defaults.plugins.tooltip.borderColor = '#2e333b';
Chart.defaults.plugins.tooltip.borderWidth = 1;
Chart.defaults.plugins.tooltip.padding = 10;
chartTheme();
Chart.defaults.maintainAspectRatio = false;

function legend(items) { return `<div class="legend">${items.map(([n, c, line]) => `<span><i class="${line === 1 ? 'line' : line || ''}" style="background:${c}"></i>${n}</span>`).join('')}</div>`; }

// HRV、睡眠的白話總結
function hrvSummary() {
  const W = [...S.well].filter(w => w.hrv != null).sort((a, b) => b.date.localeCompare(a.date));
  if (W.length < 7) return '';
  const t = todayStr(), avg = l => l.length ? l.reduce((a, w) => a + w.hrv, 0) / l.length : null;
  const n7 = W.filter(w => w.date > addDays(t, -7)), old = W.filter(w => w.date <= addDays(t, -7) && w.date > addDays(t, -35));
  const a7 = avg(n7), a0 = avg(old), b = W.find(w => w.hrvLow && w.hrvHigh), ch = a7 && a0 ? (a7 - a0) / a0 * 100 : null;
  const low7 = b ? n7.filter(w => w.hrv < b.hrvLow).length : 0;
  let v;
  if (b && a7 < b.hrvLow) v = ['var(--bad)', '最近一週 HRV 低於你的平衡範圍', '身體的壓力偏大，可能來自訓練、睡眠不足、工作壓力或快生病。強度課先跟教練討論，優先把睡眠補回來。'];
  else if (b && a7 > b.hrvHigh) v = ['var(--swim)', '最近一週 HRV 高於平常', '通常代表恢復得很好。但如果同時覺得很累、安靜心率偏高，可能是累過頭的早期訊號，要留意。'];
  else if (ch != null && ch >= 3) v = ['var(--good)', '在平衡範圍內，而且比前幾週高', '恢復能力在進步，身體有吸收訓練。照課表練就好。'];
  else if (ch != null && ch <= -5) v = ['var(--warn)', '還在平衡範圍內，但比前幾週低', '最近累積了一些疲勞，睡眠和補給要跟上；如果繼續往下掉，就是該降量的訊號。'];
  else v = ['var(--good)', '穩定在你的平衡範圍內', '恢復狀況正常，照課表練就好。'];
  return `<div class="advice" style="border-color:${v[0]}"><div class="ad-h"><span style="color:${v[0]}">●</span> ${v[1]}</div><ul>
    <li>近 7 晚平均 <b>${a7.toFixed(0)} ms</b>${a0 ? `，前 4 週平均 ${a0.toFixed(0)} ms（${ch >= 0 ? '+' : ''}${ch.toFixed(0)}%）` : ''}${b ? `；你的平衡範圍 ${b.hrvLow}–${b.hrvHigh} ms` : ''}。</li>
    ${low7 ? `<li>近 7 晚有 ${low7} 晚低於平衡範圍。</li>` : ''}<li>${v[2]}</li></ul></div>
    <details class="explain"><summary>HRV 是什麼？</summary><p>HRV（心率變異度）是心跳和心跳之間間隔的變化。數字越高，通常代表身體越放鬆、恢復越好；壓力大、睡不好、生病或練太累時會下降。</p><p>每個人的數字差很多，<b>只跟自己比</b>。單一晚高高低低很正常，看<b>7 天平均有沒有落在綠色的平衡範圍</b>就好。</p></details>`;
}
const toMin = h => h ? +h.slice(0, 2) * 60 + +h.slice(3, 5) : null;
const fromMin = m => { m = ((Math.round(m) % 1440) + 1440) % 1440; return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`; };
function bedAdvice() {
  const t = todayStr(), W = [...S.well].filter(w => w.date > addDays(t, -14));
  const beds = W.map(w => toMin(w.bed)).filter(v => v != null).map(v => v < 720 ? v + 1440 : v), wakes = W.map(w => toMin(w.wake)).filter(v => v != null);
  const avgBed = beds.length ? beds.reduce((a, b) => a + b, 0) / beds.length : null, avgWake = wakes.length ? wakes.reduce((a, b) => a + b, 0) / wakes.length : null;
  const nowH = +new Date().toLocaleString('en-GB', { timeZone: 'Asia/Taipei', hour: '2-digit', hour12: false });
  const day = nowH < 4 ? t : addDays(t, 1); // 半夜還沒睡時，看的是今天早上
  const first = dayView(day).rows.map(x => x.p).filter(p => /^\d{1,2}:\d{2}/.test(p.time || '')).sort((a, b) => a.time.localeCompare(b.time))[0];
  const wake = first ? toMin(first.time) - 60 : avgWake;
  if (wake == null) return null;
  return { avgBed, avgWake, wake, plan: first, day, bed8: wake - 8 * 60 - 15, bed7: wake - 7 * 60 - 15 };
}
function sleepSummary() {
  const t = todayStr(), W = [...S.well].filter(w => w.date > addDays(t, -28)), has = W.filter(w => w.sleepS != null);
  if (has.length < 5) return '';
  const avg = l => l.length ? l.reduce((a, w) => a + w.sleepS, 0) / l.length : null;
  const n7 = has.filter(w => w.date > addDays(t, -7)), a7 = avg(n7), a28 = avg(has);
  const short = has.filter(w => w.date > addDays(t, -14) && w.sleepS < 6 * 3600).length;
  const missing = 28 - has.length, sc = n7.filter(w => w.sleepScore != null), score = sc.length ? sc.reduce((a, w) => a + w.sleepScore, 0) / sc.length : null;
  const v = a7 < 6 * 3600 ? ['var(--bad)', '最近睡得太少', '睡眠是吸收訓練最重要的時間，連續睡不到 6 小時，體能進步會變慢、受傷和生病的機會也會增加。今晚能早睡就早睡，強度課先跟教練討論。']
    : a7 < 7 * 3600 ? ['var(--warn)', '睡眠有點不夠', '耐力訓練期建議每晚 7–9 小時，訓練量大的週最好 8 小時以上。可以試著提早 30 分鐘上床。']
    : ['var(--good)', '睡眠充足', '保持下去。訓練量大的那幾天，可以再多睡一點或補個短午睡。'];
  const B = bedAdvice();
  const tiles = `<div class="tiles" style="margin-top:12px">
    <div class="tile"><div class="k">平均睡眠時間</div><div class="v len">${hmLen(a7)}</div><div class="h muted">近 7 晚 · 4 週平均 ${hmLen(a28, false)}</div></div>
    <div class="tile"><div class="k">平均入睡</div><div class="v">${B?.avgBed != null ? fromMin(B.avgBed) : '–'}</div><div class="h muted">近 2 週</div></div>
    <div class="tile"><div class="k">平均起床</div><div class="v">${B?.avgWake != null ? fromMin(B.avgWake) : '–'}</div><div class="h muted">近 2 週</div></div></div>`;
  const bed = B ? `<div class="bedtime"><div class="bt-h">🌙 建議幾點睡 <small>${md(B.day)}（${wday(B.day)}）${B.plan ? `${B.plan.time}「${esc(B.plan.title)}」，${fromMin(B.wake)} 起床` : `沒有課，照平常 ${fromMin(B.wake)} 起床`}</small></div>
    <div class="bt-g"><div><span>睡滿 8 小時</span><b>${fromMin(B.bed8)}</b></div><div><span>至少 7 小時</span><b>${fromMin(B.bed7)}</b></div></div>
    <p class="small muted" style="margin:6px 0 0;line-height:1.6">${B.plan ? '起床時間＝課表時間往前 1 小時（準備、吃早餐、熱身）' : '起床時間用你近 2 週的平均'}，再多留 15 分鐘入睡時間。${B.avgBed != null && B.avgBed > (((B.bed7 % 1440) + 1440) % 1440 < 720 ? ((B.bed7 % 1440) + 1440) % 1440 + 1440 : ((B.bed7 % 1440) + 1440) % 1440) + 30 ? `你平常大約 ${fromMin(B.avgBed)} 才睡，比建議晚，可以試著每天提早 15 分鐘慢慢調。` : ''}</p></div>` : '';
  return `${tiles}${bed}<div class="advice" style="border-color:${v[0]}"><div class="ad-h"><span style="color:${v[0]}">●</span> ${v[1]}</div><ul>
    <li>近 7 晚平均 <b>${hm(a7)}</b>，近 4 週平均 ${hm(a28)}${score != null ? `；睡眠分數平均 ${score.toFixed(0)}` : ''}。</li>
    ${short ? `<li>近 2 週有 ${short} 晚睡不到 6 小時（紅色）。</li>` : ''}<li>${v[2]}</li>
    ${missing >= 3 ? `<li class="muted">近 4 週有 ${missing} 晚沒有睡眠紀錄（可能沒戴錶睡覺），圖上會空一格，平均也不會算進去。</li>` : ''}</ul></div>`;
}
function renderStats() {
  if (PRO.view !== 'overview') return renderPro();
  S.charts.forEach(c => c.destroy()); S.charts = [];
  const c = cfg(), t = todayStr(), R = S.range;
  const ws0 = addDays(weekStart(t), -(R - 1) * 7), weeks = [...Array(R)].map((_, i) => addDays(ws0, i * 7));
  const inRange = S.acts.filter(a => a.date >= ws0);
  const btns = [8, 12, 24].map(n => `<button data-range="${n}" class="${R === n ? 'on' : ''}">近 ${n} 週</button>`).join('');
  const tot = s => inRange.filter(a => a.sport === s), SP = sportsShown(inRange); // 有勾的運動，加上這段期間有紀錄的
  const sumH = s => hrs(tot(s).reduce((x, a) => x + a.moving, 0));
  const sumKm = s => km(tot(s).reduce((x, a) => x + okDist(a), 0)); // 距離異常的那幾筆不算進總量（core.js dq）

  $('#tab-stats').innerHTML = `${sampleBanner()}${proNav()}<div class="filters">${btns}</div>
    <div class="card"><h2>區間總量 <small>${md(ws0)} 起</small></h2>
      <table><tr><th>項目</th><th>次數</th><th>距離</th><th>時數</th></tr>
      ${SP.map(s => `<tr><td><span style="color:${SPORTS[s].color}">●</span> ${SPORTS[s].name}</td><td>${tot(s).length}</td><td>${s === 'strength' ? '–' : s === 'swim' ? (tot(s).reduce((x, a) => x + okDist(a), 0) / 1000).toFixed(1) + ' km' : sumKm(s) + ' km'}</td><td>${sumH(s)} 時</td></tr>`).join('')}</table></div>
    <div class="card"><h2>每週訓練時數</h2>${legend(SP.map(s => [SPORTS[s].name, SPORTS[s].hex]))}<div class="chart"><canvas id="cWeek"></canvas></div></div>
    <div class="card"><h2>體能與疲勞 <small>訓練壓力指數</small></h2>${legend([['體能 CTL', '#338ced', 1], ['疲勞 ATL', '#e76624', 1]])}<div class="chart"><canvas id="cFit"></canvas></div>
      <h2 style="margin-top:14px">狀態 TSB <small>正值＝新鮮，負值＝疲勞</small></h2><div class="chart short"><canvas id="cTsb"></canvas></div></div>
    ${(() => { const cards = [SP.includes('run') && `<div class="card"><h2>跑步配速 <small>每次平均，越低越快</small></h2>${legend([['每次跑步', '#00a888', 'pt'], ['近 4 次平均', '#00a888', 1], [`閾值 ${c.runThresholdPace}/km`, '#9c9c9c', 1]])}<div class="chart"><canvas id="cRun"></canvas></div></div>`, SP.includes('bike') && `<div class="card"><h2>自行車功率 <small>標準化功率</small></h2>${legend([['每次騎乘', '#e76624', 'pt'], ['近 4 次平均', '#e76624', 1], [`FTP ${c.ftp} W`, '#9c9c9c', 1]])}<div class="chart"><canvas id="cBike"></canvas></div></div>`, SP.includes('swim') && `<div class="card"><h2>游泳配速 <small>每 100m，越低越快</small></h2>${legend([['每次游泳', '#338ced', 'pt'], ['近 4 次平均', '#338ced', 1], [`CSS ${c.cssPer100m}`, '#9c9c9c', 1]])}<div class="chart"><canvas id="cSwim"></canvas></div></div>`, `<div class="card"><h2>心率區間分布 <small>近 4 週 · 儲備心率</small></h2><div class="chart"><canvas id="cZone"></canvas></div></div>`].filter(Boolean), out = [];
      for (let i = 0; i < cards.length; i += 2) out.push(`<div class="two">${cards[i]}${cards[i + 1] || ''}</div>`);
      return out.join(''); })()}
    ${S.well.length ? `<div class="two">
      <div class="card"><h2>HRV 趨勢 <small>每晚平均（Garmin）</small></h2>${legend([['每晚', '#338ced', 'pt'], ['7 天平均', '#338ced', 1], ['平衡範圍', '#0aac2366']])}<div class="chart"><canvas id="cHrv"></canvas></div>${hrvSummary()}</div>
      <div class="card"><h2>睡眠時間 <small>小時</small></h2>${legend([['7 小時以上', '#6a4ce2'], ['6–7 小時', '#d28e05'], ['不到 6 小時', '#eb6263'], ['平均', '#b6a4f5', 1], ['建議 7 小時', '#9c9c9c', 1]])}<div class="chart"><canvas id="cSleep"></canvas></div>${sleepSummary()}</div>
    </div>` : ''}`;

  const gap = SURF();
  // 每週時數（堆疊）
  S.charts.push(new Chart($('#cWeek'), {
    type: 'bar',
    data: {
      labels: weeks.map(md),
      datasets: SP.map(s => ({
        label: SPORTS[s].name, backgroundColor: SPORTS[s].hex, borderColor: gap, borderWidth: { top: 2 }, borderRadius: 4, borderSkipped: 'start', maxBarThickness: 22,
        data: weeks.map(w => +(inRange.filter(a => a.sport === s && a.date >= w && a.date < addDays(w, 7)).reduce((x, a) => x + a.moving, 0) / 3600).toFixed(2)),
      })),
    },
    options: {
      scales: { x: { stacked: true, grid: { display: false } }, y: { stacked: true, title: { display: true, text: '小時' }, grid: { color: GRID() } } },
      interaction: { mode: 'index', intersect: false },
      plugins: { tooltip: { callbacks: { title: i => `${i[0].label} 那週`, label: i => ` ${i.dataset.label}：${i.raw} 時`, footer: i => `合計 ${i.reduce((x, y) => x + y.raw, 0).toFixed(1)} 時` } } },
    },
  }));

  // 體能疲勞
  const fit = fitness().filter(f => f.d >= ws0);
  const lineOpt = (extra = {}) => ({
    interaction: { mode: 'index', intersect: false },
    elements: { point: { radius: 0, hoverRadius: 5 }, line: { borderWidth: 2, tension: 0.25 } },
    scales: { x: { grid: { display: false }, ticks: { maxTicksLimit: 6, maxRotation: 0 } }, y: { grid: { color: GRID() } } },
    ...extra,
  });
  S.charts.push(new Chart($('#cFit'), {
    type: 'line',
    data: { labels: fit.map(f => md(f.d)), datasets: [
      { label: '體能 CTL', data: fit.map(f => +f.ctl.toFixed(1)), borderColor: '#338ced' },
      { label: '疲勞 ATL', data: fit.map(f => +f.atl.toFixed(1)), borderColor: '#e76624' },
    ] },
    options: lineOpt(),
  }));
  S.charts.push(new Chart($('#cTsb'), {
    type: 'bar',
    data: { labels: fit.map(f => md(f.d)), datasets: [{ label: '狀態 TSB', data: fit.map(f => +(f.ctl - f.atl).toFixed(1)), backgroundColor: fit.map(f => f.ctl - f.atl >= 0 ? '#338ced' : '#eb6263'), borderRadius: 2, categoryPercentage: 1, barPercentage: 0.8 }] },
    options: { interaction: { mode: 'index', intersect: false }, scales: { x: { grid: { display: false }, ticks: { maxTicksLimit: 6, maxRotation: 0 } }, y: { grid: { color: GRID() } } } },
  }));

  // 單項趨勢
  const trend = (el, sport, val, ref, color, fmt, reverse) => {
    if (!$(el)) return; // 沒勾、這段期間也沒練的運動不畫
    const list = inRange.filter(a => a.sport === sport && val(a)).sort((a, b) => a.start.localeCompare(b.start));
    S.charts.push(new Chart($(el), {
      type: 'line',
      data: { labels: list.map(a => md(a.date)), datasets: [
        { label: SPORTS[sport].name, data: list.map(val), showLine: false, borderColor: color, backgroundColor: color + '99', pointRadius: 4, pointHoverRadius: 7, pointBorderColor: gap, pointBorderWidth: 2 },
        { label: '近 4 次平均', data: list.map((_, i) => { const w = list.slice(Math.max(0, i - 3), i + 1).map(val); return +(w.reduce((x, y) => x + y, 0) / w.length).toFixed(1); }), borderColor: color, borderWidth: 2, pointRadius: 0, pointHoverRadius: 0, tension: 0.3 },
        { label: '基準', data: list.map(() => ref), borderColor: '#9c9c9c', borderDash: [5, 4], borderWidth: 1.5, pointRadius: 0, pointHoverRadius: 0 },
      ] },
      options: {
        interaction: { mode: 'index', intersect: false },
        scales: { x: { grid: { display: false }, ticks: { maxTicksLimit: 6, maxRotation: 0 } }, y: { reverse: !!reverse, grid: { color: GRID() }, ticks: { callback: v => fmt(v) } } },
        plugins: { tooltip: { filter: i => i.datasetIndex < 2, callbacks: { title: i => list[i[0].dataIndex].name, label: i => i.datasetIndex ? ` 近 4 次平均 ${fmt(i.raw)}` : ` ${md(list[i.dataIndex].date)} · ${fmt(i.raw)}` } } },
      },
    }));
  };
  trend('#cRun', 'run', paceOf, c.runT, '#00a888', v => mmss(v), true);
  trend('#cBike', 'bike', a => a.np || a.avgW, c.ftp, '#e76624', v => `${Math.round(v)} W`);
  trend('#cSwim', 'swim', paceOf, c.css, '#338ced', v => mmss(v), true);

  // 恢復趨勢
  if (S.well.length) {
    const wl = S.well.filter(w => w.date >= ws0).sort((a, b) => a.date.localeCompare(b.date));
    S.charts.push(new Chart($('#cHrv'), {
      type: 'line',
      data: { labels: wl.map(w => md(w.date)), datasets: [
        { data: wl.map(w => w.hrv ?? null), showLine: false, backgroundColor: '#338ced99', borderColor: '#338ced', pointRadius: 3, pointHoverRadius: 6, pointBorderColor: gap, pointBorderWidth: 2 },
        { data: wl.map(w => w.hrvWeek ?? null), borderColor: '#338ced', borderWidth: 2, pointRadius: 0, tension: 0.3, spanGaps: true },
        { data: wl.map(w => w.hrvLow ?? null), borderColor: 'transparent', pointRadius: 0, pointHoverRadius: 0, spanGaps: true, fill: false },
        { data: wl.map(w => w.hrvHigh ?? null), borderColor: 'transparent', backgroundColor: 'rgba(10,172,35,.13)', pointRadius: 0, pointHoverRadius: 0, spanGaps: true, fill: '-1' },
      ] },
      options: { interaction: { mode: 'index', intersect: false }, scales: { x: { grid: { display: false }, ticks: { maxTicksLimit: 6, maxRotation: 0 } }, y: { grid: { color: GRID() }, title: { display: true, text: 'ms' } } },
        plugins: { tooltip: { filter: i => i.datasetIndex < 2, callbacks: { label: i => i.datasetIndex ? ` 7 天平均 ${i.raw} ms` : ` 當晚 ${i.raw} ms${wl[i.dataIndex].hrvLow ? `（平衡範圍 ${wl[i.dataIndex].hrvLow}–${wl[i.dataIndex].hrvHigh}）` : ''}` } } } },
    }));
    S.charts.push(new Chart($('#cSleep'), {
      type: 'bar',
      data: { labels: wl.map(w => md(w.date)), datasets: [{ type: 'bar', data: wl.map(w => w.sleepS != null ? +(w.sleepS / 3600).toFixed(2) : null), backgroundColor: wl.map(w => w.sleepS == null ? '#6a4ce2' : w.sleepS < 6 * 3600 ? '#eb6263' : w.sleepS < 7 * 3600 ? '#d28e05' : '#6a4ce2'), borderRadius: 3, borderSkipped: 'start', maxBarThickness: 14 },
        { type: 'line', data: wl.map(() => 7), borderColor: '#9c9c9c', borderDash: [5, 4], borderWidth: 1.5, pointRadius: 0, pointHoverRadius: 0 },
        { type: 'line', data: (() => { const v = wl.filter(w => w.sleepS != null); const m = v.length ? +(v.reduce((a, w) => a + w.sleepS, 0) / v.length / 3600).toFixed(2) : null; return wl.map(() => m); })(), borderColor: '#b6a4f5', borderWidth: 2, pointRadius: 0, pointHoverRadius: 0 }] },
      options: { scales: { x: { grid: { display: false }, ticks: { maxTicksLimit: 6, maxRotation: 0 } }, y: { grid: { color: GRID() }, suggestedMin: 0 } },
        plugins: { tooltip: { filter: i => i.datasetIndex === 0, callbacks: { label: i => ` 睡了 ${hmLen(wl[i.dataIndex].sleepS, false)}${wl[i.dataIndex].sleepScore != null ? `（分數 ${wl[i.dataIndex].sleepScore}）` : ''}` } } } },
    }));
  }

  // 心率區間
  const z = [0, 0, 0, 0, 0], since = addDays(t, -28), mx = c.maxHr;
  for (const a of S.acts.filter(a => a.date >= since)) {
    const zo = zonesOf(a);
    if (zo) zo.z.forEach((s, i) => { z[Math.min(i, 4)] += s; });
    else if (a.avgHr && okField(a, 'hr')) { const p = a.avgHr / mx; z[p < 0.6 ? 0 : p < 0.7 ? 1 : p < 0.8 ? 2 : p < 0.9 ? 3 : 4] += a.moving; }
  }
  const zt = z.reduce((x, y) => x + y, 0) || 1;
  S.charts.push(new Chart($('#cZone'), {
    type: 'bar',
    data: { labels: ['Z1 恢復', 'Z2 有氧', 'Z3 節奏', 'Z4 閾值', 'Z5 最大'], datasets: [{ data: z.map(s => +(s / 3600).toFixed(1)), backgroundColor: ZONE_HEX, borderRadius: 4, borderSkipped: 'start', maxBarThickness: 26 }] },
    options: {
      indexAxis: 'y',
      scales: { x: { title: { display: true, text: '小時' }, grid: { color: GRID() } }, y: { grid: { display: false } } },
      plugins: { tooltip: { callbacks: { label: i => ` ${i.raw} 時（${Math.round(z[i.dataIndex] / zt * 100)}%）` } } },
    },
  }));
}

/* ---------- 目標 ---------- */
function renderGoal() {
  const c = cfg(), t = todayStr();
  const ed = canEditRaces(), mr = mainRace();
  const races = (c.races || []).map((r, i) => {
    const left = diffDays(t, r.date), ty = raceType(r), isMain = !!mr && r.name === mr.name && r.date === mr.date;
    return `<div class="item race-row" ${ed ? `data-race="${i}"` : 'style="cursor:default"'}><div class="dot" style="background:${isMain ? 'var(--accent)' : left < 0 ? '#2a2e35' : '#3a3f47'};font-size:14px">${RACE_ICON[ty[2]]}</div>
      <div class="main"><div class="t">${esc(r.name)}${r.goal ? ` · ${esc(r.goal)}` : ''}</div><div class="m">${ty[1]} · ${r.date.replace(/-/g, '/')}${isMain ? ' · ⭐ 主要賽事' : ''}</div></div>
      <span class="chip ${isMain ? 'today' : ''}">${left > 0 ? `還有 ${left.toLocaleString()} 天` : left === 0 ? '今天比賽！' : '已完成'}</span></div>`;
  }).join('') || `<p class="small muted">${allThree() ? '還沒有賽事。加入你要比的三鐵、馬拉松或路跑，首頁會開始倒數。' : '還沒有賽事。加入你要比的賽事，首頁會開始倒數。'}</p>`;

  // 區間表：和圖表、活動詳情、分析頁用同一個 zoneRows()（core.js），邊界連續、沒有空缺
  const zt = (kind, extra = '') => `<table class="ztab">${zoneRows(kind, c).map(r => `<tr><td><span class="zone-name">${r.z}</span>${r.name}</td><td>${r.txt}${r.u ? `<small class="muted">${r.u}</small>` : kind === 'hr' ? '<small class="muted"> bpm</small>' : ''}</td>${r.pct ? `<td class="muted">${r.pct}</td>` : ''}</tr>`).join('')}${extra}</table>`;
  const ss = sweetSpot(c);
  const wkg = (c.ftp / c.weightKg).toFixed(2);
  const dft = k => c.unset.includes(k) ? ' dflt' : '', dfl = k => c.unset.includes(k) ? ' <b class="dflt-tag">預設</b>' : '';

  $('#tab-goal').innerHTML = `
    <div class="card"><div style="display:flex;justify-content:space-between;align-items:center"><h2 style="margin:0">賽事目標</h2>${ed ? '<button class="btn ghost" id="addRace" style="padding:6px 12px;font-size:13px">＋ 新增賽事</button>' : ''}</div>${races}</div>
    ${prepCard()}${['tri', 'bike'].includes(raceType(mr)[2]) || !mr ? fuelCard() : ''}
    <div class="card"><h2>目前能力基準</h2>${c.need.length ? `<div class="note" style="margin:0 0 10px;line-height:1.7;border-color:var(--warn)">標<b style="color:var(--warn)">「預設」</b>的是系統預設值，不是${window.ACCT_STUDENT ? '學生' : '你'}的數字。${window.ACCT_STUDENT ? '請學生填上自己的' : '填上你自己的'}，${allThree() ? '功率和配速區間、課表強度、補給建議' : '區間、課表強度'}才會準。</div>` : ''}
      ${(() => { const st = [doSport('swim') && `<div class="tile${dft('cssPer100m')}"><div class="k">游泳 CSS</div><div class="v">${c.cssPer100m}</div><div class="h muted">/100m${dfl('cssPer100m')}</div></div>`,
          doSport('bike') && `<div class="tile${dft('ftp')}"><div class="k">自行車 FTP</div><div class="v">${c.ftp}</div><div class="h muted">W${c.unset.includes('ftp') || c.unset.includes('weightKg') ? '' : ` · ${wkg} W/kg`}${dfl('ftp')}</div></div>`,
          doSport('run') && `<div class="tile${dft('runThresholdPace')}"><div class="k">跑步閾值</div><div class="v">${c.runThresholdPace}</div><div class="h muted">/km${dfl('runThresholdPace')}</div></div>`].filter(Boolean);
        // 三項都練：上面 3 個運動閾值、下面 3 個共用的；只練一項：4 格排成 2×2
        return `<div class="tiles" style="grid-template-columns:repeat(${st.length === 1 ? 2 : 3},minmax(0,1fr))">${st.join('')}`; })()}
        <div class="tile${dft('maxHr')}"><div class="k">最大心率</div><div class="v">${c.maxHr}</div><div class="h muted">${dfl('maxHr')}</div></div>
        <div class="tile${dft('lthr')}"><div class="k">${doSport('run') ? '跑步閾值心率' : '閾值心率'}</div><div class="v">${c.lthr}</div><div class="h muted">${c.unset.includes('lthr') ? dfl('lthr') : '手動設定'}</div></div>
        <div class="tile${dft('weightKg')}"><div class="k">體重</div><div class="v">${c.weightKg}</div><div class="h muted">kg${dfl('weightKg')}</div></div>
      </div>
      ${(() => { const gl = (typeof runLthr === 'function' && byDate(S.acts.filter(a => a.sport === 'run' && S.an?.[a.id]?.lthr)).pop()) || null, gv = gl && S.an[gl.id].lthr;
        return `<p class="small muted" style="margin:10px 0 0;line-height:1.7">計算用的是上面這些<b>手動設定</b>的數值${c.bikeLthr ? `；自行車閾值心率 ${c.bikeLthr}` : ''}${c.swimLthr ? `；游泳閾值心率 ${c.swimLthr}` : ''}${c.runFtp ? `；跑步功率閾值 ${c.runFtp} W` : ''}。${gv && gv !== c.lthr ? `Garmin 手錶偵測到的跑步閾值心率是 ${gv}（${md(gl.date)}），網站不會自動覆寫你的設定，要用的話請按「修改數值」。` : ''}修改後只影響修改日以後的訓練；比第一次設定更早的紀錄，會用第一次設定的數值往前套用，並在訓練詳情標示「回推估算」。</p>`; })()}
      ${mode() === 'coach' || window.ACCT_STUDENT ? '' : `<div class="row-btns"><button class="btn${c.need.length ? '' : ' ghost'}" id="editSet">${c.need.length ? '填我的數值' : '修改數值'}</button></div>`}</div>
    ${(() => { const cards = [doSport('bike') && `<div class="card"><h2>自行車功率區間 <small>FTP ${c.ftp} W</small></h2>${zt('power', `<tr class="ss"><td><span class="zone-name">SS</span>甜蜜點</td><td>${ss[0]}–${ss[1]} W</td><td class="muted">88–94%</td></tr>`)}<p class="small muted" style="margin:8px 0 0;line-height:1.6">每一區包含下限、不含上限，瓦數先四捨五入成整數再分區：FTP ${c.ftp} W 時，${Math.round(ZONE_DEF.power.cut.at(-1) * 100)}% ＝ ${zoneEdges('power', c).at(-1)} W，這個數值本身算 Z7。甜蜜點是刻意跨在 Z3 上段和 Z4 下段的訓練範圍，不是另一個區間。</p></div>`, doSport('run') && `<div class="card"><h2>跑步配速區間 <small>閾值 ${c.runThresholdPace}/km</small></h2>${zt('run')}</div>`, doSport('swim') && `<div class="card"><h2>游泳配速區間 <small>CSS ${c.cssPer100m}</small></h2>
        ${zt('swim')}</div>`, `<div class="card"><h2>心率區間 <small>儲備心率</small></h2>${zt('hr')}<p class="small muted" style="margin:8px 0 0;line-height:1.6">安靜心率 ${restHrAt(todayStr()).v}（${restHrAt(todayStr()).src}）、最大心率 ${c.maxHr}。<br>區間＝安靜心率＋（最大心率−安靜心率）× 60／70／80／90%；低於 Z2 都算 Z1，高於最大心率算 Z5。</p></div>`].filter(Boolean), out = [];
      for (let i = 0; i < cards.length; i += 2) out.push(`<div class="two">${cards[i]}${cards[i + 1] || ''}</div>`);
      return out.join(''); })()}
    <p class="small muted" style="line-height:1.6;padding:0 4px">區間是依常用公式從${window.ACCT_STUDENT ? '學生' : '你'}的基準值算出來的參考，每個數值只會落在一個區間（例如 FTP 184 W 時，101 W 是 Z2、100 W 是 Z1）。圖表、活動詳情和分析頁都用這同一組區間。實際每堂課的強度，請以教練的課表為準。</p>
    ${window.ACCT_STUDENT ? '' : mode() === 'coach' ? `<div class="card"><h2>教練模式 <small>${esc(S.cfg.athlete || '學生')}</small></h2><p class="small muted" style="margin:0 0 10px;line-height:1.6">你看到的是學生的數據，數據每 2 小時從他的 Garmin 自動更新。</p><div class="row-btns" style="margin:0"><button class="btn ghost" id="coMenu">登出教練模式</button></div></div>` : `<div class="card"><h2>Garmin 同步 <small>${mode() !== 'visitor' ? esc(S.statusText || '') : '尚未設定'}</small></h2>
      <p class="small muted" style="margin:0 0 10px;line-height:1.6">${mode() === 'owner' ? '每 2 小時自動同步一次。剛練完想馬上看，就按立即同步（約 1 分鐘）。' : mode() === 'garmin' ? (window.ACCT_BETA ? `練完、手錶同步到 Garmin Connect 後，幾分鐘內自動進來。${savedWhere('data')}。` : '每次打開網站會自動同步（超過 1 小時才會重抓）。數據只存在這支手機。') : '開啟 Garmin 直接同步，就能看自己的訓練、睡眠和 HRV。'}</p>
      <div class="row-btns" style="margin:0">${mode() !== 'visitor' ? `<button class="btn" id="syncBtn" ${S.syncing ? 'disabled' : ''}>${S.syncing ? '同步中…' : '🔄 立即同步 Garmin'}</button>` : ''}<button class="btn ${mode() !== 'visitor' ? 'ghost' : ''}" id="ghSet">${mode() !== 'visitor' ? '設定' : '用我的 Garmin'}</button></div></div>`}`;
  setTimeout(drawProj, 0);
}

function openSettings(first) {
  const c = cfg(), r = mainRace() || {};
  const f = (k, label, v, type = 'text') => `<label>${label}<input name="${k}" value="${c.unset.includes(k) ? '' : esc(v)}" placeholder="${c.unset.includes(k) ? '還沒填（預設 ' + esc(CFG_DEF[k]) + '）' : ''}" type="${type}" ${type === 'number' ? 'inputmode="decimal"' : ''}></label>`;
  openSheet(`<h3>${first ? '同步完成！填一下你的能力基準' : '修改能力基準'}</h3>${first ? '<p class="small muted" style="line-height:1.6">這些數字用來計算訓練強度和區間，不確定可以先跳過，之後到「目標」頁再改。</p>' : ''}<p class="small muted">${window.ACCT_BETA ? savedWhere('set') + '。' : ghCfg() ? '會存到 GitHub，所有裝置都一樣。' : mode() === 'garmin' ? '會存在這支手機。' : '目前只存在這支手機；到下方連上 GitHub 後，所有裝置都會一樣。'}</p>
    <form class="form" id="setForm">
      ${doSport('swim') ? f('cssPer100m', '游泳 CSS（分:秒/100m）', c.cssPer100m) : ''}${doSport('bike') ? f('ftp', '自行車 FTP（W）', c.ftp, 'number') : ''}
      ${doSport('run') ? f('runThresholdPace', '跑步閾值配速（分:秒/km）', c.runThresholdPace) : ''}${f('maxHr', '最大心率', c.maxHr, 'number')}
      ${f('lthr', doSport('run') ? '跑步閾值心率' : '閾值心率', c.lthr, 'number')}${f('weightKg', '體重（kg）', c.weightKg, 'number')}
      ${doSport('bike') && doSport('run') ? `<label>自行車閾值心率（選填）<input name="bikeLthr" value="${c.bikeLthr || ''}" type="number" inputmode="decimal" placeholder="留空＝用跑步的"></label>` : ''}
      ${doSport('swim') ? `<label>游泳閾值心率（選填）<input name="swimLthr" value="${c.swimLthr || ''}" type="number" inputmode="decimal" placeholder="${doSport('run') ? '留空＝借用跑步的' : '留空＝用上面的閾值心率'}"></label>` : ''}
      ${doSport('run') ? `<label>跑步功率閾值 W（選填）<input name="runFtp" value="${c.runFtp || ''}" type="number" inputmode="decimal" placeholder="留空＝跑步用配速算"></label>` : ''}
      <p class="small muted full" style="margin:0;line-height:1.6">${allThree() ? '每個運動只用自己的閾值：自行車用 FTP，跑步用閾值配速（填了跑步功率閾值才用跑步功率），游泳用 CSS。' : '只列出你有勾的運動；要改運動項目到「設定 → 運動項目」。'}修改後只影響今天以後的訓練，以前的訓練壓力照當時的數值計算；比第一次設定更早的紀錄標示為「回推估算」。</p>
      <label class="full">安靜心率（留空＝自動用 Garmin 7 天平均，目前 ${restHrAt(todayStr()).v}）<input name="restHr" value="${c.restHr || ''}" type="number" inputmode="decimal" placeholder="自動"></label>
      <label class="full">主要賽事名稱<input name="raceName" value="${esc(r.name || '')}" placeholder="${allThree() ? '例：Challenge Taiwan 226' : doSport('run') ? '例：台北馬拉松' : '例：主要賽事'}"></label>
      <label>主要賽事日期<input type="date" name="raceDate" value="${r.date || ''}"></label>${f('raceGoal', '主要賽事目標', r.goal || '')}
    </form>
    <div class="row-btns"><button class="btn" id="saveSet">儲存</button><button class="btn ghost" id="resetSet">恢復預設</button><button class="btn ghost" data-close>取消</button></div>`);
  $('#saveSet').onclick = async () => {
    const d = Object.fromEntries(new FormData($('#setForm')));
    const cur = cfg().races || [];
    let races = cur.some(x => x.main) ? cur.map(x => x.main ? { ...x, name: d.raceName?.trim() || x.name, date: d.raceDate || x.date, goal: d.raceGoal || x.goal } : x) : cur;
    if (!races.some(x => x.main) && d.raceDate) races = [...races, { name: d.raceName?.trim() || '主要賽事', date: d.raceDate, goal: d.raceGoal || '', main: true }];
    const num = v => (v === '' || !Number.isFinite(+v) || +v <= 0) ? undefined : +v;
    const pace = v => /^\d{1,2}:\d{2}$/.test(String(v).trim()) ? String(v).trim() : undefined;
    const raw = { cssPer100m: pace(d.cssPer100m), runThresholdPace: pace(d.runThresholdPace), ftp: num(d.ftp), maxHr: num(d.maxHr), lthr: num(d.lthr), weightKg: num(d.weightKg), restHr: num(d.restHr) ?? 0, bikeLthr: num(d.bikeLthr), swimLthr: num(d.swimLthr), runFtp: num(d.runFtp), races };
    // 沒列出來的欄位（沒勾的運動）不在表單裡：照原本的值留著，不要因為沒顯示就被清掉
    for (const k of ['cssPer100m', 'runThresholdPace', 'ftp', 'bikeLthr', 'swimLthr', 'runFtp']) if (!(k in d)) delete raw[k];
    const next = Object.fromEntries(Object.entries(raw).filter(([, v]) => v !== undefined));
    // 表單有列出的欄位照填的存（清空＝回到預設）；表單沒列出的（沒勾的運動的閾值、運動項目等）保留原本的值
    const keepOld = Object.fromEntries(Object.entries(store.get(LS_SET, {})).filter(([k]) => !(k in d) && k !== 'races'));
    if ((d.cssPer100m && !next.cssPer100m) || (d.runThresholdPace && !next.runThresholdPace)) toast('配速請用「分:秒」格式，例如 1:55');
    const snap = { date: todayStr(), ftp: next.ftp, css: next.cssPer100m ? toSec(next.cssPer100m) : undefined, runT: next.runThresholdPace ? toSec(next.runThresholdPace) : undefined, lthr: next.lthr, maxHr: next.maxHr, weightKg: next.weightKg, bikeLthr: next.bikeLthr, swimLthr: next.swimLthr, runFtp: next.runFtp };
    const keep = Object.fromEntries(Object.entries(snap).filter(([, v]) => v != null));
    const pushHist = h => [...(Array.isArray(h) ? h : []).filter(x => x.date !== keep.date), keep];
    if (ghCfg()) {
      try { S.base = await ghSaveJson('data/baselines.json', pushHist, '記錄能力基準歷史'); } catch { store.set(LS_BASE, pushHist(store.get(LS_BASE, []))); }
      try { S.cfg = await ghSaveJson('config.json', c => ({ ...c, ...next }), '更新能力基準'); const sp = store.get(LS_SET, {}).sports; sp ? store.set(LS_SET, { sports: sp }) : localStorage.removeItem(LS_SET); toast('已存到 GitHub'); }
      catch (e) { store.set(LS_SET, { ...keepOld, ...next }); toast(e.message + '，先存在這支手機'); }
    } else { store.set(LS_SET, { ...keepOld, ...next }); store.set(LS_BASE, pushHist(store.get(LS_BASE, []))); S.base = store.get(LS_BASE, []); toast(window.ACCT_BETA ? '已儲存到你的帳號' : '已存在這支手機'); }
    closeSheet(); renderAll();
  };
  $('#resetSet').onclick = () => { const o = store.get(LS_SET, {}), keep = Object.fromEntries(Object.entries({ races: o.races, sports: o.sports }).filter(([, v]) => v != null)); Object.keys(keep).length ? store.set(LS_SET, keep) : localStorage.removeItem(LS_SET); closeSheet(); renderAll(); }; // 能力基準回到預設；賽事和運動項目不要一起被清掉
}

/* ---------- 只用 Garmin 直接同步（不需要 GitHub）：透過轉送站在瀏覽器裡同步 ---------- */
const LS_GKEY = 'trilog.garminKey', LS_GDATA = 'trilog.garminData', LS_GTOK = 'trilog.garminToken';
const G_TOKEN = '/personalapitoken-service/personal-api/personal-api-key/token';
function gKey() { try { return localStorage.getItem(LS_GKEY) || ''; } catch { return ''; } }
function gLinked() { try { return localStorage.getItem('trilog.gLink') === '1'; } catch { return false; } } // 帳號版：已用 Garmin 官方連結（資料由 Garmin 直接送過來）
/* 金鑰備份：localStorage 被清掉時，從 IndexedDB 還原（另外要求瀏覽器「長期保存」本站資料） */
const kdb = (mode, fn) => new Promise(res => { try { const r = indexedDB.open('trilog', 1); r.onupgradeneeded = () => r.result.createObjectStore('kv'); r.onsuccess = () => { const tx = r.result.transaction('kv', mode), st = tx.objectStore('kv'), q = fn(st); tx.oncomplete = () => res(q?.result); tx.onerror = () => res(null); }; r.onerror = () => res(null); } catch { res(null); } });
const keyBackup = v => kdb('readwrite', st => v ? st.put(v, 'garminKey') : st.delete('garminKey'));
async function restoreKey() {
  try { navigator.storage?.persist?.(); } catch {}
  if (gKey()) { keyBackup(gKey()); return; }
  const v = await kdb('readonly', st => st.get('garminKey'));
  if (v) { try { localStorage.setItem(LS_GKEY, v); } catch {} }
}
const LS_COACH = 'trilog.coach';
function coachCode() { return (store.get(LS_COACH, null) || {}).code || ''; }
function mode() { return ghCfg() ? 'owner' : coachCode() ? 'coach' : gKey() || gLinked() || fileSrc() ? 'garmin' : 'visitor'; }
async function coachCall(body) {
  const r = await fetch(proxyUrl() + '/coach', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code: coachCode(), ...body }) });
  let j = {}; try { j = await r.json(); } catch {}
  if (!r.ok || !j.ok) throw new Error(j.error || `儲存失敗（${r.status}）`);
  return j;
}
// 網站主人用 Garmin 直接同步登入時：透過轉送站用 Garmin 登入驗證本人，直接存到 GitHub（教練看得到）
const ownerWrite = () => !window.ACCT_BETA && mode() === 'garmin' && S.meta.ownerLinked && !!proxyUrl(); // 帳號版：資料存在自己的帳號，不再寫回公開的 GitHub
async function ownerCall(body) {
  const garminToken = await gToken();
  const r = await fetch(proxyUrl() + '/coach', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ garminToken, ...body }) });
  let j = {}; try { j = await r.json(); } catch {}
  if (!r.ok || !j.ok) throw new Error(j.error || `儲存失敗（${r.status}）`);
  if (j.plan && S.repo) { S.repo.plan = j.plan; }
  return j;
}
let autoUpTried = false;
async function autoUploadLocal() {
  if (autoUpTried || !ownerWrite()) return; autoUpTried = true;
  const items = store.get(LS_PLAN, []); if (!items.length) return;
  try { await ownerCall({ action: 'bulk', items }); store.set(LS_PLAN, []); applyBrowserData(); toast(`手機上的 ${items.length} 筆課表已自動上傳，教練看得到了`); } catch {}
}
function openCoachLogin() {
  openSheet(`<h3>教練登入</h3>
    <p class="small muted" style="line-height:1.6">輸入學生給你的教練密碼，就能看到學生的訓練、睡眠、HRV，並直接幫他排課表。</p>
    <form class="form" id="coForm" style="grid-template-columns:1fr"><label class="full">教練密碼<input id="co-code" type="password" autocomplete="off"></label></form>
    <div class="row-btns"><button class="btn" id="coGo">進入</button><button class="btn ghost" data-close>取消</button></div>`);
  const go = async () => {
    const code = $('#co-code').value.trim(), b = $('#coGo');
    if (!code) return toast('請輸入教練密碼');
    if (!proxyUrl()) return toast('學生還沒設定轉送站');
    b.disabled = true; b.textContent = '確認中…';
    try {
      const r = await fetch(proxyUrl() + '/coach', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code, action: 'check' }) });
      let j = {}; try { j = await r.json(); } catch {}
      if (!r.ok || !j.ok) throw new Error(j.error || '無法登入');
      store.set(LS_COACH, { code });
      closeSheet(); toast('已進入教練模式'); load();
    } catch (e) { b.disabled = false; b.textContent = '進入'; toast(e.message); }
  };
  $('#coGo').onclick = go;
  $('#co-code').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); go(); } });
}
const PROXY_DEFAULT = 'https://tri-log-garmin.ken860705.workers.dev'; // 網站不再放 config.json，轉送站網址直接寫在這裡
function proxyUrl() { return String(S.cfg?.proxyUrl || S.baseCfg?.proxyUrl || PROXY_DEFAULT).replace(/\/$/, ''); }
const gAt = (o, p) => p.split('.').reduce((x, k) => (x && typeof x === 'object' ? x[k] : undefined), o);
const gNum = (o, ...ps) => { for (const p of ps) { const v = gAt(o, p); if (v != null && v !== '' && Number.isFinite(+v)) return +v; } return null; };
const gStr = (o, ...ps) => { for (const p of ps) { const v = gAt(o, p); if (typeof v === 'string' && v) return v; } return null; };
const gList = (b, ...ks) => Array.isArray(b) ? b : (b && (ks.map(k => b[k]).find(Array.isArray) || Object.values(b).find(Array.isArray))) || [];
const gDay = (o, ...ps) => { const v = gStr(o, ...ps); return v && /^\d{4}-\d{2}-\d{2}/.test(v) ? v.slice(0, 10) : null; };
function gSport(k = '') {
  k = k.toLowerCase();
  if (/swim/.test(k)) return 'swim';
  if (/cycl|bik|ride|spin/.test(k)) return 'bike';
  if (/run/.test(k)) return 'run';
  if (/strength|training|fitness|yoga|pilates|hiit|cardio|boulder|climb/.test(k)) return 'strength';
  return 'other';
}
function gAct(a) {
  const type = gStr(a, 'activityType.typeKey', 'activityType') || '';
  const start = (gStr(a, 'startTimeLocal') || '').replace(' ', 'T').slice(0, 19);
  const r = v => v == null ? null : Math.round(v);
  const zones = [1, 2, 3, 4, 5].map(z => gNum(a, `hrTimeInZone_${z}`));
  return {
    id: 'g' + gNum(a, 'activityId'), src: 'garmin', name: gStr(a, 'activityName') || type, type, sport: gSport(type),
    date: start.slice(0, 10), start, distance: r(gNum(a, 'distance')) || 0, moving: r(gNum(a, 'movingDuration', 'duration')) || 0,
    elev: r(gNum(a, 'elevationGain')) || 0, avgHr: r(gNum(a, 'averageHR')), maxHr: r(gNum(a, 'maxHR')),
    avgW: r(gNum(a, 'avgPower')), np: r(gNum(a, 'normPower')), cal: r(gNum(a, 'calories')),
    cad: r(gNum(a, 'averageRunningCadenceInStepsPerMinute', 'averageBikingCadenceInRevPerMinute', 'averageSwimCadenceInStrokesPerMinute')),
    hrZones: zones.some(z => z != null) ? zones.map(z => Math.round(z || 0)) : undefined,
    trainer: /indoor|virtual|treadmill/.test(type), detailed: true, ...gExtra(a, type),
  };
}
function gExtra(a, type) { // 和 GitHub 同步一樣的專項摘要欄位
  const r0 = v => v == null ? undefined : Math.round(v), r1 = v => v == null ? undefined : Math.round(v * 10) / 10;
  const pick = (keys, f) => { const o = {}; for (const [k, src] of keys) { const v = gNum(a, src); if (v != null) o[k] = f(v); } return Object.keys(o).length ? o : undefined; };
  const pz = [1, 2, 3, 4, 5, 6, 7].map(z => gNum(a, `powerTimeInZone_${z}`));
  const o = { tssG: r0(gNum(a, 'trainingStressScore')), ifG: gNum(a, 'intensityFactor') ?? undefined, vo2: gNum(a, 'vO2MaxValue') ?? undefined,
    pcs: pick([[5, 'maxAvgPower_5'], [30, 'maxAvgPower_30'], [60, 'maxAvgPower_60'], [300, 'maxAvgPower_300'], [1200, 'maxAvgPower_1200'], [3600, 'maxAvgPower_3600'], [7200, 'maxAvgPower_7200'], [18000, 'maxAvgPower_18000']], r0),
    pzG: pz.some(z => z != null) ? pz.map(z => Math.round(z || 0)) : undefined,
    gct: r0(gNum(a, 'avgGroundContactTime')), vo: r1(gNum(a, 'avgVerticalOscillation')), vr: r1(gNum(a, 'avgVerticalRatio')), stride: r0(gNum(a, 'avgStrideLength')), gap: gNum(a, 'avgGradeAdjustedSpeed') ?? undefined,
    swolf: r1(gNum(a, 'averageSwolf')), spl: r1(gNum(a, 'avgStrokes')), dps: gNum(a, 'avgStrokeDistance') ?? undefined, lengths: gNum(a, 'activeLengths') ?? undefined,
    fs: pick([['100', 'fastestSplit_100'], ['400', 'fastestSplit_400'], ['1000', 'fastestSplit_1000'], ['1609', 'fastestSplit_1609'], ['5000', 'fastestSplit_5000'], ['10000', 'fastestSplit_10000'], ['21098', 'fastestSplit_21098'], ['42195', 'fastestSplit_42195']], r1),
    intervals: (a.splitSummaries || []).find(x => x.splitType === 'INTERVAL_ACTIVE')?.noOfSplits, elapsed: r0(gNum(a, 'elapsedDuration', 'duration')), ow: /open_water/.test(type) || undefined };
  return Object.fromEntries(Object.entries(o).filter(([, v]) => v != null));
}
async function gToken(force) {
  const c = store.get(LS_GTOK, null);
  if (!force && c && c.exp > Date.now()) return c.t;
  const r = await fetch(proxyUrl() + G_TOKEN, { method: 'POST', headers: { Authorization: 'ApiKey ' + gKey(), Accept: 'application/json, text/plain' } });
  if (r.status === 401 || r.status === 400 || r.status === 403) throw new Error('Garmin 授權過期，請到設定按 Garmin 的「連結」重新連結');
  if (!r.ok) throw new Error(`連不上 Garmin（${r.status}）`);
  let t = (await r.text()).trim();
  if (t.startsWith('{')) { const j = JSON.parse(t); t = j.access_token || j.accessToken || j.token || ''; }
  t = t.replace(/^"|"$/g, '');
  if (!t) throw new Error('Garmin 沒有回傳 token');
  store.set(LS_GTOK, { t, exp: Date.now() + 23 * 3600e3 });
  return t;
}
async function gGet(path, query) {
  const url = proxyUrl() + path + (query ? '?' + new URLSearchParams(query) : '');
  for (let i = 0; i < 2; i++) {
    const r = await fetch(url, { headers: { Authorization: 'Bearer ' + await gToken(i > 0), Accept: 'application/json' } });
    if (r.status === 401 && i === 0) continue;
    if (r.status === 429) throw new Error('Garmin 請求太頻繁，請稍後再試');
    if (!r.ok) throw new Error(`Garmin 回應錯誤（${r.status}）`);
    const txt = await r.text();
    return txt.trim() ? JSON.parse(txt) : null;
  }
  throw new Error('Garmin 授權過期，請到設定按 Garmin 的「連結」重新連結');
}
async function browserSync(full) {
  if (!gKey() && gLinked()) return (await window.ACCT_GARMIN?.sync?.(full !== 'auto')) ?? true; // Garmin 官方連結：從轉送站拿 Garmin 送來的資料
  if (!gKey()) { if (fileSrc() && full !== 'auto') openWatchPicker(); return true; } // 用上傳檔案的人：沒有 Garmin 可以同步
  if (!proxyUrl()) return toast('網站主人還沒設定 Garmin 轉送站');
  if (S.syncing) return;
  const old = store.get(LS_GDATA, null) || {};
  const t = todayStr();
  const from = !full && old.syncedTo ? addDays(old.syncedTo, -7) : addDays(t, -180);
  const byId = new Map((old.acts || []).map(a => [a.id, a]));
  const W = new Map((old.well || []).map(w => [w.date, w]));
  const put = (d, patch) => { if (!d) return; const c = Object.fromEntries(Object.entries(patch).filter(([, v]) => v != null)); W.set(d, { ...(W.get(d) || { date: d }), ...c }); };
  const wins = [];
  for (let st = from; st <= t; st = addDays(st, 31)) { const e = addDays(st, 30); wins.push([st, e < t ? e : t]); }
  try {
    setSync('連線 Garmin…');
    await gToken();
    for (let i = 0; i < wins.length; i++) {
      const [st, e] = wins[i];
      setSync(`同步 Garmin 中…（${i + 1}/${wins.length}）`);
      for (let off = 0; off < 1000; off += 100) {
        const items = gList(await gGet('/activitylist-service/activities/search/activities', { start: off, limit: 100, startDate: st, endDate: e }), 'activityList', 'activities');
        for (const a of items) { const x = gAct(a); if (x.date) byId.set(x.id, { ...byId.get(x.id), ...x }); }
        if (items.length < 100) break;
      }
      for (const raw of gList(await gGet('/sleep-service/sleep/dailySleepSummariesByDate', { startDate: st, endDate: e }), 'dailySleepSummaries')) {
        const it = raw?.dailySleepDTO || raw;
        put(gDay(it, 'calendarDate'), { sleepS: gNum(it, 'sleepTimeSeconds'), deepS: gNum(it, 'deepSleepSeconds'), remS: gNum(it, 'remSleepSeconds'), sleepScore: gNum(it, 'sleepScores.overall.value'), bed: gHm(gNum(it, 'sleepStartTimestampLocal')), wake: gHm(gNum(it, 'sleepEndTimestampLocal')) });
      }
      for (const raw of gList(await gGet(`/hrv-service/hrv/daily/${st}/${e}`), 'hrvSummaries')) {
        const it = raw?.hrvSummary || raw;
        put(gDay(it, 'calendarDate'), { hrv: gNum(it, 'lastNightAvg'), hrvWeek: gNum(it, 'weeklyAvg'), hrvStatus: gStr(it, 'status'), hrvLow: gNum(it, 'baseline.balancedLow'), hrvHigh: gNum(it, 'baseline.balancedUpper') });
      }
      for (const it of gList(await gGet('/wellness-service/wellness/bodyBattery/reports/daily', { startDate: st, endDate: e }), 'bodyBatteryReports')) {
        const ser = (gAt(it, 'bodyBatteryValuesArray') || []).map(p => Array.isArray(p) ? p[1] : null).filter(v => typeof v === 'number');
        put(gDay(it, 'date', 'calendarDate'), { bbHigh: ser.length ? Math.max(...ser) : null, bbLow: ser.length ? Math.min(...ser) : null });
      }
      for (const it of gList(await gGet('/usersummary-service/v2/dailysummaries', { startDate: st, endDate: e }), 'data')) {
        put(gDay(it, 'calendarDate'), { rhr: gNum(it, 'heartRate.restingValue'), stress: gNum(it, 'stress.avgLevel'), steps: gNum(it, 'movement.steps.value'),
          bbHigh: gNum(it, 'bodyBattery.maxValue'), bbLow: gNum(it, 'bodyBattery.minValue') });
      }
    }
    const data = { acts: [...byId.values()].sort((a, b) => b.start.localeCompare(a.start)), well: [...W.values()].sort((a, b) => b.date.localeCompare(a.date)), syncedTo: t, syncedAt: new Date().toISOString(), v: BROWSER_V };
    store.set(LS_GDATA, data);
    setSync(null);
    applyBrowserData(data);
    toast('同步完成 ✓');
    return true;
  } catch (e) { setSync(null); toast(e.message); return false; }
}
const BROWSER_V = 3;
const gHm = ms => ms ? new Date(ms).toISOString().slice(11, 16) : null; // 讀取欄位改版時加一，會重新抓一次 180 天
function applyBrowserData(data) {
  if (window.ACCT_STUDENT) return; // 教練正在看學生的數據時，不要被自己的同步蓋掉
  data = data || store.get(LS_GDATA, null) || { acts: [], well: [] };
  const R = S.repo || {}, ids = new Set((R.acts || []).map(a => a.id));
  // 同一個 Garmin 帳號（活動編號對得上）＝網站主人本人：一起顯示 GitHub 上的完整分析和教練課表
  const mine = (data.acts || []).filter(a => ids.has(a.id)).length >= 3;
  // 不是網站主人：只用網站共用設定，不帶網站主人的 FTP、配速、賽事；分析結果用自己手機算的
  const pub = c => ({ siteTitle: c?.siteTitle, proxyUrl: c?.proxyUrl, races: [] });
  if (!mine) return applyData(pub(S.baseCfg || S.cfg), data.acts || [], [], { garminSyncedAt: data.syncedAt, browser: true }, data.well || [], { an: window.ACCT_AN || {} });
  const A = new Map(R.acts.map(a => [a.id, a])); for (const a of data.acts) A.set(a.id, { ...A.get(a.id), ...a });
  const W = new Map((R.well || []).map(w => [w.date, w])); for (const w of data.well || []) W.set(w.date, { ...W.get(w.date), ...w });
  applyData(S.baseCfg || S.cfg, [...A.values()].sort((a, b) => b.start.localeCompare(a.start)), R.plan || [], { ...R.meta, garminSyncedAt: data.syncedAt, browser: true, ownerLinked: true },
    [...W.values()].sort((a, b) => b.date.localeCompare(a.date)), { an: { ...(R.an || {}), ...(window.ACCT_AN || {}) }, base: R.base });
  if (window.ACCT_BETA) setTimeout(() => window.ACCT_MIGRATE?.(R, S.baseCfg || {}), 0); else setTimeout(autoUploadLocal, 0);
}
async function startGarmin(v, btn) {
  const has = !!gKey();
  if (!v && !has) return toast('請貼上 Garmin 直接同步的金鑰');
  if (v && !/^[\w.\-~+/=]{20,}$/.test(v)) return toast('金鑰格式看起來不對，請重新複製');
  const label = btn ? btn.textContent : '';
  if (btn) { btn.disabled = true; btn.textContent = '同步中…'; }
  const prev = gKey();
  if (v) { keyBackup(v); try { localStorage.setItem(LS_GKEY, v); localStorage.removeItem(LS_GTOK); } catch { if (btn) { btn.disabled = false; btn.textContent = label; } return toast('這個瀏覽器不能儲存資料，請關閉無痕模式'); } }
  if (!S.baseCfg) { try { const r = await fetch('config.json?t=' + Date.now()); S.baseCfg = r.ok ? await r.json() : S.cfg; } catch { S.baseCfg = S.cfg; } }
  closeSheet();
  const first = !store.get(LS_GDATA, null);
  const ok = await browserSync(true);
  if (btn) { btn.disabled = false; btn.textContent = label; }
  if (!ok && v && !prev) { localStorage.removeItem(LS_GKEY); keyBackup(null); renderWelcome(); return; }
  renderWelcome();
  if (ok && first) openSettings(true);
}
function renderWelcome() {
  const w = $('#welcome'), show = mode() === 'visitor' && !window.ACCT_STUDENT && !window.ACCT_COACH; // 教練（有學生）直接進網站，下方有「學生」
  document.body.classList.toggle('welcoming', show);
  if (show) document.body.classList.add('booted');
  w.hidden = !show;
  if (!show) return;
  // 帳號版新使用者：雲端資料讀完、確定還沒選過運動項目，先問練哪些運動，再連結手錶
  const want = window.ACCT_BETA && window.ACCT_PULLED && !sportsChosen() ? 'sports' : 'link';
  if (w.dataset.ready === want) return;
  w.dataset.ready = want;
  return want === 'sports' ? renderSportsPick(w) : renderLinkWelcome(w); // Garmin 一律用官方連結（不再請人建立金鑰）
  w.innerHTML = `<div class="wl">
    <img class="wl-logo logo-on-dark" src="brand/trilog-logo-white.svg" width="125" height="33" alt="trilog"><img class="wl-logo logo-on-light" src="brand/trilog-logo.svg" width="125" height="33" alt="trilog">
    ${window.ACCT_BETA ? '<button class="btn ghost" id="wlCoachAcct" style="float:right;margin-top:-6px">我是教練 →</button>' : ''}<h1>上傳我的 Garmin</h1>
    <p class="wl-lead">開啟 Garmin 直接同步，馬上看到自己的訓練、睡眠、HRV 和恢復狀態，還能記錄教練課表、倒數比賽。</p>
    <form id="wlForm" class="form" style="grid-template-columns:1fr">
      ${keyField('wl-key', '貼上金鑰')}
    </form>
    <button class="btn wl-go" id="wlGo">上傳我的 Garmin 數據</button>
    <button class="btn ghost wl-go" id="wlOther" style="margin-top:10px">⌚ 不是 Garmin？COROS、Polar、Apple Watch</button>
    ${keyGuide()}
    <p class="wl-safe">🔒 金鑰和數據只存在你這支手機的瀏覽器裡，網站主人看不到。</p>
    ${!isStandalone() && devKind() !== 'pc' ? `<p class="wl-safe">📲 建議先${devKind() === 'ios' ? '按 Safari 的分享鈕 ⬆︎ →「加入主畫面」' : '在 Chrome 選單選「加到主畫面」'}，再從主畫面圖示打開貼金鑰，這樣金鑰才不會被清掉。</p>` : ''}
    <button class="btn ghost wl-go" id="coachIn" style="margin-top:10px">我是教練，觀看學生數據</button>
    <button class="wl-owner" id="ownerSetup">網站主人登入</button>
  </div>`;
  $('#wlGo').onclick = () => startGarmin($('#wl-key').value.trim(), $('#wlGo'));
  $('#wl-key').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); $('#wlGo').click(); } });
  $('#ownerSetup').onclick = openOwnerSetup;
  $('#coachIn').onclick = openCoachLogin;
  bindKeyGuide(w, $('#wl-key'));
}
/* ---------- 設定 Garmin 直接同步的圖解步驟 ---------- */
const GARMIN_KEY_URL = 'https://connect.garmin.com/app/settings/personalApiToken';
function devKind() { const u = navigator.userAgent; return /iPhone|iPad|iPod/.test(u) || (/Macintosh/.test(u) && navigator.maxTouchPoints > 1) ? 'ios' : /Android/.test(u) ? 'android' : 'pc'; }
function keyGuide() {
  const d = devKind();
  const desk = { ios: '網址列左邊的「<b>大小</b>」圖示（Aa）→「<b>切換為桌面版網站</b>」', android: '右上角「<b>⋮</b>」→ 勾選「<b>電腦版網站</b>」', pc: '' };
  const tab = (k, n) => `<button type="button" class="kg-tab${d === k ? ' on' : ''}" data-kg="${k}">${n}</button>`;
  const steps = k => `<ol class="kg-steps" data-kg-body="${k}"${d === k ? '' : ' hidden'}>
      <li><b>打開 Garmin 直接同步設定頁</b><span>按下面橘色按鈕${k === 'pc' ? '' : '，會用瀏覽器打開（不是 Garmin Connect App）'}。</span></li>
      <li><b>登入 Garmin</b><span>平常用 Google 或 Apple 登入的，就按那個按鈕。</span></li>
      ${k === 'pc' ? '' : `<li><b>畫面亂掉或跳到 App？</b><span>改成桌面版：${desk[k]}，再重新整理。</span></li>`}
      <li><b>按「Create Key」</b><span>同意條款，到期時間選<b>一年</b>。</span></li>
      <li><b>複製金鑰</b><span>按旁邊的複製按鈕（或長按選取）。金鑰只會顯示這一次，複製好再關掉。</span></li>
      <li><b>回到這裡貼上</b><span>按上面的「貼上」，再按上傳。</span></li>
    </ol>`;
  return `<div class="kg">
    <div class="kg-h">還沒有金鑰？跟著做，約 2 分鐘</div>
    <div class="kg-tabs">${tab('ios', 'iPhone')}${tab('android', 'Android')}${tab('pc', '電腦')}</div>
    ${steps('ios')}${steps('android')}${steps('pc')}
    <a class="btn kg-open" href="${GARMIN_KEY_URL}" target="_blank" rel="noopener">前往 Garmin 建立金鑰 ↗</a>
    <p class="kg-note">手機上真的找不到 Create Key，就用電腦做一次，金鑰可以用一年。</p>
  </div>`;
}
function bindKeyGuide(root, input) {
  root.querySelectorAll('.kg-tab').forEach(b => b.onclick = () => {
    root.querySelectorAll('.kg-tab').forEach(x => x.classList.toggle('on', x === b));
    root.querySelectorAll('[data-kg-body]').forEach(x => x.hidden = x.dataset.kgBody !== b.dataset.kg);
  });
  const pb = root.querySelector('.kg-paste');
  if (pb) pb.onclick = async () => {
    try { const t = (await navigator.clipboard.readText()).trim(); if (!t) return toast('剪貼簿是空的，先到 Garmin 按 Copy'); input.value = t; toast('已貼上'); }
    catch { input.focus(); toast('請長按輸入框，選「貼上」'); }
  };
}
/* 新使用者第一步：你平常練哪些運動？（可以複選；三項都選＝三鐵） */
function renderSportsPick(w) {
  // 已經有手錶紀錄（例如在別支手機連過 Garmin）：照最近 90 天練過 2 次以上的先勾好
  const pre = new Set(SPORT3.filter(s => S.acts.filter(a => a.sport === s && a.date >= addDays(todayStr(), -90)).length >= 2));
  w.innerHTML = `<div class="wl">
    <img class="wl-logo logo-on-dark" src="brand/trilog-logo-white.svg" width="125" height="33" alt="trilog"><img class="wl-logo logo-on-light" src="brand/trilog-logo.svg" width="125" height="33" alt="trilog">
    <h1>你平常練哪些運動？</h1>
    <p class="wl-lead">可以複選。${pre.size ? '已經照你最近 90 天的手錶紀錄先勾好了，' : ''}之後到「設定 → 運動項目」隨時可以改。</p>
    <div class="sp-pick" role="group" aria-label="運動項目">${SPORT3.map(k => `<button type="button" class="sp-opt" data-sp="${k}" aria-pressed="${pre.has(k)}"><span class="sp-ic" style="background:${SPORTS[k].color}">${SPORTS[k].short}</span><b>${SPORTS[k].name}</b><i class="sp-ck" aria-hidden="true"></i></button>`).join('')}</div>
    <button type="button" class="btn ghost wl-go" id="spAll">三項都練（鐵人三項）</button>
    <button type="button" class="btn wl-go" id="spGo">下一步</button>
    <p class="wl-safe">這只決定畫面先給你看什麼：能力基準、區間、分析和賽事選單只列你有練的。手錶同步進來的紀錄全部都會保存，偶爾練別的運動也照樣算進訓練量和疲勞。</p>
  </div>`;
  const opts = [...w.querySelectorAll('[data-sp]')], go = w.querySelector('#spGo');
  const upd = () => { const n = opts.filter(b => b.getAttribute('aria-pressed') === 'true').length; go.disabled = !n; go.textContent = n ? '下一步' : '至少選一項'; };
  opts.forEach(b => b.onclick = () => { b.setAttribute('aria-pressed', String(b.getAttribute('aria-pressed') !== 'true')); upd(); });
  w.querySelector('#spAll').onclick = () => { opts.forEach(b => b.setAttribute('aria-pressed', 'true')); upd(); go.focus(); };
  go.onclick = () => { const v = opts.filter(b => b.getAttribute('aria-pressed') === 'true').map(b => b.dataset.sp); if (!v.length) return; saveSports(v); renderWelcome(); renderAll(); window.scrollTo(0, 0); };
  upd();
}
/* 設定裡的「運動項目」：三個開關，至少留一個 */
function sportsPicker(id = 'spSet') {
  const cur = mySports();
  return `<div class="sp-pick sp-sm" id="${id}" role="group" aria-label="運動項目">${SPORT3.map(k => `<button type="button" class="sp-opt" data-sp="${k}" aria-pressed="${cur.includes(k)}"><span class="sp-ic" style="background:${SPORTS[k].color}">${SPORTS[k].short}</span><b>${SPORTS[k].name}</b><i class="sp-ck" aria-hidden="true"></i></button>`).join('')}</div>`;
}
function bindSportsPicker(id = 'spSet') {
  const box = document.getElementById(id); if (!box) return;
  box.onclick = e => {
    const b = e.target.closest('[data-sp]'); if (!b) return;
    const on = b.getAttribute('aria-pressed') !== 'true', v = SPORT3.filter(k => k === b.dataset.sp ? on : box.querySelector(`[data-sp="${k}"]`).getAttribute('aria-pressed') === 'true');
    if (!v.length) return toast('至少要留一項運動');
    b.setAttribute('aria-pressed', String(on)); saveSports(v); renderAll();
  };
}
/* 首頁：勾的運動以外，最近 90 天練了不少次的，問一次要不要加進來（不用＝不再問這項） */
function sportHintCard() {
  if (!window.ACCT_BETA || window.ACCT_STUDENT || mode() === 'coach' || mode() === 'visitor' || !sportsChosen() || allThree()) return '';
  const off = store.get(LS_SET, {}).sportHintOff || [], cut = addDays(todayStr(), -90);
  const k = SPORT3.find(s => !doSport(s) && !off.includes(s) && S.acts.filter(a => a.sport === s && a.date >= cut).length >= 3); if (!k) return '';
  const n = S.acts.filter(a => a.sport === k && a.date >= cut).length;
  return `<div class="card hint-card"><h2>要把${SPORTS[k].name}加進你的運動項目嗎？</h2><p class="small muted" style="margin:0 0 10px;line-height:1.6">你最近 90 天有 ${n} 次${SPORTS[k].name}。加進來之後，能力基準、區間和分析也會列出${SPORTS[k].name}。這些紀錄本來就有算進訓練量。</p>
    <div class="row-btns" style="margin:0"><button class="btn" data-sphint-add="${k}">加進來</button><button class="btn ghost" data-sphint-off="${k}">不用</button></div></div>`;
}
document.addEventListener('click', e => {
  const a = e.target.closest('[data-sphint-add]'), o = e.target.closest('[data-sphint-off]');
  if (a) { saveSports([...mySports(), a.dataset.sphintAdd]); toast(`已加入${SPORTS[a.dataset.sphintAdd].name}`); renderAll(); }
  if (o) { const st = store.get(LS_SET, {}); store.set(LS_SET, { ...st, sportHintOff: [...new Set([...(st.sportHintOff || []), o.dataset.sphintOff])] }); renderAll(); }
});
function renderLinkWelcome(w) { // 帳號版：像 RestOrTrain 一樣，按「連結」就好
  w.innerHTML = `<div class="wl">
    <img class="wl-logo logo-on-dark" src="brand/trilog-logo-white.svg" width="125" height="33" alt="trilog"><img class="wl-logo logo-on-light" src="brand/trilog-logo.svg" width="125" height="33" alt="trilog">
    <h1>連結你的手錶</h1>
    <p class="wl-lead">連結 Garmin 之後，訓練、睡眠、HRV 和 Body Battery 會自動同步過來，不用再手動上傳。</p>
    <div class="wl-sync">
      <div class="wl-sh">資料同步</div>
      <div class="src-row"><span class="src-ic" style="background:#0a7ac4">G</span><div class="src-t"><b>Garmin</b><small>活動 · 睡眠 · HRV · Body Battery</small></div><button class="btn" id="wlG">連結</button></div>
      <div class="src-row"><span class="src-ic" style="background:#111;border:1px solid #444">C</span><div class="src-t"><b>COROS</b><small>上傳手錶檔案</small></div><button class="btn ghost" data-wl-up>上傳</button></div>
      <div class="src-row"><span class="src-ic" style="background:#d40f2a">P</span><div class="src-t"><b>Polar</b><small>上傳手錶檔案</small></div><button class="btn ghost" data-wl-up>上傳</button></div>
      <div class="src-row"><span class="src-ic" style="background:#fff;color:#e33">♥</span><div class="src-t"><b>Apple Watch · 其他</b><small>匯出 .fit 上傳</small></div><button class="btn ghost" data-wl-up>上傳</button></div>
    </div>
    <p class="wl-safe">資料存在你自己的帳號，只有你和你邀請的教練看得到。可以隨時在設定裡中斷連結。</p>
    <button class="btn ghost wl-go" id="wlCoachAcct" style="margin-top:16px">我是教練，看學生的數據</button>
  </div>`;
  const toAcct = () => { location.href = 'https://tri.kangyuzt.com/beta'; }; // 舊網址：連結 Garmin 要在帳號版做
  $('#wlG').onclick = () => window.ACCT_GARMIN?.link ? window.ACCT_GARMIN.link() : toAcct();
  if (!window.ACCT_BETA) $('#wlCoachAcct').onclick = toAcct;
  w.querySelectorAll('[data-wl-up]').forEach(b => b.onclick = () => openWatchPicker());
}
function keyField(id, ph) {
  return `<label class="full">Garmin 直接同步<div class="kg-field"><input id="${id}" type="password" placeholder="${ph}" autocomplete="off"><button type="button" class="kg-paste">貼上</button></div></label>`;
}
function openCoachMenu() {
  openSheet(`<h3>教練模式</h3><p class="small muted" style="line-height:1.6">你正在看學生的數據，可以在「課表」頁新增、修改、刪除課表。</p>
    <div class="row-btns"><button class="btn danger" id="coOut">登出教練模式</button><button class="btn ghost" data-close>關閉</button></div>`);
  $('#coOut').onclick = () => { localStorage.removeItem(LS_COACH); closeSheet(); toast('已登出'); load(); };
}
function openSetup() {
  if (window.ACCT_BETA && window.ACCT_GARMIN?.link) return window.ACCT_GARMIN.link(); // Garmin 直接同步：按「連結」授權，不用金鑰
  if (!ghCfg()) { location.href = 'https://tri.kangyuzt.com/beta'; return; }
  const has = !!gKey();
  openSheet(`<h3>看你自己的 Garmin 數據</h3>
    <p class="small muted" style="line-height:1.6">只要貼上 Garmin 直接同步的金鑰，就會同步你的訓練、睡眠、HRV 和 Body Battery。</p>
    <form class="form" id="gkForm">
      ${keyField('gk-key', has ? '已設定（留空表示不變）' : '貼上 Garmin 直接同步的金鑰')}
      <div class="full">${keyGuide()}</div>
    </form>
    <p class="small muted" style="line-height:1.6;margin-top:10px">🔒 金鑰和數據只存在這支手機的瀏覽器裡，網站主人看不到。課表和設定也只存在這支手機。</p>
    <div class="row-btns"><button class="btn" id="gkSave">開始同步</button>${has ? '<button class="btn danger" id="gkClear">移除我的數據</button>' : ''}<button class="btn ghost" data-close>取消</button></div>
    <details style="margin-top:18px"><summary class="small muted">網站主人：用 GitHub 自動同步</summary>
      <div class="row-btns"><button class="btn ghost" id="ownerSetup">GitHub 設定</button></div></details>`);
  $('#gkSave').onclick = () => startGarmin($('#gk-key').value.trim(), $('#gkSave'));
  bindKeyGuide($('#sheet'), $('#gk-key'));
  if ($('#gkClear')) $('#gkClear').onclick = () => {
    const b = $('#gkClear');
    if (!b.dataset.sure) { b.dataset.sure = 1; b.textContent = '確定移除？'; return; }
    for (const k of [LS_GKEY, LS_GDATA, LS_GTOK, LS_PLAN, LS_SET]) localStorage.removeItem(k);
    keyBackup(null);
    closeSheet(); toast('已移除'); renderWelcome();
  };
  $('#ownerSetup').onclick = openOwnerSetup;
}

/* ---------- 網站主人：設定與立即同步（透過 GitHub Actions） ---------- */
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function ghApi(path, opts = {}) {
  const g = ghCfg();
  return fetch(`https://api.github.com/repos/${g.repo}${path}`, { ...opts, cache: 'no-store',
    headers: { Authorization: `Bearer ${g.token}`, Accept: 'application/vnd.github+json', ...(opts.headers || {}) } });
}
function setSync(msg) {
  S.syncing = msg;
  $('#syncInfo').textContent = msg || S.statusText || '';
  $('#refreshBtn').classList.toggle('spin', !!msg);
  const b = $('#syncBtn'); if (b) { b.disabled = !!msg; b.textContent = msg ? '同步中…' : '🔄 立即同步 Garmin'; }
}
let sodiumP;
function loadSealer() {
  return sodiumP ||= new Promise((ok, no) => { const sc = document.createElement('script'); sc.src = 'vendor-sealedbox.js'; sc.onload = ok; sc.onerror = no; document.head.appendChild(sc); });
}
async function setRepoSecret(name, value) {
  const r = await ghApi('/actions/secrets/public-key');
  if (!r.ok) throw new Error(r.status === 403 || r.status === 404 ? 'GitHub 金鑰沒有 Secrets 權限' : `讀取加密金鑰失敗（${r.status}）`);
  const { key, key_id } = await r.json();
  await loadSealer();
  const put = await ghApi(`/actions/secrets/${name}`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ encrypted_value: window.sealSecret(key, value), key_id }) });
  if (!put.ok) throw new Error(`儲存 ${name} 失敗（${put.status}）`);
}
async function loadFromGitHub() {
  const raw = async (path, d) => {
    try { const r = await ghApi(`/contents/${path}?ref=main`, { headers: { Accept: 'application/vnd.github.raw+json' } }); return r.ok ? await r.json() : d; } catch { return d; }
  };
  const [cfg, acts, plan, meta, well, an, base] = await Promise.all([raw('config.json', S.cfg), raw('data/activities.json', []), raw('data/plan.json', []), raw('data/meta.json', {}), raw('data/wellness.json', []), raw('data/analysis.json', {}), raw('data/baselines.json', [])]);
  applyData(cfg, acts, plan, meta, well, { an, base });
}
async function syncNow() {
  if (mode() === 'coach') { await load(); return toast('已重新載入學生數據'); }
  if (mode() === 'garmin') return browserSync(false);
  if (!ghCfg()) return openSetup();
  if (S.syncing) return;
  const t0 = Date.now() - 10000;
  setSync('正在請 GitHub 開始同步…');
  try {
    const r = await ghApi('/actions/workflows/sync.yml/dispatches', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ref: 'main' }) });
    if (r.status !== 204) throw new Error(r.status === 403 || r.status === 404 ? 'GitHub 金鑰沒有 Actions 權限，或 Actions 還沒啟用' : `無法啟動同步（${r.status}）`);
    let run = null;
    for (let i = 0; i < 72; i++) {
      await sleep(5000);
      const j = await (await ghApi('/actions/workflows/sync.yml/runs?event=workflow_dispatch&per_page=5')).json();
      run = (j.workflow_runs || []).find(x => Date.parse(x.created_at) >= t0);
      if (run?.status === 'completed') break;
      setSync(run ? `同步中…（${Math.round((Date.now() - t0) / 1000)} 秒）` : '等待 GitHub 開始…');
    }
    if (!run || run.status !== 'completed') { setSync(null); return toast('同步還沒跑完，稍後再按一次重新整理'); }
    if (run.conclusion !== 'success') {
      setSync(null);
      return openSheet(`<h3>同步失敗</h3><p class="small muted" style="line-height:1.6">常見原因：Garmin 直接同步的金鑰打錯或過期。可以到「設定」重新設定 Garmin 直接同步。</p>
        <div class="row-btns"><a class="btn ghost" style="text-decoration:none" href="${esc(run.html_url)}" target="_blank" rel="noopener">看 GitHub 紀錄</a><button class="btn" id="ghSet">重新設定</button><button class="btn ghost" data-close>關閉</button></div>`);
    }
    setSync('下載最新數據…');
    await loadFromGitHub();
    setSync(null); toast('同步完成 ✓');
  } catch (e) { setSync(null); toast(e.message); }
}
function openOwnerSetup() {
  const g = store.get(LS_GH, {}) || {};
  const guess = location.hostname.endsWith('github.io') ? `${location.hostname.split('.')[0]}/${location.pathname.split('/')[1] || ''}` : '';
  openSheet(`<h3>設定同步</h3>
    <p class="small muted" style="line-height:1.6">設定一次就好。之後每 2 小時會自動同步，也可以隨時按「立即同步」。</p>
    <form class="form" id="ghForm">
      <label class="full">① 你的網站 repo（帳號/名稱）<input id="g-repo" name="repo" value="${esc(g.repo || guess)}" placeholder="例：ken860705-hub/tri-log" autocapitalize="off" autocomplete="off"></label>
      <label class="full">② GitHub 金鑰<input id="g-token" name="token" type="password" placeholder="${g.token ? '已設定（留空表示不變）' : 'github_pat_…'}" autocomplete="off"></label>
      <div class="full small muted" style="line-height:1.6">到 <a href="https://github.com/settings/personal-access-tokens/new" target="_blank" rel="noopener">GitHub 建立金鑰</a>：只選這個 repo，權限開 <b>Contents、Actions、Secrets</b> 三項的「Read and write」。</div>
      <label class="full">③ Garmin 直接同步<input id="g-garmin" name="garmin" type="password" placeholder="${g.garminSet ? '已設定（留空表示不變）' : '貼上 Garmin 直接同步的金鑰'}" autocomplete="off"></label>
      <div class="full small muted" style="line-height:1.6">到 <a href="https://connect.garmin.com/app/settings/personalApiToken" target="_blank" rel="noopener">Garmin Connect 建立金鑰</a>（建議到期時間選一年）。金鑰會加密存進 GitHub，網站和瀏覽器都不會留下。</div>
    </form>
    <div class="row-btns"><button class="btn" id="ghSave">儲存並同步</button>${g.token ? '<button class="btn danger" id="ghClear">登出這支手機</button>' : ''}<button class="btn ghost" data-close>取消</button></div>`);
  $('#ghSave').onclick = async () => {
    const btn = $('#ghSave');
    const repo = $('#g-repo').value.trim().replace(/^https:\/\/github\.com\//, '').replace(/\/$/, ''), token = $('#g-token').value.trim() || g.token, gk = $('#g-garmin').value.trim();
    if (!/^[\w.-]+\/[\w.-]+$/.test(repo) || !token) return toast('請填 repo 和 GitHub 金鑰');
    btn.disabled = true; btn.textContent = '檢查中…';
    const r = await fetch(`https://api.github.com/repos/${repo}`, { headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json' } }).catch(() => null);
    if (!r || !r.ok) { btn.disabled = false; btn.textContent = '儲存並同步'; return toast(r && r.status === 401 ? 'GitHub 金鑰無效' : '找不到這個 repo，或金鑰沒有權限'); }
    store.set(LS_GH, { repo, token, garminSet: g.garminSet || !!gk });
    try {
      if (gk) { btn.textContent = '加密儲存 Garmin 直接同步…'; await setRepoSecret('GARMIN_API_KEY', gk); store.set(LS_GH, { repo, token, garminSet: true }); }
      const local = store.get(LS_PLAN, []);
      if (local.length) { S.plan = await ghSavePlan(list => [...list.filter(x => !local.some(l => l.id === x.id)), ...local.map(x => ({ ...x, src: 'manual' }))]); store.set(LS_PLAN, []); }
    } catch (e) { btn.disabled = false; btn.textContent = '儲存並同步'; return toast(e.message); }
    closeSheet(); renderAll(); toast('設定完成，開始同步');
    syncNow();
  };
  if ($('#ghClear')) $('#ghClear').onclick = () => { localStorage.removeItem(LS_GH); closeSheet(); renderAll(); toast('已登出'); };
}
let toastT;
function toast(msg) { const t = $('#toast'); t.textContent = msg; t.classList.add('show'); clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('show'), 2600); }

/* ---------- 面板與事件 ---------- */
function openSheet(html) { $('#sheet').innerHTML = html; $('#sheet').classList.add('open'); $('#sheetBg').classList.add('open'); }
function closeSheet() { $('#sheet').classList.remove('open'); $('#sheetBg').classList.remove('open'); }

document.addEventListener('click', e => {
  const tab = e.target.closest('.bottom button');
  if (tab) {
    document.querySelectorAll('.bottom button').forEach(b => b.classList.toggle('active', b === tab));
    document.querySelectorAll('.tab').forEach(s => s.classList.toggle('active', s.id === 'tab-' + tab.dataset.tab));
    if (tab.dataset.tab === 'stats') renderStats();
    window.scrollTo(0, 0);
    return;
  }
  if (e.target.closest('[data-close]') || e.target.id === 'sheetBg') return closeSheet();
  const wk = e.target.closest('[data-wk]');
  if (wk) { S.week = wk.dataset.wk === '0' ? 0 : S.week + +wk.dataset.wk; return renderPlan(); }
  const fl = e.target.closest('[data-filter]');
  if (fl) { S.logFilter = fl.dataset.filter; return renderLog(); }
  const rg = e.target.closest('[data-range]');
  if (rg) { S.range = +rg.dataset.range; return renderStats(); }
  const wxd = e.target.closest('[data-wx]');
  if (wxd) return openWeatherDay(wxd.dataset.wx);
  if (e.target.closest('#wxLoc')) return openWeatherLoc();
  if (e.target.id === 'a2hsX') { store.set('trilog.a2hsHide', true); return renderHome(); }
  if (e.target.id === 'coMenu') return openCoachMenu();
  if (e.target.closest('#wlOther, #logImport')) return openWatchPicker();
  if (e.target.closest('#addRace')) return openRaceForm();
  const rr = e.target.closest('[data-race]'); if (rr) return openRaceForm(+rr.dataset.race);
  if (e.target.id === 'addPlan') return openPlanForm();
  const pa = e.target.closest('[data-padd]'); if (pa) return openPlanForm(null, { date: pa.dataset.padd });
  if (e.target.id === 'upLogin') return openOwnerSetup();
  if (e.target.id === 'upLocal') return (async () => { const b = e.target; b.disabled = true; b.textContent = '上傳中…';
    try { const items = store.get(LS_PLAN, []).map(x => ({ ...x, src: 'manual' })); S.plan = await ghSavePlan(list => [...list.filter(x => !items.some(p => p.id === x.id)), ...items]); store.set(LS_PLAN, []); toast(`已上傳 ${items.length} 筆，教練看得到了`); renderAll(); }
    catch (err) { b.disabled = false; b.textContent = '上傳到 GitHub，讓教練也看得到'; toast(err.message); } })();
  if (e.target.id === 'ghSet') return openSetup();
  if (e.target.id === 'syncBtn') return syncNow();
  if (e.target.id === 'editSet') return openSettings();
  const it = e.target.closest('.item[data-act], .item[data-plan]');
  if (it && (it.dataset.act || it.dataset.plan)) return openAct(it.dataset.act, it.dataset.plan);
});
/* 長按課表（週曆、月曆、清單、今日課表）：跳出選單，可以直接刪除或編輯；電腦版按右鍵也可以 */
function planMenu(p) {
  const a = dayView(p.date).rows.find(r => r.p.id === p.id)?.a;
  openSheet(`<div class="grab"></div><h3>${esc(p.title || SPORTS[p.sport]?.name || '課表')}</h3>
    <div class="small muted">${p.date.replace(/-/g, '/')}（${wday(p.date)}）${p.time ? ' ' + p.time : ''} · ${SPORTS[p.sport]?.name || ''}</div>
    ${a ? `<p class="small muted" style="line-height:1.6">這個課表已經配對到「${esc(a.name)}」。刪除課表不會刪掉手錶的紀錄，那筆紀錄會變成課表外的訓練。</p>` : ''}
    <div class="pm-btns"><button class="btn danger" id="pmDel">刪除這個課表</button><button class="btn" id="pmEdit">編輯</button><button class="btn ghost" id="pmOpen">${a ? '打開這筆訓練' : '打開課表'}</button><button class="btn ghost" data-close>取消</button></div>`);
  $('#pmOpen').onclick = () => a ? openAct(a.id, p.id) : openPlanDetail(p);
  $('#pmEdit').onclick = () => openPlanForm(p);
  $('#pmDel').onclick = async () => {
    const b = $('#pmDel');
    if (!b.dataset.sure) { b.dataset.sure = 1; b.textContent = '確定刪除？再按一次'; return; }
    b.disabled = true;
    try { await removePlan(p); closeSheet(); } catch (e) { toast(e.message); b.disabled = false; }
  };
}
(() => {
  let tm = null, sx = 0, sy = 0, swallow = false;
  const hit = e => { const el = e.target.closest?.('[data-plan]'); return el && el.dataset.plan && !el.closest('#sheet .pm-btns') ? el : null; };
  const cancel = () => { clearTimeout(tm); tm = null; };
  const fire = el => { const p = allPlan().find(x => String(x.id) === el.dataset.plan); if (!p) return; swallow = true; try { navigator.vibrate?.(12); } catch {} planMenu(p); };
  document.addEventListener('pointerdown', e => {
    if (e.button > 0) return;
    const el = hit(e); if (!el) return;
    sx = e.clientX; sy = e.clientY; cancel();
    tm = setTimeout(() => { tm = null; fire(el); }, 550);
  }, { passive: true });
  document.addEventListener('pointermove', e => { if (tm && Math.hypot(e.clientX - sx, e.clientY - sy) > 10) cancel(); }, { passive: true });
  document.addEventListener('pointerup', () => { cancel(); if (swallow) setTimeout(() => { swallow = false; }, 450); }, { passive: true });
  document.addEventListener('pointercancel', () => { cancel(); if (swallow) setTimeout(() => { swallow = false; }, 450); }, { passive: true });
  document.addEventListener('scroll', cancel, { passive: true, capture: true });
  // 長按放開後瀏覽器補發的那一下點擊不要再打開課表
  document.addEventListener('click', e => { if (swallow) { e.stopPropagation(); e.preventDefault(); swallow = false; } }, true);
  // Android 長按、電腦按右鍵：用同一個選單，不跳出系統選單
  document.addEventListener('contextmenu', e => { const el = hit(e); if (!el) return; e.preventDefault(); cancel(); if (!document.querySelector('#sheet.open #pmDel')) fire(el); if (e.pointerType === 'mouse' || !('ontouchstart' in window)) swallow = false; });
})();
$('#refreshBtn').onclick = () => (mode() === 'visitor' ? load() : syncNow());
$('#syncInfo').addEventListener('click', () => { if (mode() === 'coach') openCoachMenu(); });
document.addEventListener('keydown', e => { if (e.key === 'Escape') closeSheet(); });

try { localStorage.removeItem('trilog.chat'); } catch {}
window.APP_LOADED = (window.ACCOUNT_READY || Promise.resolve()).then(restoreKey).then(loadLocalAn).then(load);
loadWeather().then(() => { if (S.cfg) renderAll(); });
