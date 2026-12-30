// 從 Garmin 原始 FIT 檔計算專項分析（只用手錶真的記錄到的數據，算不出來的就留空）
import { Decoder, Stream } from '@garmin/fitsdk';
import { unzipSync } from 'fflate';

export const ANALYSIS_V = 6;
export const SWIM2 = 1; // 游泳多存整趟數據、每一趟、心率曲線（舊的分析結果沒有 sw2 的，最近 60 天會補分析一次）
const R = (x, d = 0) => x == null || !Number.isFinite(x) ? null : Math.round(x * 10 ** d) / 10 ** d;
const mean = a => a.length ? a.reduce((x, y) => x + y, 0) / a.length : null;
const ts = t => t instanceof Date ? t.getTime() / 1000 : typeof t === 'number' ? t : Date.parse(t) / 1000;

export function decodeZip(buf) {
  let bytes = new Uint8Array(buf);
  if (bytes[0] === 0x50 && bytes[1] === 0x4b) { const files = unzipSync(bytes); const k = Object.keys(files).find(n => /\.fit$/i.test(n)) || Object.keys(files)[0]; bytes = files[k]; }
  const { messages, errors } = new Decoder(Stream.fromByteArray(bytes)).read({ convertDateTimesToDates: true, expandComponents: true, mergeHeartRates: true });
  if (!messages?.recordMesgs && !messages?.lengthMesgs && errors?.length) throw new Error('FIT 解析失敗：' + errors[0]?.message);
  return messages;
}

// 把紀錄整理成「每秒一筆、只留移動中的秒數」
function perSecond(recs) {
  const rows = recs.filter(r => r.timestamp).map(r => ({ t: Math.round(ts(r.timestamp)), hr: r.heartRate ?? null, p: r.power ?? null, cad: r.cadence ?? null,
    v: r.enhancedSpeed ?? r.speed ?? null, d: r.distance ?? null, alt: r.enhancedAltitude ?? r.altitude ?? null,
    lat: r.positionLat != null ? r.positionLat * 180 / 2 ** 31 : null, lon: r.positionLong != null ? r.positionLong * 180 / 2 ** 31 : null }));
  rows.sort((a, b) => a.t - b.t);
  const out = [];
  for (let i = 0; i < rows.length; i++) {
    const cur = rows[i], nx = rows[i + 1];
    const gap = nx ? nx.t - cur.t : 1;
    const n = gap > 0 && gap <= 5 ? gap : 1; // 超過 5 秒沒資料視為暫停，不補
    for (let k = 0; k < n; k++) out.push(cur);
  }
  return out;
}
const series = (arr, n = 15) => { const o = []; for (let i = 0; i < arr.length; i += n) { const c = arr.slice(i, i + n); o.push(Math.round(c.reduce((a, b) => a + b, 0) / c.length)); } return o; }; // 每 15 秒平均，畫課表比對圖用
// 路線：GPS 點精簡到約 400 點，用 Google polyline 編碼；每點附上功率（W）或速度（cm/s）讓地圖上色
function encPoly(pts) {
  let out = '', pl = 0, pn = 0;
  const enc = v => { v = v < 0 ? ~(v << 1) : v << 1; let s = ''; while (v >= 0x20) { s += String.fromCharCode((0x20 | (v & 0x1f)) + 63); v >>= 5; } return s + String.fromCharCode(v + 63); };
  for (const [la, lo] of pts) { const a = Math.round(la * 1e5), b = Math.round(lo * 1e5); out += enc(a - pl) + enc(b - pn); pl = a; pn = b; }
  return out;
}
function route(rows) {
  const g = rows.filter((r, i) => r.lat != null && r.lon != null && Math.abs(r.lat) > 0.01 && (i === 0 || rows[i - 1] !== r));
  if (g.length < 60) return null;
  const step = Math.max(1, Math.ceil(g.length / 400)), pts = [], val = [], hasP = g.some(r => (r.p ?? 0) > 0);
  for (let i = 0; i < g.length; i += step) {
    const c = g.slice(i, i + step); pts.push([c[0].lat, c[0].lon]);
    const xs = c.map(r => hasP ? r.p : r.v).filter(x => x != null);
    val.push(xs.length ? Math.round(xs.reduce((a, b) => a + b, 0) / xs.length * (hasP ? 1 : 100)) : 0);
  }
  return { e: encPoly(pts), c: val, k: hasP ? 'p' : 'v' };
}
function bestMean(arr, w) { // 最佳 w 秒平均
  if (arr.length < w) return null;
  let s = 0, best = -1;
  for (let i = 0; i < arr.length; i++) { s += arr[i]; if (i >= w) s -= arr[i - w]; if (i >= w - 1 && s > best) best = s; }
  return best / w;
}
function np(arr) {
  if (arr.length < 60) return null;
  const r = []; let s = 0;
  for (let i = 0; i < arr.length; i++) { s += arr[i]; if (i >= 30) s -= arr[i - 30]; if (i >= 29) r.push((s / 30) ** 4); }
  return mean(r) ** 0.25;
}
function seg(rows, k) { const avg = f => mean(rows.map(f).filter(x => x != null)); return { p: avg(r => r.p), hr: avg(r => r.hr), v: avg(r => r.v), cad: avg(r => r.cad), n: rows.length, k }; }
function halves(rows) { const h = Math.floor(rows.length / 2); return [seg(rows.slice(0, h)), seg(rows.slice(h))]; }
function bins(rows, val, minN) { // 同心率（每 5 bpm 一格）下的平均功率／速度
  const B = {};
  for (const r of rows) { const x = val(r); if (r.hr == null || x == null) continue; const b = Math.floor(r.hr / 5) * 5; (B[b] ||= [0, 0]); B[b][0] += x; B[b][1]++; }
  return Object.fromEntries(Object.entries(B).filter(([, [, n]]) => n >= minN).map(([b, [s, n]]) => [b, R(s / n, 2)]));
}
function lapsOf(m, sport) {
  return (m.lapMesgs || []).slice(0, 80).map(l => ({
    t: R(l.totalTimerTime ?? l.totalElapsedTime), d: R(l.totalDistance), hr: R(l.avgHeartRate), mhr: R(l.maxHeartRate),
    p: sport === 'bike' || sport === 'run' ? R(l.avgPower) : undefined, np: sport === 'bike' ? R(l.normalizedPower) : undefined,
    cad: R(l.avgCadence ?? l.avgRunningCadence), v: R(l.enhancedAvgSpeed ?? l.avgSpeed, 3), int: l.intensity || null,
    str: sport === 'swim' ? R(l.totalStrokes ?? l.totalCycles) : undefined, len: sport === 'swim' ? l.numActiveLengths ?? null : undefined,
  }));
}
function thresholds(m) {
  const z = [...(m.timeInZoneMesgs || []), ...(m.zonesTargetMesgs || [])];
  const ftp = z.map(x => x.functionalThresholdPower).find(v => v > 0) ?? null;
  const lthr = z.map(x => x.thresholdHeartRate).find(v => v > 0) ?? null;
  const w = (m.userProfileMesgs || []).map(x => x.weight).find(v => v > 0) ?? null;
  return { ftp: R(ftp), lthr: R(lthr), wkg: R(w, 1) };
}

function analyzeBike(m, rows, act) {
  const mv = rows.filter(r => r.p != null || (r.v ?? 0) > 0.5);
  const pw = mv.map(r => r.p ?? 0);
  if (pw.filter(x => x > 0).length < 120) return { hasPower: false, ...lapOnly(m, 'bike') };
  const avg = mean(pw), npw = np(pw), hrs = mv.filter(r => r.hr != null);
  const pc = Object.fromEntries([5, 30, 60, 300, 1200, 3600, 7200, 10800].map(w => [w, R(bestMean(pw, w))]).filter(([, v]) => v != null));
  const out = { hasPower: true, dur: mv.length, avgP: R(avg), np: R(npw), vi: R(npw / avg, 3), kj: R(pw.reduce((a, b) => a + b, 0) / 1000), pc };
  if (hrs.length > 600) out.ef = R(npw / mean(hrs.map(r => r.hr)), 3);
  // 心率解耦：前 10 分鐘熱身不算，前後半比較 功率/心率
  if (mv.length >= 2400) {
    const body = mv.slice(Math.min(600, Math.floor(mv.length * .15)));
    const [a, b] = halves(body);
    if (a.hr && b.hr && a.p && b.p) { out.dec = R(((a.p / a.hr) - (b.p / b.hr)) / (a.p / a.hr) * 100, 1); out.h1 = { p: R(a.p), hr: R(a.hr) }; out.h2 = { p: R(b.p), hr: R(b.hr) }; }
  }
  // 後段功率衰退與抗疲勞（分成三段，看每段最佳 5／20 分鐘）
  if (mv.length >= 3600) {
    const n = Math.floor(pw.length / 3), parts = [0, 1, 2].map(i => pw.slice(i * n, (i + 1) * n));
    out.thirds = parts.map((p, i) => ({ p: R(mean(p)), b5: R(bestMean(p, 300)), b20: R(bestMean(p, 1200)), kjBefore: R(pw.slice(0, i * n).reduce((a, b) => a + b, 0) / 1000) }));
  }
  out.hrBins = bins(mv.filter(r => (r.p ?? 0) > 0), r => r.p, 300);
  const ph = {}; for (const p of pw) { const b = Math.floor(p / 5) * 5; ph[b] = (ph[b] || 0) + 1; } out.ph = ph; // 每 5 瓦累積秒數（用網站的 FTP 算區間）
  const ftp = thresholds(m).ftp || act?.ftp;
  if (ftp) { const lim = [.55, .75, .9, 1.05, 1.2, 1.5].map(x => x * ftp), z = [0, 0, 0, 0, 0, 0, 0]; for (const p of pw) { let i = lim.findIndex(l => p < l); z[i < 0 ? 6 : i]++; } out.pz = z; out.pzFtp = R(ftp); }
  out.ps = series(pw);
  out.et = mv.filter((_, i) => i % 15 === 0).map(r => r.t - rows[0].t); // 每 15 秒那一格開始時的「經過時間」（含暫停），課表比對顯示時間用
  if (mv.some(r => r.hr)) { const h = mv.map(r => r.hr ?? 0), o = []; for (let i = 0; i < h.length; i += 15) { const c = h.slice(i, i + 15).filter(x => x > 0); o.push(c.length ? Math.round(c.reduce((a, b) => a + b, 0) / c.length) : 0); } out.hs = o; out.hv = 2; } // 心率和功率用同一段時間，圖才對得齊
  out.vs = series(mv.map(r => Math.round((r.v ?? 0) * 100))); // 速度（cm/s），活動圖表用
  if (mv.some(r => r.cad)) out.cs = series(mv.map(r => r.cad ?? 0)); // 踏頻
  out.laps = lapsOf(m, 'bike');
  return out;
}
function lapOnly(m, sp) { return { laps: lapsOf(m, sp) }; }

function distSplits(rows, step) { // 每 step 公尺的時間與平均心率
  const out = []; let last = 0, lt = 0, hr = [];
  rows.forEach((r, i) => { if (r.hr != null) hr.push(r.hr); if (r.d != null && r.d - last >= step) { out.push({ t: i - lt, hr: R(mean(hr)) }); last += step; lt = i; hr = []; } });
  return out;
}
function bestDist(rows, D) { // 最快跑完 D 公尺的秒數
  const d = rows.map(r => r.d); let j = 0, best = null;
  for (let i = 0; i < d.length; i++) { if (d[i] == null) continue; while (j < i && d[j + 1] != null && d[i] - d[j + 1] >= D) j++; if (d[j] != null && d[i] - d[j] >= D) { const t = i - j; if (best == null || t < best) best = t; } }
  return best;
}
function firstN(rows, D) { const i = rows.findIndex(r => r.d != null && r.d >= D); if (i < 0) return null; const part = rows.slice(0, i + 1); return { t: i + 1, hr: R(mean(part.map(r => r.hr).filter(x => x != null))) }; }
function analyzeRun(m, rows, act) {
  const mv = rows.filter(r => (r.v ?? 0) > 0.8);
  if (mv.length < 300 || !mv.some(r => r.d != null)) return lapOnly(m, 'run');
  const dist = mv.at(-1).d - (mv[0].d || 0);
  const out = { dur: mv.length, km: distSplits(mv.map(r => ({ ...r, d: r.d - (mv[0].d || 0) })), 1000).slice(0, 60) };
  const z = mv.map(r => ({ ...r, d: r.d != null ? r.d - (mv[0].d || 0) : null }));
  out.first1k = firstN(z, 1000); out.first3k = dist >= 3000 ? firstN(z, 3000) : null;
  if (mv.length >= 1800) {
    const body = mv.slice(Math.min(600, Math.floor(mv.length * .15)));
    const [a, b] = halves(body);
    if (a.hr && b.hr && a.v && b.v) { out.dec = R(((a.v / a.hr) - (b.v / b.hr)) / (a.v / a.hr) * 100, 1); out.h1 = { v: R(a.v, 3), hr: R(a.hr) }; out.h2 = { v: R(b.v, 3), hr: R(b.hr) }; }
  }
  if (dist >= 12000) { const i = z.findIndex(r => r.d != null && r.d >= dist - 5000); const L = z.slice(i); out.last5k = { t: L.length, hr: R(mean(L.map(r => r.hr).filter(x => x != null))), v: R(5000 / L.length, 3) }; }
  out.best = Object.fromEntries([[1000, '1k'], [5000, '5k'], [10000, '10k'], [21097, 'half'], [42195, 'full']].filter(([D]) => dist >= D).map(([D, k]) => [k, bestDist(z, D)]).filter(([, v]) => v));
  out.hrBins = bins(mv, r => r.v, 180);
  out.vs = series(mv.map(r => Math.round((r.v ?? 0) * 100)));
  out.et = mv.filter((_, i) => i % 15 === 0).map(r => r.t - rows[0].t);
  out.laps = lapsOf(m, 'run');
  return out;
}

function analyzeSwim(m, rows, act) {
  const pool = (m.sessionMesgs || [])[0]?.poolLength || act?.poolLength || null;
  const L = (m.lengthMesgs || []).filter(l => (l.lengthType || 'active') === 'active' && (l.totalTimerTime ?? l.totalElapsedTime) > 0);
  const out = { laps: lapsOf(m, 'swim').filter(l => l.d > 0), sw2: 1 };
  // 整趟的數據（和 Garmin Connect「數據」頁一樣的欄位）：手錶檔案有寫才放，沒有的留空
  const sess = (m.sessionMesgs || [])[0] || {}, t0 = sess.startTime ? ts(sess.startTime) : null;
  const nAct = sess.numActiveLengths ?? L.length, str = sess.totalStrokes ?? sess.totalCycles ?? (L.length ? L.reduce((x, l) => x + (l.totalStrokes || 0), 0) || null : null);
  const ss = { str: R(str), cad: R(sess.avgSwimmingCadence ?? sess.avgCadence), spl: R(sess.avgStrokesPerLength ?? (str && nAct ? str / nAct : null), 1), swolf: R(sess.avgSwolf),
    vmax: R(sess.enhancedMaxSpeed ?? sess.maxSpeed, 3), timer: R(sess.totalTimerTime), mov: R(sess.totalMovingTime), el: R(sess.totalElapsedTime),
    te: R(sess.totalTrainingEffect, 1), ate: R(sess.totalAnaerobicTrainingEffect, 1), load: R(sess.trainingLoadPeak), cal: R(sess.totalCalories) };
  out.ss = Object.fromEntries(Object.entries(ss).filter(([, v]) => v != null && v > 0));
  // 每一趟：[從開始算第幾秒, 這趟秒數, 划數]，畫配速、划數、SWOLF 長條圖用
  if (t0 != null && L.length) out.ln = L.filter(l => l.startTime).slice(0, 400).map(l => [R(ts(l.startTime) - t0), R(l.totalTimerTime ?? l.totalElapsedTime, 1), l.totalStrokes ?? 0]);
  // 心率：照經過時間（含休息）每 15 秒平均一次，跟每一趟的長條圖用同一條時間軸
  if (t0 != null) {
    const B = []; for (const r of m.recordMesgs || []) { if (!r.timestamp || !(r.heartRate > 30)) continue; const b = Math.floor((ts(r.timestamp) - t0) / 15); if (b < 0 || b > 4000) continue; (B[b] ||= [0, 0]); B[b][0] += r.heartRate; B[b][1]++; }
    if (B.length) out.hse = Array.from(B, x => x ? Math.round(x[0] / x[1]) : 0);
  }
  if (pool && L.length >= 4) {
    const one = l => { const t = l.totalTimerTime ?? l.totalElapsedTime, s = l.totalStrokes || null; return { t, s, swolf: s ? t + s : null, rate: l.avgSwimmingCadence ?? (s ? s / t * 60 : null), stroke: l.swimStroke || null }; };
    const xs = L.map(one), agg = a => ({ pace: R(mean(a.map(x => x.t)) / pool * 100), swolf: R(mean(a.map(x => x.swolf).filter(Boolean)), 1), rate: R(mean(a.map(x => x.rate).filter(Boolean)), 1), dps: R(pool / mean(a.map(x => x.s).filter(Boolean)), 2) });
    const free = xs.filter(x => !x.stroke || x.stroke === 'freestyle');
    out.pool = pool; out.lengths = xs.length; out.all = agg(free.length >= 4 ? free : xs);
    const h = Math.floor(free.length / 2);
    if (free.length >= 16) { out.h1 = agg(free.slice(0, h)); out.h2 = agg(free.slice(h)); }
    out.strokes = Object.entries(xs.reduce((o, x) => (o[x.stroke || 'unknown'] = (o[x.stroke || 'unknown'] || 0) + 1, o), {})).map(([k, n]) => [k, n]);
  } else if (rows.length > 300) { // 開放水域：用速度紀錄看前後半
    const mv = rows.filter(r => (r.v ?? 0) > 0.2);
    if (mv.length > 300) { const [a, b] = halves(mv); out.h1 = { pace: R(100 / a.v), hr: R(a.hr), rate: R(a.cad, 1) }; out.h2 = { pace: R(100 / b.v), hr: R(b.hr), rate: R(b.cad, 1) }; out.ow = true; }
  }
  return out;
}

export function analyze(buf, act) {
  const m = decodeZip(buf);
  const rows = perSecond(m.recordMesgs || []);
  const base = { v: ANALYSIS_V, ...thresholds(m) };
  const hh = {}; for (const r of rows) if (r.hr > 30) hh[r.hr] = (hh[r.hr] || 0) + 1; // 每個心率值累積幾秒（拿來用儲備心率算區間）
  if (Object.keys(hh).length) base.hh = hh;
  if (act.sport === 'bike' || act.sport === 'run') {
    const moving = rows.filter(r => (r.v ?? 0) > 0.5 || (r.p ?? 0) > 0);
    if (moving.some(r => r.hr)) { const h = moving.map(r => r.hr ?? 0), o = []; for (let i = 0; i < h.length; i += 15) { const c = h.slice(i, i + 15).filter(x => x > 0); o.push(c.length ? Math.round(c.reduce((a, b) => a + b, 0) / c.length) : 0); } base.hs = o; } // 沒訊號的秒數不算進平均
    const rt = route(rows); if (rt) base.route = rt;
  }
  const sess = (m.sessionMesgs || [])[0] || {};
  if (act.sport === 'bike') return { ...base, ...analyzeBike(m, rows, act) };
  if (act.sport === 'run') return { ...base, ...analyzeRun(m, rows, act), elev: R(sess.totalAscent) };
  if (act.sport === 'swim') return { ...base, ...analyzeSwim(m, rows, act) };
  return base;
}

// 上傳的手錶檔案（COROS、Polar、Apple Watch 經 HealthFit 匯出、Suunto、Wahoo…）：從 FIT 的 session 做出活動摘要
const SPORT_MAP = { running: 'run', cycling: 'bike', eBiking: 'bike', swimming: 'swim', training: 'strength', fitnessEquipment: 'strength', hiit: 'strength' };
export function summarize(buf) {
  const m = decodeZip(buf), S = m.sessionMesgs || [];
  if (!S.length) throw new Error('檔案裡沒有運動紀錄');
  const dev = (m.deviceInfoMesgs || []).find(d => d.manufacturer) || (m.fileIdMesgs || [])[0] || {};
  const rows = S.length === 1 ? perSecond(m.recordMesgs || []) : [];
  const avgOf = f => { const v = rows.map(f).filter(x => x != null && x > 0); return v.length ? mean(v) : null; };
  const fb = rows.length ? { d: rows.map(r => r.d).filter(x => x != null).at(-1), hr: avgOf(r => r.hr), mhr: Math.max(0, ...rows.map(r => r.hr || 0)) || null, p: avgOf(r => r.p) } : {};
  return S.map((s, i) => {
    const t = s.startTime instanceof Date ? s.startTime : new Date(ts(s.startTime) * 1000);
    const off = (m.activityMesgs?.[0]?.localTimestamp && m.activityMesgs[0].timestamp) ? (ts(m.activityMesgs[0].localTimestamp) - ts(m.activityMesgs[0].timestamp)) : 8 * 3600; // 沒有時區資訊就用台灣時間
    const loc = new Date(t.getTime() + off * 1000).toISOString().slice(0, 19);
    const sport = SPORT_MAP[s.sport] || 'other', sub = String(s.subSport || '');
    const name = { run: '跑步', bike: '自行車', swim: '游泳', strength: '肌力訓練', other: '運動' }[sport] + (/indoor|virtual|treadmill|trainer/i.test(sub) ? '（室內）' : '');
    return {
      id: 'f' + Math.round(t.getTime() / 1000) + (S.length > 1 ? '_' + i : ''), src: 'file', name, type: String(s.sport || ''), sport,
      date: loc.slice(0, 10), start: loc, distance: R(s.totalDistance ?? fb.d) || 0, moving: R(s.totalTimerTime ?? s.totalElapsedTime) || 0,
      elev: R(s.totalAscent) || 0, avgHr: R(s.avgHeartRate ?? fb.hr), maxHr: R(s.maxHeartRate ?? fb.mhr), avgW: R(s.avgPower ?? fb.p), np: R(s.normalizedPower),
      cal: R(s.totalCalories), cad: R(s.avgCadence != null ? (sport === 'run' ? s.avgCadence * (s.avgCadence < 120 ? 2 : 1) : s.avgCadence) : null),
      trainer: /indoor|virtual|treadmill|trainer/i.test(sub), device: String(dev.manufacturer || ''), detailed: true, multi: S.length > 1,
    };
  });
}
