/* 網站版本：每次上線改這裡；部署時間和 Commit 由 Vercel 部署時寫進 version.json */
const APP_VERSION = '2026.12.31-r1'; window.APP_VERSION = APP_VERSION;

/* ===== 核心計算：全站共用的訓練區間、資料品質、強度（IF／TSS）、課表完成率 =====
   每一頁都從這裡拿數字，避免各頁各算各的、互相對不上。 */

/* ---------- 能力基準的生效日期 ----------
   每次修改能力基準都會留一筆紀錄（日期＋改了哪些數值）。每一筆活動、每一個閾值分開查：
     歷史實際：活動當天或之前最近一次修改的數值（kind: 'hist'）
     目前設定：最後一次修改以後的活動，用現在的設定（kind: 'set'）
     回推估算：活動早於這個閾值的第一筆紀錄，只能拿第一筆往前套用，會明確標示（kind: 'backfill'）
     手動設定、沒有修改紀錄：目前設定往前套用（kind: 'set0'）
     資料不足：從來沒填，系統預設值不拿來計算強度（kind: 'default'）
   Garmin 手錶裡記錄的 FTP／閾值心率只當參考顯示，不會自動拿來計算，也不覆寫你的設定。 */
const BASE_DEF = {
  ftp: { cfg: 'ftp', name: '自行車 FTP', fmt: v => `${v} W` },
  css: { cfg: 'cssPer100m', name: '游泳 CSS', fmt: v => `${mmss(v)}/100m` },
  runT: { cfg: 'runThresholdPace', name: '跑步閾值配速', fmt: v => `${mmss(v)}/km` },
  runFtp: { cfg: 'runFtp', name: '跑步功率閾值', fmt: v => `${v} W`, opt: 1 },
  lthr: { cfg: 'lthr', name: '跑步閾值心率', fmt: v => `${v} bpm` },
  bikeLthr: { cfg: 'bikeLthr', name: '自行車閾值心率', fmt: v => `${v} bpm`, opt: 1 },
  swimLthr: { cfg: 'swimLthr', name: '游泳閾值心率', fmt: v => `${v} bpm`, opt: 1 },
  maxHr: { cfg: 'maxHr', name: '最大心率', fmt: v => `${v} bpm` },
  weightKg: { cfg: 'weightKg', name: '體重', fmt: v => `${v} kg` },
};
let _cfgAtMemo = { sig: '', m: new Map() };
function cfgAt(d) {
  const c = cfg(), H = (S.base || []).filter(x => x && x.date).sort((a, b) => a.date.localeCompare(b.date));
  const sig = [H.length, H.at(-1)?.date, JSON.stringify(c)].join('|');
  if (_cfgAtMemo.sig !== sig) _cfgAtMemo = { sig, m: new Map() };
  const key = d || '';
  if (_cfgAtMemo.m.has(key)) return _cfgAtMemo.m.get(key);
  const out = { ...c, src: {} };
  for (const k in BASE_DEF) {
    const def = BASE_DEF[k], cur = k === 'css' ? c.css : k === 'runT' ? c.runT : c[def.cfg];
    const isDefault = !def.opt && (c.unset || []).includes(def.cfg), has = def.opt ? +cur > 0 : !isDefault;
    const E = H.filter(x => +x[k] > 0);
    let v = has ? +cur : def.opt ? null : +cur, kind, from = null;
    if (!E.length) kind = has ? 'set0' : def.opt ? 'none' : 'default';
    else if (!d || d >= E.at(-1).date) { from = E.at(-1).date; if (has) { kind = 'set'; } else { v = +E.at(-1)[k]; kind = 'hist'; } }
    else if (d < E[0].date) { v = +E[0][k]; kind = 'backfill'; from = E[0].date; }
    else { const e = [...E].reverse().find(x => x.date <= d); v = +e[k]; kind = 'hist'; from = e.date; }
    out.src[k] = { v, kind, from };
    if (v != null) { if (k === 'css') out.css = v; else if (k === 'runT') out.runT = v; else out[def.cfg] = v; }
  }
  out.cssPer100m = mmss(out.css); out.runThresholdPace = mmss(out.runT);
  _cfgAtMemo.m.set(key, out);
  return out;
}
/* 某個閾值的來源說明，例如「12/27 第一次設定的 FTP 184 W 回推估算」 */
function baseNote(c, k) {
  const s = c.src?.[k], def = BASE_DEF[k]; if (!s) return '';
  const day = x => x ? x.slice(5).replace('-', '/') : '';
  const val = s.v != null ? def.fmt(s.v) : '';
  return {
    hist: `${day(s.from)} 起生效的${def.name} ${val}`,
    set: `目前設定的${def.name} ${val}（${day(s.from)} 起）`,
    backfill: `${def.name} ${val}（回推估算：這天比第一筆紀錄 ${day(s.from)} 早，用第一筆往前套用）`,
    set0: `手動設定的${def.name} ${val}（沒有修改紀錄，往前套用）`,
    default: `${def.name}還沒設定`,
    none: `沒有設定${def.name}`,
  }[s.kind] || '';
}
const baseOk = (c, k) => c.src?.[k] && !['default', 'none'].includes(c.src[k].kind) && c.src[k].v > 0;

/* ---------- 訓練區間 ----------
   先用基準值算出「整數」邊界（瓦、秒），分類和顯示都用同一組邊界，
   所以不會出現 102 W、139 W 這種沒有區間可歸的空缺，也不會重疊。 */
const ZONE_DEF = {
  // 自行車功率：×FTP（Coggan 7 區）
  power: { names: ['恢復', '耐力', '節奏', '閾值', '最大攝氧', '無氧', '神經肌肉'], cut: [.55, .75, .90, 1.05, 1.20, 1.50] },
  // 跑步配速：×閾值配速（秒/km，數字越大越慢），由慢到快
  run: { names: ['恢復', '有氧', '節奏', '閾值', '速度'], cut: [1.29, 1.14, 1.06, .99] },
  // 游泳配速：CSS ＋幾秒（秒/100m），由慢到快
  swim: { names: ['恢復', '有氧', '節奏', '閾值', '速度'], off: [13, 7, 3, -2] },
  hr: { names: ['恢復', '有氧', '節奏', '閾值', '最大'] },
};
function zoneEdges(kind, c = cfg()) {
  if (kind === 'power') return ZONE_DEF.power.cut.map(x => Math.round(c.ftp * x));
  if (kind === 'run') return ZONE_DEF.run.cut.map(x => Math.round(c.runT * x));
  if (kind === 'swim') return ZONE_DEF.swim.off.map(x => Math.round(c.css + x));
  if (kind === 'hr') return hrBounds(c.date); // [Z1 下限, Z2, Z3, Z4, Z5 下限, 最大心率]
  return [];
}
/* 數值 → 區間（0＝Z1）。功率／心率：數字越大區間越高；配速：秒數越小（越快）區間越高 */
function zoneOf(kind, v, c = cfg()) {
  if (v == null || !Number.isFinite(+v)) return -1;
  const e = zoneEdges(kind, c), x = Math.round(+v);
  if (kind === 'power') { const i = e.findIndex(b => x < b); return i < 0 ? e.length : i; }
  if (kind === 'hr') { for (let i = 4; i >= 1; i--) if (x >= e[i]) return i; return 0; }
  const i = e.findIndex(b => x >= b); return i < 0 ? e.length : i;
}
/* 給表格顯示用：每一區的範圍文字（和 zoneOf 用同一組邊界） */
function zoneRows(kind, c = cfg()) {
  const e = zoneEdges(kind, c), N = ZONE_DEF[kind].names;
  if (kind === 'power') return N.map((name, i) => ({ z: 'Z' + (i + 1), name, txt: i === 0 ? `0–${e[0] - 1} W` : i === N.length - 1 ? `${e[i - 1]} W 以上（含）` : `${e[i - 1]}–${e[i] - 1} W`, pct: (P => i === 0 ? `<${P[0]}%` : i === N.length - 1 ? `≥${P[i - 1]}%` : `${P[i - 1]}–${P[i] - 1}%`)(ZONE_DEF.power.cut.map(x => Math.round(x * 100))) }));
  // 百分比和瓦數同一個規則：每區包含下限、不含上限。例如 FTP 184：150% ＝ 276 W，276 W 算 Z7
  if (kind === 'hr') return N.map((name, i) => ({ z: 'Z' + (i + 1), name, txt: i === 0 ? `${e[1] - 1} 以下` : i === 4 ? `${e[4]} 以上` : `${e[i]}–${e[i + 1] - 1}` }));
  const u = kind === 'swim' ? '/100m' : '/km';
  return N.map((name, i) => ({ z: 'Z' + (i + 1), name, txt: i === 0 ? `${mmss(e[0])} 或更慢` : i === N.length - 1 ? `${mmss(e[i - 1] - 1)} 或更快` : `${mmss(e[i])}–${mmss(e[i - 1] - 1)}`, u }));
}
/* 甜蜜點：刻意跨在 Z3 上段和 Z4 下段，獨立標示，不算一個區間 */
function sweetSpot(c = cfg()) { return [Math.round(c.ftp * .88), Math.round(c.ftp * .94)]; }

/* ---------- 資料品質 ----------
   每一筆活動逐欄檢查。原始資料不刪不改，只標出哪些欄位不能用、為什麼。
   例如距離錯了但時間和心率正常：距離、配速不算進統計，時間、心率照常分析。 */
/* 手錶沒給移動時間（0）但有經過時間：改用經過時間（含暫停），並標示出來。不修改原始資料，只在網站裡換算 */
function fixTime(a) { return a && !(+a.moving > 0) && +a.elapsed > 0 && +a.elapsed <= 24 * 3600 ? { ...a, moving: +a.elapsed, movingFromElapsed: true } : a; }
const DQ_MAX_SPEED = { swim: 2.0, run: 7, bike: 25 }; // 公尺／秒，超過就不可能（游泳 0:50/100m、跑步 2:23/km、騎車 90 km/h）
const DQ_MIN_SPEED = { run: 0.8, bike: 1.2 };        // 有距離但慢到不合理（跑步 20:50/km、騎車 4.3 km/h），多半是 GPS 沒抓到
/* 心率只有一部分時間有訊號（例如心率帶中途才連上）：Garmin 的平均心率會把沒訊號的時間當 0 算進去，變得很低。
   回傳 { avg: 有訊號那段的平均, max, m: 有訊號的分鐘, M: 全程分鐘, part: 只有一部分有訊號 }；沒有逐點心率就回傳 null。只在網站裡換算，不改原始資料 */
const _hrc = new Map();
function hrCover(a) {
  const hs = a && S.an?.[a.id]?.hs; if (!hs?.length) return null;
  const key = a.id + '|' + hs.length + '|' + (a.avgHr || 0); if (_hrc.has(key)) return _hrc.get(key);
  let n = 0, sum = 0, mx = 0; for (const h of hs) if (h > 30) { n++; sum += h; if (h > mx) mx = h; }
  const r = n ? { avg: Math.round(sum / n), max: mx, m: Math.round(n / 4), M: Math.round(hs.length / 4), part: hs.length >= 40 && n / hs.length < .8 } : null;
  if (_hrc.size > 3000) _hrc.clear(); _hrc.set(key, r); return r;
}
/* 畫面上顯示的平均心率：只有一部分有訊號、而且 Garmin 的平均明顯偏低時，改顯示有訊號那段的平均 */
function avgHrShow(a) {
  const c = hrCover(a);
  if (c?.part && a.avgHr && a.avgHr < c.avg * .85) return { v: c.avg, part: true, m: c.m, M: c.M, raw: a.avgHr };
  return a?.avgHr ? { v: a.avgHr, part: false } : null;
}
const _dq = new Map();
function dq(a) {
  if (!a) return { bad: {}, why: [], skip: true };
  const key = [a.id, a.moving, a.distance, a.avgW, a.np, a.avgHr, a.maxHr, a.lengths, a.swolf, S.an?.[a.id]?.err ? 1 : 0, S.an?.[a.id]?.hs?.length || 0].join('|');
  const hit = _dq.get(key); if (hit) return hit;
  const bad = {}, why = [], add = (f, t) => { if (!bad[f]) bad[f] = t; if (!why.includes(t)) why.push(t); };
  const sp = a.sport, mv = +a.moving || 0, d = +a.distance || 0, v = mv > 0 ? d / mv : 0;
  if (a.movingFromElapsed) add('moving', '手錶沒有記錄移動時間，改用經過時間（含暫停）計算，時數和 TSS 可能偏高');
  if (!(mv > 0)) add('time', '沒有運動時間');
  else if (mv > 24 * 3600) add('time', '運動時間超過 24 小時');
  else if (mv < 60) add('time', '不到 1 分鐘（可能是誤按開始）');
  if (d > 0 && mv > 0 && DQ_MAX_SPEED[sp] && v > DQ_MAX_SPEED[sp])
    add('distance', `距離和時間對不上：${sp === 'swim' ? `平均 ${mmss(mv / d * 100)}/100m` : sp === 'run' ? `平均 ${mmss(mv / d * 1000)}/km` : `平均 ${(v * 3.6).toFixed(0)} km/h`}，不可能的速度（常見原因：泳池長度設錯、GPS 飄移）`);
  else if (d > 500 && mv > 600 && DQ_MIN_SPEED[sp] && v < DQ_MIN_SPEED[sp] && !(a.trainer || /indoor|virtual|treadmill/.test(a.type || '')))
    add('distance', '距離太短、和時間對不上（可能 GPS 沒抓到）');
  if (sp === 'swim') {
    const L = +a.lengths || 0;
    if (L && mv / L < 8) add('lengths', `趟數不合理：${L.toLocaleString()} 趟，每趟不到 8 秒`);
    if (a.swolf != null && (a.swolf <= 0 || a.swolf > 150)) add('swolf', `SWOLF ${a.swolf} 不是有效數值`);
    if (L && a.strokes === 0) add('strokes', '手錶沒有記到划手次數');
  }
  const pmax = sp === 'run' ? 800 : 1500;
  if ((+a.avgW || 0) > pmax || (+a.np || 0) > pmax * 1.2) add('power', '功率超出合理範圍（功率計或手錶設定可能有誤）');
  else if (a.avgW && a.np && a.np < a.avgW * 0.95) add('power', '標準化功率比平均功率低，功率資料可能有誤');
  if (a.avgHr && (a.avgHr < 35 || a.avgHr > 225)) add('hr', `平均心率 ${a.avgHr} 超出合理範圍`);
  else if (a.maxHr && a.avgHr && a.maxHr < a.avgHr) add('hr', '最高心率比平均心率低，心率資料可能有誤');
  else { const h = avgHrShow(a); if (h?.part) add('hr', `心率只有 ${h.m} 分鐘有訊號（全程 ${h.M} 分鐘），Garmin 記錄的平均心率 ${h.raw} 把沒訊號的時間也算進去，比實際低；這筆的平均心率不算進統計`); }
  if (S.an?.[a.id]?.err) add('fit', 'FIT 檔解析失敗，沒有逐秒數據');
  if (bad.distance) bad.pace = bad.distance;
  if (bad.lengths && !bad.distance) { bad.distance = bad.lengths; bad.pace = bad.lengths; } // 趟數錯，距離通常是趟數×泳池長度算出來的，也不能信
  const r = { bad, why, skip: !!bad.time };
  if (_dq.size > 5000) _dq.clear();
  _dq.set(key, r); return r;
}
/* 單一分段（Garmin Lap）：速度不可能的分段（例如 5,000 m 只花 3 秒）不參加任何分析 */
function lapBad(sport, l) { const v = l && l.d > 0 && l.t > 0 ? l.d / l.t : 0; return !!(DQ_MAX_SPEED[sport] && v > DQ_MAX_SPEED[sport]); }
/* 統計用的安全取值：欄位有問題就當 0／不採用 */
const okDist = a => { const q = dq(a); return q.skip || q.bad.distance ? 0 : (+a.distance || 0); };
const okField = (a, f) => { const q = dq(a); return !q.skip && !q.bad[f]; };
const dqFlagged = a => dq(a).why.length > 0;
/* 「共 22 筆｜有效 21 筆｜排除 1 筆」 */
function dqCount(list, field) {
  const ok = list.filter(a => !dq(a).skip && (!field || !dq(a).bad[field]));
  return { n: list.length, ok: ok.length, out: list.length - ok.length, list: ok };
}
function dqCountTxt(o, what = '') {
  return o.out ? `共 ${o.n} 筆｜有效 ${o.ok} 筆｜排除 ${o.out} 筆${what ? `（${what}）` : ''}` : `共 ${o.n} 筆`;
}

/* ---------- 強度：IF 和 TSS ----------
   每個運動只用自己的閾值，沒有適用的閾值就不算 IF，不拿別的運動的閾值湊。
   自行車：NP（沒有就用平均功率）÷ 自行車 FTP
   跑步：有設定跑步功率閾值才用跑步功率；否則用平均速度 ÷ 閾值配速
   游泳：平均速度 ÷ CSS（TSS 用三次方，游泳的阻力和速度關係比較陡）
   都沒有：用平均心率 ÷ 閾值心率估算 TSS；再沒有就用時間粗估。 */
function intensity(a) {
  const o = { if: null, ifSrc: '', ifWhy: '', tss: 0, tssSrc: '', tssNote: '', capped: false, base: '', ref: '' };
  if (!a) return o;
  const q = dq(a), c = cfgAt(a.date), h = (+a.moving || 0) / 3600, d = +a.distance || 0;
  if (q.skip) { o.tssSrc = '不計算'; o.ifWhy = q.bad.time; return o; }
  const pw = !q.bad.power && (+a.np || +a.avgW) || 0, pwName = a.np ? 'NP' : '平均功率';
  const set = (f, ifSrc, tssSrc, k, exp = 2) => { o.if = f; o.ifSrc = ifSrc; o.tss = h * f ** exp * 100; o.tssSrc = tssSrc; o.base = baseNote(c, k); };
  const need = k => `${BASE_DEF[k].name}還沒設定，系統預設值不拿來算（資料不足）`;
  if (a.sport === 'bike') {
    if (!pw) o.ifWhy = q.bad.power ? '功率資料有誤' : '這筆沒有功率';
    else if (!baseOk(c, 'ftp')) o.ifWhy = need('ftp');
    else set(pw / c.ftp, `${pwName} ${Math.round(pw)} W ÷ 自行車 FTP ${c.ftp} W`, '自行車功率', 'ftp');
  } else if (a.sport === 'run') {
    if (pw && baseOk(c, 'runFtp')) set(pw / c.runFtp, `跑步${pwName} ${Math.round(pw)} W ÷ 跑步功率閾值 ${c.runFtp} W`, '跑步功率', 'runFtp');
    else if (!(d > 0) || q.bad.distance) o.ifWhy = q.bad.distance ? '距離資料有誤，配速不能用' : '這筆沒有距離';
    else if (!baseOk(c, 'runT')) o.ifWhy = need('runT');
    else set((d / a.moving) / (1000 / c.runT), `平均配速 ${mmss(a.moving / d * 1000)}/km 對照閾值配速 ${c.runThresholdPace}/km`, '跑步配速', 'runT');
    if (pw && !baseOk(c, 'runFtp') && o.ifSrc) o.ifSrc += '（有跑步功率，但還沒設定跑步功率閾值，所以用配速）';
  } else if (a.sport === 'swim') {
    if (!(d > 0) || q.bad.distance) o.ifWhy = q.bad.distance ? '距離資料有誤，配速不能用' : '這筆沒有距離';
    else if (!baseOk(c, 'css')) o.ifWhy = need('css');
    else set((d / a.moving) / (100 / c.css), `平均配速 ${mmss(a.moving / d * 100)}/100m 對照 CSS ${c.cssPer100m}/100m`, '游泳配速（CSS）', 'css', 3);
  } else o.ifWhy = '這個項目沒有強度基準';
  // 沒有功率／配速可用：用心率估算。每個運動優先用自己的閾值心率，沒有才借用跑步的，並寫清楚限制
  if (!o.tssSrc && a.avgHr && !q.bad.hr) {
    const own = { bike: 'bikeLthr', swim: 'swimLthr' }[a.sport], k = own && baseOk(c, own) ? own : 'lthr';
    if (baseOk(c, k)) {
      const lt = k === 'lthr' ? c.lthr : c[k], f = a.avgHr / lt;
      o.tss = h * f * f * 100; o.base = baseNote(c, k);
      o.tssSrc = `心率估算（平均 ${a.avgHr} ÷ ${BASE_DEF[k].name} ${lt}）`;
      if (own && k === 'lthr') o.tssNote = a.sport === 'swim' ? '沒有設定游泳閾值心率，借用跑步閾值心率。游泳時心率通常比跑步低 10 次左右，這樣估算的 TSS 可能偏低；可以在能力基準填游泳閾值心率。' : '沒有設定自行車閾值心率，借用跑步閾值心率。騎車心率通常比跑步低一些，TSS 可能偏低。';
    }
  }
  if (!o.tssSrc) { o.tss = h * (a.sport === 'strength' ? 30 : 50); o.tssSrc = '時間粗估（沒有可用的功率、配速、心率或閾值）'; }
  if (o.tss > h * 150) { o.tss = h * 150; o.capped = true; } // 每小時最多 150，避免單筆錯誤拉爆體能曲線
  // 手錶裡當時記錄的閾值（Garmin，只供參考，不拿來計算）
  const an = S.an?.[a.id], rf = [];
  if (an?.ftp && a.sport === 'bike') rf.push(`FTP ${an.ftp} W`);
  if (an?.lthr) rf.push(`閾值心率 ${an.lthr}`);
  if (rf.length) o.ref = `當時手錶裡的設定：${rf.join('、')}（Garmin 記錄，只供參考，沒有拿來計算）`;
  return o;
}
const ifLabel = sp => ({ bike: '自行車 IF', run: '跑步 IF', swim: '游泳 IF' })[sp] || 'IF';

/* ---------- 一週的課表進度（首頁、週曆、月曆、週報、教練都用這個） ----------
   有效課表＝不是休息日、沒有被取消的課。
   整週進度：已完成 ÷ 整週有效課表
   截至今日：已到期（今天以前，或今天已經練了）的課完成幾堂
   時間、TSS：實際（含課表外的訓練）÷ 預定 */
const planMin = p => { const m = +p?.mins || 0; return m > 0 && m <= 720 ? m : 0; };
function weekStats(ws, t = todayStr()) { return planStats(ws, addDays(ws, 7), t); }
function planStats(from, to, t = todayStr()) { // from 含、to 不含
  const o = { n: 0, done: 0, due: 0, dueDone: 0, miss: [], pm: 0, pt: 0, am: 0, at: 0, g: 0, y: 0, r: 0, extraN: 0, dist: { swim: 0, bike: 0, run: 0 } };
  for (let d = from; d < to; d = addDays(d, 1)) {
    const v = dayView(d);
    for (const r of v.rows) {
      if (r.st === 'rest' || r.p.sport === 'rest' || r.p.cancelled) continue;
      o.n++; o.pm += planMin(r.p); o.pt += typeof planTss === 'function' ? planTss(r.p) : 0;
      if (r.a) {
        o.done++; o.am += r.a.moving / 60; o.at += tss(r.a); if (o.dist[r.a.sport] != null) o.dist[r.a.sport] += okDist(r.a);
        const k = typeof comp === 'function' ? comp(r) : 'g'; if (k === 'g') o.g++; else if (k === 'y') o.y++; else if (k === 'r') o.r++;
      }
      if (d < t || (d === t && r.a)) { o.due++; if (r.a) o.dueDone++; else o.miss.push(r.p); }
    }
    for (const a of v.extra) { o.extraN++; o.am += a.moving / 60; o.at += tss(a); if (o.dist[a.sport] != null) o.dist[a.sport] += okDist(a); }
  }
  return o;
}
/* 「完成 1 / 4 堂」；沒有排課就說未排課，不顯示 0% 或 100% */
const wsTxt = {
  week: o => o.n ? `完成 ${o.done} / ${o.n} 堂` : '未排課',
  due: o => o.due ? `到今天 ${o.dueDone} / ${o.due} 堂` : o.n ? '到今天還沒有到期的課' : '未排課',
  pct: (a, b) => b ? `${Math.round(a / b * 100)}%` : '—',
};

/* ---------- 資料存在哪裡：全站同一套說明 ----------
   帳號版（/beta）實際架構（account.js）：
     Garmin 活動、睡眠、HRV  → 雲端 users/{uid}/shared/garmin（換手機登入會回來；教練可讀）
     Garmin 連結授權         → 雲端 users/{uid}/private/keys（只有本人讀得到，教練看不到）
     課表                    → 雲端 users/{uid}/shared/plan（本人和教練可讀寫）
     能力基準、基準歷史、RPE  → 雲端 users/{uid} 的 data（換手機登入會回來）
     FIT 分析結果            → 雲端 users/{uid}/an（手機上另有快取）
     照片、PDF 附件          → 這支手機，700 KB 以內的另外備份到雲端 users/{uid}/files
     教練授權                → 雲端 invites／links
     外觀（深淺色）          → 只在這支手機
   沒登入的舊版：除了網站主人用 GitHub 同步的資料，其他都只存在這支手機的瀏覽器。 */
function savedWhere(k) {
  if (window.ACCT_BETA) return ({
    plan: '課表存在你的帳號，換手機登入一樣在，你邀請的教練也看得到',
    set: '能力基準存在你的帳號，換手機登入一樣在',
    data: '訓練和恢復數據存在你的帳號，換手機登入一樣在',
    file: '附件存在這支手機，700 KB 以內的另外備份到你的帳號',
    theme: '外觀只套用在這支手機',
  })[k] || '存在你的帳號';
  if (typeof ghCfg === 'function' && ghCfg()) return k === 'file' || k === 'theme' ? '只存在這支手機' : '存到 GitHub，所有裝置都一樣';
  return '只存在這支手機的瀏覽器';
}

/* ---------- 體能 CTL／疲勞 ATL／狀態 TSB ----------
   CTL、ATL 是每天 TSS 的「指數加權平均」（越近的訓練權重越大），時間常數 42 天、7 天：
     今天 CTL ＝ 昨天 CTL ＋（今天 TSS − 昨天 CTL）÷ 42
   TSB ＝ 同一天的 CTL − ATL（含當天已完成的訓練）。
   休息日、沒戴錶的日子都算 0；從第一筆紀錄那天由 0 開始，前 6 週 CTL 會偏低。
   全站（總覽、教練的學生清單、體能圖、預測）都用這一個函式。 */
const PMC_TC = { ctl: 42, atl: 7 };
/* 顯示規則（全站一樣）：底層一律用完整小數計算；畫面上每個數字各自四捨五入，
   TSB 是用完整小數相減後才四捨五入，所以和「已經四捨五入的 CTL − ATL」可能差 0.1 或 1，這時候用「≈」標示 */
const pmcSgn = (x, d) => { const r = Math.abs(x).toFixed(d); return +r === 0 ? r : (x >= 0 ? '+' : '−') + r; };
function pmcFmt(x, d = 1) {
  const c = +x.ctl.toFixed(d), a = +x.atl.toFixed(d), t = x.ctl - x.atl, eq = Math.abs((c - a) - +t.toFixed(d)) < 1e-9;
  return { ctl: x.ctl.toFixed(d), atl: x.atl.toFixed(d), tsb: pmcSgn(t, d), op: eq ? '＝' : '≈' };
}
function pmcRun(daily, start, end, init = { ctl: 0, atl: 0 }) {
  const out = []; let { ctl, atl } = init;
  for (let d = start; d <= end; d = addDays(d, 1)) {
    const t = daily[d] || 0;
    ctl += (t - ctl) / PMC_TC.ctl; atl += (t - atl) / PMC_TC.atl;
    out.push({ d, t, ctl, atl, tsb: ctl - atl });
  }
  return out;
}
