/* ===== 專項分析（全部來自 Garmin 自動同步；算不出來的就不顯示） ===== */
const AN = a => { const x = a && S.an?.[a.id]; return x && x.v ? x : null; };
const PRO = { view: 'overview', bikeF: 'all', swimF: 'all', span: 90, rep: 'week', repOff: -1 };
const PCD = [5, 30, 60, 300, 1200, 3600, 7200, 10800];
const PCL = ['5秒', '30秒', '1分', '5分', '20分', '60分', '120分', '180分'];
const r1 = x => x == null ? '–' : (+x).toFixed(1);
const pctCh = (a, b) => a && b ? (b - a) / a * 100 : null;
const sgn = x => x == null ? '' : `${x > 0 ? '+' : ''}${x.toFixed(1)}%`;
const mean2 = a => { const v = a.filter(x => x != null && Number.isFinite(x)); return v.length ? v.reduce((x, y) => x + y, 0) / v.length : null; };
const byDate = l => [...l].sort((a, b) => a.start.localeCompare(b.start));
const sinceD = n => addDays(todayStr(), -n);
function mk(id, conf) { const el = document.getElementById(id); if (!el) return; S.charts.push(new Chart(el, conf)); }
const xOpt = { grid: { display: false }, ticks: { maxTicksLimit: 6, maxRotation: 0 } };
const lineConf = (labels, sets, y = {}, tip) => ({ type: 'line', data: { labels, datasets: sets }, options: { interaction: { mode: 'index', intersect: false }, spanGaps: true, scales: { x: xOpt, y: { grid: { color: GRID() }, ...y } }, plugins: { tooltip: tip ? { callbacks: tip } : {} } } });
const pts = (data, color) => ({ data, showLine: false, borderColor: color, backgroundColor: color + '99', pointRadius: 4, pointHoverRadius: 7, pointBorderColor: SURF(), pointBorderWidth: 2 });
const roll = (data, color, n = 4) => ({ data: data.map((_, i) => mean2(data.slice(Math.max(0, i - n + 1), i + 1))), borderColor: color, borderWidth: 2, pointRadius: 0, pointHoverRadius: 0, tension: 0.3 });
const pnote = s => `<p class="small muted" style="margin:8px 0 0;line-height:1.6">${s}</p>`;
const emptyC = s => `<div class="empty">${s}</div>`;
// 會員方案：這些分析卡片屬於 PRO。開關關閉時 can() 一律 true，畫面和原本一樣
const CARD_FEAT = { '功率曲線': 'power_curve', '心率解耦': 'hr_drift', '同心率下的配速': 'run_efficiency', '跑步動態': 'run_efficiency', '游泳效率': 'swim_efficiency', '前後段效率': 'swim_efficiency', '訓練趨勢比較': 'period_compare', '訓練負荷與恢復的關聯': 'recovery_load' };
const card = (title, body, sub = '') => { const f = CARD_FEAT[title]; if (f && window.TL_MEMBER && !TL_MEMBER.can(f)) return TL_MEMBER.lockHtml(f); return `<div class="card"><h2>${title}${sub ? ` <small>${sub}</small>` : ''}</h2>${body}</div>`; };
const VIEW_FEAT = { brick: 'brick', ability: 'threshold_tracking' };
const chartBox = (id, cls = '') => `<div class="chart ${cls}"><canvas id="${id}"></canvas></div>`;
function srTable(lp) {
  const ok = lp.filter(p => p.y >= 60 && p.y <= 240 && p.x > 0), g = {};
  ok.forEach(p => { const k = Math.floor(p.x / 2) * 2; (g[k] ||= { r: [], e: [] })[p.recent ? 'r' : 'e'].push(p.y); });
  const rows = Object.keys(g).map(Number).sort((a, b) => a - b).filter(k => g[k].r.length + g[k].e.length >= 2);
  const cell = l => l.length ? `<b>${mmss(hillAvg(l))}</b><br><span class="muted">${l.length} 組</span>` : '<span class="muted">–</span>';
  return `<table class="tight"><tr><th>划頻（次/分）</th><th>近 30 天</th><th>更早</th><th>差別</th></tr>${rows.map(k => { const r = g[k].r, e = g[k].e, d = r.length && e.length ? hillAvg(r) - hillAvg(e) : null;
    return `<tr><td>${k}–${k + 1}</td><td>${cell(r)}</td><td>${cell(e)}</td><td class="${d == null ? '' : d < -1 ? 'good' : d > 1 ? 'bad' : ''}">${d == null ? '–' : Math.abs(d) < 1 ? '持平' : `${d < 0 ? '快' : '慢'} ${Math.round(Math.abs(d))} 秒`}</td></tr>`; }).join('')}</table>`;
}
/* 山坡圖：一列一項，大數字＋變化＋面積圖 */
const hillAvg = a => a.length ? a.reduce((x, y) => x + y, 0) / a.length : null;
function hillRow(id, name, unit, d, fmt = v => Math.round(v), better = 0) {
  if (d.length < 2) return '';
  const n = Math.min(4, Math.ceil(d.length / 2)), now = hillAvg(d.slice(-n)), was = hillAvg(d.slice(0, n)), df = now - was;
  const cls = !better || Math.abs(df) < Math.abs(was) * 0.01 ? '' : (df * better > 0 ? 'good' : 'bad');
  const ds = Math.abs(df) < 1e-9 ? '持平' : `${df > 0 ? '▲' : '▼'} ${fmt(Math.abs(df))}`;
  return `<div class="hill"><div class="hill-h"><span class="hill-n">${name}</span><b>${fmt(now)}</b><span class="muted">${unit}</span><span class="hill-d ${cls}">${ds}<span class="muted">（比期初）</span></span></div>${chartBox(id, 'hillc')}</div>`;
}
function hillChart(id, labels, raw, col, { reverse = false, fmt = v => Math.round(v), tip } = {}) {
  if (raw.length < 2) return;
  const sm = raw.map((_, i) => mean2(raw.slice(Math.max(0, i - 3), i + 1)));
  const lo0 = Math.min(...sm), hi0 = Math.max(...sm), pad = (hi0 - lo0 || Math.abs(hi0) * 0.05 || 1) * 0.3;
  const raw0 = (hi0 - lo0 + 2 * pad) / 3, mag = 10 ** Math.floor(Math.log10(raw0)), step = [1, 2, 2.5, 5, 10].map(k => k * mag).find(x => x >= raw0);
  const lo = Math.floor((lo0 - pad) / step) * step, hi = Math.ceil((hi0 + pad) / step) * step;
  mk(id, { type: 'line', data: { labels, datasets: [{ data: sm, borderColor: col, borderWidth: 2.5, pointRadius: 0, pointHoverRadius: 5, pointHoverBackgroundColor: col, tension: 0.35, fill: { target: { value: reverse ? hi : lo } },
    backgroundColor: c => { const a = c.chart.chartArea; if (!a) return col + '33'; const g = c.chart.ctx.createLinearGradient(0, a.top, 0, a.bottom); g.addColorStop(0, col + (isLight() ? '55' : '66')); g.addColorStop(1, col + '05'); return g; } }] },
    options: { interaction: { mode: 'index', intersect: false }, layout: { padding: { top: 4 } },
      scales: { x: { grid: { display: false }, ticks: { maxTicksLimit: 4, maxRotation: 0 } }, y: { position: 'right', reverse, min: lo, max: hi, grid: { color: GRID() }, border: { display: false }, ticks: { stepSize: step, callback: v => fmt(v) } } },
      plugins: { tooltip: { callbacks: { label: i => tip ? tip(i.dataIndex) : ` 這次 ${fmt(raw[i.dataIndex])} · 近 4 次平均 ${fmt(sm[i.dataIndex])}` } } } } });
}

const chips = (key, opts, cur) => `<div class="filters sub">${opts.map(([v, n]) => `<button data-pro-${key}="${v}" class="${String(cur) === String(v) ? 'on' : ''}">${n}</button>`).join('')}</div>`;
const spanChips = () => chips('span', [[90, '近 90 天'], [180, '近 180 天'], [9999, '全部']], PRO.span);
const inSpan = l => l.filter(a => a.date >= sinceD(PRO.span));
const fmtP = s => s ? `${mmss(s)}` : '–';
const tStr = s => s >= 3600 ? `${Math.floor(s / 3600)}:${String(Math.floor(s % 3600 / 60)).padStart(2, '0')}:${String(Math.round(s % 60)).padStart(2, '0')}` : mmss(s);

/* ---------- 共用：體重、門檻 ---------- */
function weightAt(d) {
  const w = [...S.well].filter(x => x.weight && x.date <= d).sort((a, b) => b.date.localeCompare(a.date))[0];
  if (w) return w.weight;
  const f = byDate(S.acts.filter(a => AN(a)?.wkg && a.date <= d)).pop();
  return AN(f)?.wkg || cfg().weightKg;
}
function runLthr() { const r = byDate(S.acts.filter(a => a.sport === 'run' && AN(a)?.lthr)).pop(); return AN(r)?.lthr || cfg().lthr; }
function bikeKind(a) { if (a.trainer || /indoor|virtual/.test(a.type)) return 'indoor'; const k = a.distance ? (a.elev || 0) / (a.distance / 1000) : 0; return k >= 10 ? 'climb' : 'outdoor'; }
const BK = { indoor: '室內', outdoor: '室外', climb: '爬坡' };
const workLaps = (an, sp) => { const L = (an?.laps || []).filter(l => l.t > 20 && !lapBad(sp, l)); const w = L.filter(l => ['interval', 'active'].includes(l.int)); const rest = L.filter(l => ['rest', 'recovery'].includes(l.int)); return rest.length ? w : L.length >= 3 ? L.filter(l => !['warmup', 'cooldown'].includes(l.int)) : []; };
function isInterval(a) {
  const an = AN(a), L = (an?.laps || []).filter(l => l.t > 20);
  if ((a.intervals || 0) >= 3) return true;
  if (L.filter(l => ['rest', 'recovery'].includes(l.int)).length >= 2 && L.filter(l => ['interval', 'active'].includes(l.int)).length >= 3) return true;
  const v = L.map(l => a.sport === 'bike' ? l.p : l.v).filter(Boolean);
  if (a.sport === 'bike' && bikeKind(a) !== 'indoor') return false; // 室外騎乘的自動分圈會因地形起伏，不算間歇
  if (v.length >= 4) { const m = mean2(v), sd = Math.sqrt(mean2(v.map(x => (x - m) ** 2))); return sd / m >= 0.15; }
  return false;
}
function runKind(a) {
  if (/marathon|馬拉松|race|比賽|半馬|全馬/i.test(a.name)) return 'race';
  if (isInterval(a)) return 'interval';
  if ((a.distance || 0) >= 16000 || a.moving >= 4800) return 'long';
  const z = zonesOf(a)?.z || [];
  if ((z[3] || 0) + (z[4] || 0) >= 900) return 'threshold';
  if ((z[2] || 0) >= 1200) return 'tempo';
  return 'easy';
}
const RK = { interval: '間歇', threshold: '閾值', tempo: '節奏', long: '長跑', easy: '輕鬆跑', race: '比賽' };

/* ---------- 同課表：同一個教練課表標題，或分圈結構相同 ---------- */
function planTitleOf(a) { for (const x of dayView(a.date).rows) if (x.a && x.a.id === a.id) return x.p.title; return null; }
function lapSig(a) {
  const L = workLaps(AN(a), a.sport); if (L.length < 3) return null;
  return a.sport === 'bike' ? L.map(l => Math.round(l.t / 60)).join('-') : L.map(l => Math.round((l.d || 0) / 50) * 50).join('-');
}
function sameSessions(a) {
  const t = planTitleOf(a), sig = lapSig(a);
  if (!t && !sig) return [];
  return byDate(S.acts.filter(x => x.id !== a.id && x.sport === a.sport && ((t && planTitleOf(x) === t) || (sig && lapSig(x) === sig)))).reverse().slice(0, 6);
}
function sessionKey(a) { // 同課表比較時看的數字：主課（工作段）的平均
  const L = workLaps(AN(a), a.sport), w = L.length ? L : null;
  const tt = w ? w.reduce((s, l) => s + l.t, 0) : a.moving;
  const avg = f => w ? w.reduce((s, l) => s + (f(l) || 0) * l.t, 0) / tt : null;
  if (a.sport === 'bike') return { main: w ? Math.round(avg(l => l.p)) : (a.np || a.avgW), hr: w ? Math.round(avg(l => l.hr)) : a.avgHr, cad: w ? Math.round(avg(l => l.cad)) : a.cad, n: w?.length };
  const v = w ? w.reduce((s, l) => s + (l.d || 0), 0) / tt : a.distance / a.moving;
  return { main: v ? (a.sport === 'swim' ? 100 / v : 1000 / v) : null, hr: w ? Math.round(avg(l => l.hr)) : a.avgHr, cad: w ? Math.round(avg(l => l.cad) * (a.sport === 'run' ? 2 : 1)) : a.cad, n: w?.length };
}

/* ---------- 騎跑轉換 ---------- */
function bricks() {
  const bikes = S.acts.filter(a => a.sport === 'bike'), out = [];
  for (const r of S.acts.filter(a => a.sport === 'run')) {
    const rs = tsMs(r);
    const b = bikes.find(b => { const end = tsMs(b) + (b.elapsed || b.moving) * 1000; return rs >= end - 120e3 && rs - end <= 30 * 60e3; });
    if (b) out.push({ b, r, gap: Math.max(0, Math.round((rs - tsMs(b) - (b.elapsed || b.moving) * 1000) / 60e3)) });
  }
  return out.sort((x, y) => y.r.start.localeCompare(x.r.start));
}

/* ---------- 自行車 ---------- */
function pcOf(a) { const x = AN(a)?.pc || {}, y = a.pcs || {}, o = {}; for (const d of PCD) { const v = Math.max(x[d] || 0, y[d] || 0); if (v) o[d] = v; } return o; }
function bestCurve(list) { list = list.filter(a => okField(a, 'power')); return PCD.map(d => { let b = null; for (const a of list) { const v = pcOf(a)[d]; if (v && (!b || v > b.w)) b = { w: v, a }; } return b; }); }
const kjOf = a => AN(a)?.kj ?? (a.avgW && a.moving ? Math.round(a.avgW * a.moving / 1000) : null);
const efOf = a => AN(a)?.ef ?? (a.np && a.avgHr ? +(a.np / a.avgHr).toFixed(3) : null);
function hrBinTrend(list, val) { // 找資料最多的兩個心率區間
  const cnt = {}; for (const a of list) for (const b of Object.keys(AN(a)?.hrBins || {})) cnt[b] = (cnt[b] || 0) + 1;
  return Object.entries(cnt).filter(([, n]) => n >= 4).sort((a, b) => b[1] - a[1]).slice(0, 2).map(([b]) => +b).sort((a, b) => a - b);
}

/* 分析筆數：全部時間共幾筆、有效幾筆、哪幾筆因資料異常排除（點一下看原因） */
function cntLine(cnt, raw, spanN, field) {
  const ok = new Set(cnt.list), ex = raw.filter(a => !ok.has(a)), pf = field ? [] : raw.filter(a => ok.has(a) && dq(a).bad.power);
  return `<div class="cnt-line small muted">全部時間 ${dqCountTxt(cnt)}${ex.length ? '：' + ex.map(a => `<button class="chip dq" data-act="${esc(a.id)}">${md(a.date)} ${esc((dq(a).why[0] || '').split('：')[0])}</button>`).join(' ') : ''}${pf.length ? `；另有 ${pf.length} 筆功率異常，不算進功率分析` : ''}<br>上方按鈕的數字＝全部時間；所選期間有效 ${spanN} 筆。</div>`;
}
function renderBike() {
  const raw = S.acts.filter(a => a.sport === 'bike'), all = byDate(raw.filter(a => !dq(a).skip)), cnt = dqCount(raw);
  const f = PRO.bikeF === 'all' ? all : all.filter(a => bikeKind(a) === PRO.bikeF);
  const L = inSpan(f), w = weightAt(todayStr()), c = cfg();
  const cur = bestCurve(L), b28 = bestCurve(f.filter(a => a.date >= sinceD(28))), ever = bestCurve(f);
  const ftpG = byDate(all.filter(a => AN(a)?.ftp)).pop(), ftp = AN(ftpG)?.ftp || c.ftp;
  const withAn = L.filter(a => AN(a)?.hasPower);
  const longs = L.filter(a => AN(a)?.thirds).reverse();
  const ints = L.filter(isInterval).reverse().slice(0, 6);
  const bins = hrBinTrend(withAn);
  const z = [0, 0, 0, 0, 0, 0, 0];
  const lim = zoneEdges('power', c); // 和能力基準頁的區間表同一組整數邊界
  for (const a of f.filter(a => a.date >= sinceD(28))) {
    const ph = AN(a)?.ph;
    if (ph) { for (const [w, s] of Object.entries(ph)) { const i = zoneOf('power', +w + 2, c); z[Math.min(6, i)] += s; } }
    else { const q = AN(a)?.pz || a.pzG; if (q) q.forEach((s, i) => z[Math.min(i, 6)] += s); }
  }
  const zt = z.reduce((a, b) => a + b, 0);
  const kinds = all.reduce((o, a) => (o[bikeKind(a)] = (o[bikeKind(a)] || 0) + 1, o), {});
  const rows = withAn.slice(-12).reverse().map(a => { const n = AN(a); return `<tr data-act="${esc(a.id)}" class="tap"><td>${md(a.date)}<br><span class="muted">${BK[bikeKind(a)]}</span></td><td>${n.np}</td><td>${n.vi?.toFixed(2) ?? '–'}</td><td>${n.ef ?? '–'}</td><td class="${n.dec > 10 ? 'bad' : n.dec > 5 ? 'warn' : ''}">${n.dec != null ? n.dec + '%' : '–'}</td><td>${n.kj}<br><span class="muted">${(n.kj / weightAt(a.date)).toFixed(1)}/kg</span></td></tr>`; }).join('');
  const html = `${chips('bike', [['all', `全部 ${all.length}`], ['indoor', `室內 ${kinds.indoor || 0}`], ['outdoor', `室外 ${kinds.outdoor || 0}`], ['climb', `爬坡 ${kinds.climb || 0}`]], PRO.bikeF)}${spanChips()}${cntLine(cnt, raw, L.length)}
    ${card('功率曲線', cur.some(Boolean) ? `${legend([['所選期間', '#e76624', 1], ['近 28 天', '#f2a600', 1], ['全部紀錄', '#9c9c9c', 1]])}${chartBox('pPc')}
      <table class="pc"><tr><th></th>${PCL.map(l => `<th>${l}</th>`).join('')}</tr>
      <tr><td>瓦</td>${cur.map(b => `<td>${b ? b.w : '–'}</td>`).join('')}</tr><tr><td>W/kg</td>${cur.map(b => `<td>${b ? (b.w / w).toFixed(1) : '–'}</td>`).join('')}</tr></table>
      ${pnote(`每格是該時長的最佳平均功率。120 分以內來自 Garmin 摘要與 FIT 檔，180 分只能從 FIT 檔算（有分析過的騎乘才有）。體重 ${w} kg。`)}` : emptyC('這段期間沒有功率資料。'), PRO.bikeF === 'all' ? '' : BK[PRO.bikeF])}
    ${card('有氧效率', withAn.length >= 3 ? `${hillRow('pEf', '近 4 次平均', '', L.filter(efOf).map(efOf), v => (+v).toFixed(2), 1)}${pnote('同樣心率下輸出越多瓦數，數字越高＝有氧能力越好。室內外、天氣溫度會影響。')}` : emptyC('至少要 3 次有功率和心率的騎乘。'), '功率 ÷ 心率')}
    ${card('同心率下的功率', bins.length ? `${bins.map((b, i) => hillRow('pBin' + i, `心率 ${b}–${b + 4} 時`, 'W', withAn.filter(a => AN(a).hrBins?.[b]).map(a => AN(a).hrBins[b]), v => Math.round(v), 1)).join('')}${pnote('只取每次騎乘中心率落在這個區間、而且有踩的時間（至少 5 分鐘）。線往上＝同樣心率踩得更有力。')}` : emptyC('需要更多有心率的騎乘，才看得出趨勢。'))}
    ${card('心率解耦', withAn.some(a => AN(a).dec != null) ? `${chartBox('pDec', 'short')}${pnote('40 分鐘以上的騎乘，去掉熱身後比較前後半段的功率／心率。5% 以內＝有氧耐力穩定；超過 10% 代表後段心率飄高或掉功率。')}` : emptyC('需要 40 分鐘以上、有功率和心率的騎乘。'), 'Aerobic Decoupling')}
    ${card('功率區間分布', zt ? `${chartBox('pZone')}${pnote(`近 28 天，依能力基準 FTP ${c.ftp} W 計算的 7 區間（${zoneRows('power', c).filter((r, i) => i === 1 || i === 3).map(r => `${r.z} ${r.txt}`).join('、')}，和能力基準頁同一組邊界）。有逐秒數據的騎乘用 5 W 一格重算；只有 Garmin 摘要的用手錶算好的區間（手錶的 FTP 可能不同）。`)}` : emptyC('近 28 天沒有功率區間資料。'), '近 28 天')}
    ${card('長距離後段衰退與抗疲勞', longs.length ? `<table><tr><th>日期</th><th>前段</th><th>中段</th><th>後段</th><th>後段最佳20分</th><th>抗疲勞</th></tr>
      ${longs.slice(0, 8).map(a => { const t = AN(a).thirds, d = t[0].b20 && t[2].b20 ? t[2].b20 / t[0].b20 * 100 : null; return `<tr data-act="${esc(a.id)}" class="tap"><td>${md(a.date)}<br><span class="muted">${dur(a.moving)}</span></td>${t.map(x => `<td>${x.p}W</td>`).join('')}<td>${t[2].b20 || '–'}W<br><span class="muted">已做 ${t[2].kjBefore} kJ</span></td><td class="${d < 90 ? 'bad' : d < 95 ? 'warn' : 'good'}">${d ? Math.round(d) + '%' : '–'}</td></tr>`; }).join('')}</table>
      ${pnote('1 小時以上的騎乘分成前、中、後三段，比較平均功率。抗疲勞＝後段最佳 20 分鐘功率 ÷ 前段最佳 20 分鐘。226 要騎 5–6 小時，後段能維持 95% 以上最理想。')}` : emptyC('需要 1 小時以上、有功率的騎乘。'), 'Durability')}
    ${card('累積做功', `${chartBox('pKj', 'short')}${pnote('每週自行車總做功（kJ）。kJ 大約等於消耗的熱量（大卡），可用來估算補給。')}`, '每週 kJ')}
    ${card('各次騎乘', rows ? `<table class="tight"><tr><th>日期</th><th>NP</th><th>VI</th><th>效率</th><th>解耦</th><th>kJ</th></tr>${rows}</table>${pnote('VI＝標準化功率÷平均功率，越接近 1.00 輸出越穩定（三鐵建議 1.05 以下）。點一列看詳細。')}` : emptyC('還沒有分析過的騎乘。'))}
    ${card('間歇課表', ints.length ? ints.map(a => { const k = sessionKey(a); return `<div class="item tap" data-act="${esc(a.id)}">${dot('bike')}<div class="main"><div class="t">${esc(planTitleOf(a) || a.name)}</div><div class="s">${md(a.date)} · ${k.n || '–'} 組 · 主課平均 ${k.main || '–'} W · 心率 ${k.hr || '–'} · 踏頻 ${k.cad || '–'}</div></div></div>`; }).join('') + pnote('點進去看每一組的功率、心率、踏頻，以及和同一份課表以前的比較。') : emptyC('這段期間沒有偵測到間歇騎乘。'))}`;
  $('#proBody').innerHTML = html;

  if (cur.some(Boolean)) mk('pPc', { type: 'line', data: { labels: PCL, datasets: [
    { label: '所選期間', data: cur.map(b => b?.w ?? null), borderColor: '#e76624', backgroundColor: '#e76624', pointRadius: 3, borderWidth: 2.5, tension: 0.3 },
    { label: '近 28 天', data: b28.map(b => b?.w ?? null), borderColor: '#f2a600', pointRadius: 2, borderWidth: 2, tension: 0.3 },
    { label: '全部紀錄', data: ever.map(b => b?.w ?? null), borderColor: '#9c9c9c', borderDash: [5, 4], pointRadius: 0, borderWidth: 1.5, tension: 0.3 },
  ] }, options: { interaction: { mode: 'index', intersect: false }, spanGaps: true, scales: { x: { grid: { display: false } }, y: { grid: { color: GRID() }, title: { display: true, text: '瓦' } } },
    plugins: { tooltip: { callbacks: { label: i => { const b = [cur, b28, ever][i.datasetIndex][i.dataIndex]; return b ? ` ${i.dataset.label}：${b.w} W（${(b.w / w).toFixed(2)} W/kg）· ${md(b.a.date)}` : ''; } } } } } });
  const efL = L.filter(efOf);
  if (efL.length >= 3) hillChart('pEf', efL.map(a => md(a.date)), efL.map(efOf), '#e76624', { fmt: v => (+v).toFixed(2), tip: k => ` ${md(efL[k].date)} ${efL[k].name}：${(+efOf(efL[k])).toFixed(2)}` });
  if (bins.length) {
    const lb = withAn.filter(a => bins.some(b => AN(a).hrBins?.[b]));
    bins.forEach((b, i) => { const l = withAn.filter(a => AN(a).hrBins?.[b]); hillChart('pBin' + i, l.map(a => md(a.date)), l.map(a => Math.round(AN(a).hrBins[b])), ['#e76624', '#f2a600'][i], { tip: k => ` ${md(l[k].date)} ${l[k].name}：${Math.round(AN(l[k]).hrBins[b])} W` }); });
  }
  const dl = withAn.filter(a => AN(a).dec != null);
  if (dl.length) mk('pDec', { type: 'bar', data: { labels: dl.map(a => md(a.date)), datasets: [{ data: dl.map(a => AN(a).dec), backgroundColor: dl.map(a => AN(a).dec > 10 ? '#eb6263' : AN(a).dec > 5 ? '#d28e05' : '#00a888'), borderRadius: 3, maxBarThickness: 18 }] },
    options: { scales: { x: xOpt, y: { grid: { color: GRID() }, ticks: { callback: v => v + '%' } } }, plugins: { tooltip: { callbacks: { label: i => ` ${dl[i.dataIndex].name} ${dur(dl[i.dataIndex].moving)}：${i.raw}%` } } } } });
  if (zt) mk('pZone', { type: 'bar', data: { labels: ['Z1 恢復', 'Z2 耐力', 'Z3 節奏', 'Z4 閾值', 'Z5 VO2', 'Z6 無氧', 'Z7 衝刺'], datasets: [{ data: z.map(s => +(s / 3600).toFixed(1)), backgroundColor: ['#9dc8f7', '#6aabf1', '#00a888', '#f2a600', '#e76624', '#eb6263', '#b3478f'], borderRadius: 4, maxBarThickness: 22 }] },
    options: { indexAxis: 'y', scales: { x: { grid: { color: GRID() }, title: { display: true, text: '小時' } }, y: { grid: { display: false } } }, plugins: { tooltip: { callbacks: { label: i => ` ${i.raw} 時（${Math.round(z[i.dataIndex] / zt * 100)}%）` } } } } });
  const t = todayStr(), nW = Math.min(26, Math.ceil(PRO.span / 7)), ws = [...Array(nW)].map((_, i) => addDays(weekStart(t), -(nW - 1 - i) * 7));
  const kjW = ws.map(s => f.filter(a => a.date >= s && a.date < addDays(s, 7)).reduce((x, a) => x + (kjOf(a) || 0), 0));
  mk('pKj', { type: 'bar', data: { labels: ws.map(md), datasets: [{ data: kjW, backgroundColor: '#e76624', borderRadius: 3, maxBarThickness: 16 }] }, options: { scales: { x: xOpt, y: { grid: { color: GRID() } } }, plugins: { tooltip: { callbacks: { label: i => ` ${i.raw.toLocaleString()} kJ（${(i.raw / w).toFixed(0)} kJ/kg）` } } } } });
}

/* ---------- 跑步 ---------- */
const RB = [['1k', 1000, '1000', '1K'], ['5k', 5000, '5000', '5K'], ['10k', 10000, '10000', '10K'], ['half', 21097, '21098', '半馬'], ['full', 42195, '42195', '全馬']];
function runBests(list) { list = list.filter(a => okField(a, 'distance')); return RB.map(([k, D, f, n]) => { let b = null; for (const a of list) { const v = [AN(a)?.best?.[k], a.fs?.[f]].filter(x => x > 0); if (!v.length) continue; const t = Math.min(...v); if (!b || t < b.t) b = { t, a }; } return { k, D, n, b }; }); }
function renderRun() {
  const raw = S.acts.filter(a => a.sport === 'run'), cnt = dqCount(raw, 'distance'), all = byDate(cnt.list), L = inSpan(all), br = new Set(bricks().map(x => x.r.id));
  const ever = runBests(all), cur = runBests(L), lthr = runLthr();
  const bins = hrBinTrend(L);
  const kinds = {}; for (const a of L) (kinds[runKind(a)] ||= []).push(a);
  const longs = L.filter(a => (runKind(a) === 'long' || runKind(a) === 'race') && AN(a)?.h1).reverse();
  const dyn = L.filter(a => a.cad || a.stride || a.gct || a.vo);
  const html = `${spanChips()}${cntLine(cnt, raw, L.length, 'distance')}
    ${card('歷史最佳成績', `<table><tr><th>距離</th><th>全部紀錄</th><th>所選期間</th></tr>${RB.map((x, i) => `<tr><td>${x[3]}</td><td>${ever[i].b ? `<b>${tStr(ever[i].b.t)}</b><br><span class="muted">${md(ever[i].b.a.date)} · ${mmss(ever[i].b.t / x[1] * 1000)}/km</span>` : '–'}</td><td>${cur[i].b ? `${tStr(cur[i].b.t)}<br><span class="muted">${md(cur[i].b.a.date)}</span>` : '–'}</td></tr>`).join('')}</table>
      ${pnote('取每次跑步中最快的一段（Garmin 的最快分段＋FIT 檔計算），不一定是比賽成績。')}`)}
    ${card('跑步動態', dyn.length >= 2 ? `${[['步頻', 'spm', a => a.cad || null, '#00a888', 1, 0], ['步幅', 'cm', a => a.stride, '#338ced', 1, 0], ['觸地時間', 'ms', a => a.gct, '#e76624', -1, 0], ['垂直振幅', 'cm', a => a.vo, '#d28e05', -1, 1]].map(([n, u, f, , b, dp], i) => hillRow('pDyn' + i, n, u, dyn.filter(f).map(f), v => (+v).toFixed(dp), b)).join('')}${pnote('觸地時間、垂直振幅需要有跑步動態的手錶或心率帶才有。觸地時間短、垂直振幅小通常代表跑姿較有效率，但會隨配速改變，請比較相近配速的跑步。')}` : emptyC('還沒有跑步動態資料。'))}
    ${card('同心率下的配速', bins.length ? `${bins.map((b, i) => hillRow('pRbin' + i, `心率 ${b}–${b + 4} 時`, '/km', L.filter(a => AN(a)?.hrBins?.[b]).map(a => 1000 / AN(a).hrBins[b]), v => mmss(v), -1)).join('')}${pnote('只取心率落在這個區間的時間（至少 3 分鐘）。線往下＝同樣心率跑得更快。')}` : emptyC('需要更多有心率的跑步，才看得出趨勢。'))}
    ${card('心率解耦', L.some(a => AN(a)?.dec != null) ? `${chartBox('pRdec', 'short')}${pnote('30 分鐘以上的跑步，比較前後半段的速度／心率。5% 以內＝有氧耐力穩定。比賽或後段加速的跑步會出現負值。')}` : emptyC('需要 30 分鐘以上、有心率的跑步。'))}
    ${card('長跑前後段', longs.length ? `<table class="tight"><tr><th>日期</th><th>前半</th><th>後半</th><th>最後 5K</th></tr>${longs.slice(0, 8).map(a => { const n = AN(a); return `<tr data-act="${esc(a.id)}" class="tap"><td>${md(a.date)}<br><span class="muted">${km(a.distance)} km</span></td><td>${mmss(1000 / n.h1.v)}<br><span class="muted">♥ ${n.h1.hr}</span></td><td>${mmss(1000 / n.h2.v)}<br><span class="muted">♥ ${n.h2.hr}</span></td><td>${n.last5k ? `${mmss(1000 / n.last5k.v)}<br><span class="muted">♥ ${n.last5k.hr}</span>` : '–'}</td></tr>`; }).join('')}</table>${pnote('配速是每公里。後半比前半慢又心率高，代表耐力還不夠；配速穩定、心率只微升最理想。最後 5K 只在 12 公里以上的跑步顯示。')}` : emptyC('這段期間沒有長跑（16 公里或 80 分鐘以上）。'))}
    ${card('訓練類型比較', Object.keys(kinds).length ? `<table><tr><th>類型</th><th>次數</th><th>平均配速</th><th>平均心率</th><th>總距離</th></tr>${Object.entries(RK).filter(([k]) => kinds[k]).map(([k, n]) => { const l = kinds[k].filter(a => okDist(a) > 0), d = l.reduce((x, a) => x + a.distance, 0), t = l.reduce((x, a) => x + a.moving, 0); if (!l.length) return ''; return `<tr><td>${n}</td><td>${l.length}</td><td>${mmss(t / d * 1000)}</td><td>${Math.round(mean2(l.map(a => a.avgHr)) || 0) || '–'}</td><td>${km(d)} km</td></tr>`; }).join('')}</table>
      ${pnote(`網站依規則自動分類：有分組休息＝間歇；16 公里或 80 分鐘以上＝長跑；心率（儲備心率區間）Z4 以上累積 15 分鐘＝閾值；Z3 累積 20 分鐘＝節奏；其他＝輕鬆跑。跑步閾值心率 ${lthr}（${byDate(S.acts.filter(a => a.sport === 'run' && AN(a)?.lthr)).length ? 'Garmin 手錶設定' : '能力基準'}）。`)}
      ${['interval', 'threshold', 'tempo'].filter(k => kinds[k]).map(k => `<h2 style="font-size:14px;margin:14px 0 4px">${RK[k]}</h2>${kinds[k].slice(-4).reverse().map(a => { const s = sessionKey(a); return `<div class="item tap" data-act="${esc(a.id)}">${dot('run')}<div class="main"><div class="t">${esc(planTitleOf(a) || a.name)}${br.has(a.id) ? ' <span class="chip">轉換跑</span>' : ''}</div><div class="s">${md(a.date)} · ${s.n ? `${s.n} 段 · 主課 ` : ''}${s.main ? mmss(s.main) + '/km' : '–'} · 心率 ${s.hr || '–'}</div></div></div>`; }).join('')}`).join('')}` : emptyC('這段期間沒有跑步。'))}`;
  $('#proBody').innerHTML = html;
  [['步頻', 'spm', a => a.cad || null, '#00a888', 1, 0], ['步幅', 'cm', a => a.stride, '#338ced', 1, 0], ['觸地時間', 'ms', a => a.gct, '#e76624', -1, 0], ['垂直振幅', 'cm', a => a.vo, '#d28e05', -1, 1]].forEach(([, , f, col, , dp], i) => { const l = dyn.filter(f); hillChart('pDyn' + i, l.map(a => md(a.date)), l.map(f), col, { fmt: v => (+v).toFixed(dp), tip: k => ` ${md(l[k].date)}：${(+f(l[k])).toFixed(dp)} · ${mmss(paceOf(l[k]) || 0)}/km` }); });
  if (bins.length) {
    const lb = L.filter(a => bins.some(b => AN(a)?.hrBins?.[b]));
    bins.forEach((b, i) => { const l = L.filter(a => AN(a)?.hrBins?.[b]); hillChart('pRbin' + i, l.map(a => md(a.date)), l.map(a => Math.round(1000 / AN(a).hrBins[b])), ['#00a888', '#338ced'][i], { reverse: true, fmt: v => mmss(v), tip: k => ` ${md(l[k].date)} ${l[k].name}：${mmss(1000 / AN(l[k]).hrBins[b])}/km` }); });
  }
  const dl = L.filter(a => AN(a)?.dec != null);
  if (dl.length) mk('pRdec', { type: 'bar', data: { labels: dl.map(a => md(a.date)), datasets: [{ data: dl.map(a => AN(a).dec), backgroundColor: dl.map(a => AN(a).dec > 10 ? '#eb6263' : AN(a).dec > 5 ? '#d28e05' : '#00a888'), borderRadius: 3, maxBarThickness: 18 }] },
    options: { scales: { x: xOpt, y: { grid: { color: GRID() }, ticks: { callback: v => v + '%' } } }, plugins: { tooltip: { callbacks: { label: i => ` ${dl[i.dataIndex].name}（${RK[runKind(dl[i.dataIndex])]}）：${i.raw}%` } } } } });
}

/* ---------- 游泳 ---------- */
function renderSwim() {
  const raw = S.acts.filter(a => a.sport === 'swim'), cnt = dqCount(raw, 'distance'), all = byDate(cnt.list);
  const isOw = a => a.ow || /open_water/.test(a.type);
  const f = PRO.swimF === 'all' ? all : all.filter(a => PRO.swimF === 'ow' ? isOw(a) : !isOw(a));
  const L = inSpan(f);
  const sw = a => isOw(a) || !okField(a, 'swolf') ? null : AN(a)?.all?.swolf ?? a.swolf, rate = a => AN(a)?.all?.rate ?? (a.cad || null), dps = a => { const v = AN(a)?.all?.dps ?? a.dps; return v > 0.5 && v < 5 ? v : null; }, pc = a => AN(a)?.all?.pace ?? paceOf(a);
  const tr = L.filter(a => sw(a) || rate(a));
  const lapPts = []; for (const a of L) for (const l of AN(a)?.laps || []) if (l.v && l.cad && l.d >= 50 && !lapBad('swim', l)) lapPts.push({ x: l.cad, y: Math.round(100 / l.v), a, recent: a.date >= sinceD(30) });
  const hv = L.filter(a => AN(a)?.h1 && AN(a)?.h2).reverse();
  const fs = (k) => { let b = null; for (const a of f) { const v = a.fs?.[k]; if (v && (!b || v < b.t)) b = { t: v, a }; } return b; };
  const html = `${chips('swim', [['all', `全部 ${all.length}`], ['pool', `泳池 ${all.filter(a => !isOw(a)).length}`], ['ow', `開放水域 ${all.filter(isOw).length}`]], PRO.swimF)}${spanChips()}${cntLine(cnt, raw, L.length, 'distance')}
    ${card('游泳效率', tr.length >= 2 ? `${[['SWOLF', '越低越好', sw, '#338ced', -1, 0], ['划頻', '次/分', rate, '#6aabf1', 0, 0], ['每划距離', '公尺', dps, '#00a888', 1, 2], ['配速', '/100m', pc, '#9dc8f7', -1, 'p']].map(([n, u, fn, , b, dp], i) => hillRow('pSw' + i, n, u, tr.filter(fn).map(a => +fn(a)), dp === 'p' ? v => mmss(v) : v => (+v).toFixed(dp), b)).join('')}
      ${pnote('SWOLF＝每趟秒數＋划手次數。數字來自手錶記錄的每一趟（FIT 檔），沒有分析過的用 Garmin 摘要。部分裝置會提供開放水域 SWOLF，本平台不把它和泳池 SWOLF 混在一起比較，所以這裡只算泳池。')}` : emptyC('需要至少 2 次游泳紀錄。'))}
    ${card('划頻與配速', lapPts.length >= 4 ? `${srTable(lapPts)}${pnote('把每一組（50m 以上）依划頻分組，算出平均配速。同樣划頻下近 30 天比更早快（綠色）＝每一划更有效。划頻變快配速卻沒變快，可能是划水不夠完整。')}` : emptyC('需要有分組的游泳紀錄。'))}
    ${card('前後段效率', hv.length ? `<table class="tight"><tr><th>日期</th><th>前半</th><th>後半</th><th>變化</th></tr>${hv.slice(0, 8).map(a => { const n = AN(a); return `<tr data-act="${esc(a.id)}" class="tap"><td>${md(a.date)}<br><span class="muted">${a.distance}m</span></td><td>${mmss(n.h1.pace)}${n.h1.swolf ? `<br><span class="muted">SWOLF ${n.h1.swolf}</span>` : ''}</td><td>${mmss(n.h2.pace)}${n.h2.swolf ? `<br><span class="muted">SWOLF ${n.h2.swolf}</span>` : ''}</td><td class="${n.h2.pace - n.h1.pace > 5 ? 'bad' : n.h2.pace - n.h1.pace > 2 ? 'warn' : 'good'}">${n.h2.pace >= n.h1.pace ? '+' : ''}${Math.round(n.h2.pace - n.h1.pace)} 秒</td></tr>`; }).join('')}</table>${pnote('把自由式的每一趟分成前後兩半比較（每 100m 配速）。226 要游 3.8K，後半掉速越少越好。')}` : emptyC('需要 400m 以上、有逐趟紀錄的游泳。'))}
    ${card('最快分段', `<table><tr><th>距離</th><th>最快</th><th>日期</th></tr>${['100', '400', '1000'].map(k => { const b = fs(k); return `<tr><td>${k}m</td><td>${b ? tStr(b.t) : '–'}</td><td>${b ? md(b.a.date) : '–'}</td></tr>`; }).join('')}</table>${pnote('Garmin 記錄的單次游泳中最快的一段。')}`)}
    ${card('各次游泳', L.length ? L.slice(-10).reverse().map(a => { const n = AN(a); return `<div class="item tap" data-act="${esc(a.id)}">${dot('swim')}<div class="main"><div class="t">${esc(planTitleOf(a) || a.name)} <span class="chip">${isOw(a) ? '開放水域' : '泳池'}</span></div><div class="s">${md(a.date)} · ${a.distance}m · ${fmtP(pc(a))}/100m${sw(a) ? ` · SWOLF ${sw(a)}` : ''}${rate(a) ? ` · 划頻 ${Math.round(rate(a))}` : ''}${n?.laps?.length ? ` · ${n.laps.length} 組` : ''}</div></div></div>`; }).join('') + pnote('點進去看每一組的配速、心率和划數，以及和同樣課表的比較。') : emptyC('這段期間沒有游泳。'))}`;
  $('#proBody').innerHTML = html;
  [['SWOLF', '越低越好', sw, '#338ced', -1, 0], ['划頻', '次/分', rate, '#6aabf1', 0, 0], ['每划距離', '公尺', dps, '#00a888', 1, 2], ['配速', '/100m', pc, '#9dc8f7', -1, 'p']].forEach(([, , fn, col, b, dp], i) => { const l = tr.filter(fn); hillChart('pSw' + i, l.map(a => md(a.date)), l.map(a => +(+fn(a)).toFixed(2)), col, { reverse: i === 0 || i === 3, fmt: dp === 'p' ? v => mmss(v) : v => (+v).toFixed(dp), tip: k => ` ${md(l[k].date)}：${dp === 'p' ? mmss(fn(l[k])) : (+fn(l[k])).toFixed(dp)}` }); });

}

/* ---------- 騎跑轉換 ---------- */
function soloRef(r, br) { // 前後 90 天、不是轉換跑的跑步
  const solo = S.acts.filter(a => a.sport === 'run' && !br.has(a.id) && Math.abs(diffDays(a.date, r.date)) <= 90 && AN(a));
  const f3 = solo.map(a => AN(a).first3k).filter(Boolean);
  const b = Math.floor((r.avgHr || 0) / 5) * 5, same = solo.map(a => AN(a).hrBins?.[b]).filter(Boolean);
  return { f3: f3.length ? { t: mean2(f3.map(x => x.t)), hr: mean2(f3.map(x => x.hr)), n: f3.length } : null, sameHr: same.length ? { v: mean2(same), n: same.length, b } : null };
}
function renderBrick() {
  const list = bricks(), br = new Set(list.map(x => x.r.id));
  const longs = list.filter(x => x.b.moving >= 9000 || (kjOf(x.b) || 0) >= 1500);
  const rows = list.slice(0, 12).map(({ b, r, gap }) => {
    const n = AN(r), ref = soloRef(r, br), p = paceOf(r);
    const cmp = ref.sameHr && r.distance ? Math.round(1000 / (r.distance / r.moving) - 1000 / ref.sameHr.v) : null;
    return `<div class="brick tap" data-act="${esc(r.id)}">
      <div class="bk-h"><b>${md(r.date)}（${wday(r.date)}）</b><span class="muted">轉換 ${gap} 分鐘</span></div>
      <div class="bk-row"><span class="leg bike">騎 ${dur(b.moving)}${b.np ? ` · NP ${b.np}W` : ''}${kjOf(b) ? ` · ${kjOf(b)} kJ` : ''}</span></div>
      <div class="bk-row"><span class="leg run">跑 ${km(r.distance)} km · ${p ? mmss(p) : '–'}/km · ♥ ${r.avgHr || '–'}</span></div>
      <div class="bk-g">
        <div><div class="k">前 1K</div><div class="v">${n?.first1k ? mmss(n.first1k.t) : '–'}</div><div class="h">♥ ${n?.first1k?.hr ?? '–'}</div></div>
        <div><div class="k">前 3K 配速</div><div class="v">${n?.first3k ? mmss(n.first3k.t / 3) : '–'}</div><div class="h">♥ ${n?.first3k?.hr ?? '–'}${ref.f3 ? ` · 單獨跑 ${mmss(ref.f3.t / 3)}` : ''}</div></div>
        <div><div class="k">比單獨跑（同心率）</div><div class="v ${cmp > 15 ? 'bad' : cmp > 5 ? 'warn' : 'good'}">${cmp == null ? '–' : `${cmp > 0 ? '慢' : '快'} ${Math.abs(cmp)} 秒`}</div><div class="h">${ref.sameHr ? `心率 ${ref.sameHr.b}–${ref.sameHr.b + 4}，${ref.sameHr.n} 次比較` : '比較資料不足'}</div></div>
      </div></div>`;
  }).join('');
  $('#proBody').innerHTML = `${card('騎跑轉換（Brick）', list.length ? `${rows}${pnote('自動找出「騎車結束 30 分鐘內接著跑步」的訓練。「比單獨跑」是拿這次轉換跑的平均配速，跟前後 90 天單獨跑步在同樣心率下的配速比較，數字越小代表轉換能力越好。')}` : emptyC('還沒有偵測到騎完 30 分鐘內接跑步的紀錄。下次騎完直接接著跑，就會自動出現在這裡。'), `${list.length} 次`)}
    ${card('長距離騎乘後的跑步', longs.length ? `<table class="tight"><tr><th>日期</th><th>騎乘</th><th>跑步</th><th>解耦</th></tr>${longs.map(({ b, r }) => `<tr data-act="${esc(r.id)}" class="tap"><td>${md(r.date)}</td><td>${dur(b.moving)}<br><span class="muted">${kjOf(b) || '–'} kJ</span></td><td>${km(r.distance)} km<br><span class="muted">${mmss(paceOf(r) || 0)}/km</span></td><td>${AN(r)?.dec != null ? AN(r).dec + '%' : '–'}</td></tr>`).join('')}</table>${pnote('騎乘 2.5 小時以上或做功 1500 kJ 以上之後的跑步，最接近 226 比賽時的狀態。')}` : emptyC('還沒有 2.5 小時以上騎乘後接跑的紀錄。'))}`;
}

/* ---------- 能力追蹤 ---------- */
function abilitySeries() {
  const bikes = byDate(S.acts.filter(a => a.sport === 'bike')), runs = byDate(S.acts.filter(a => a.sport === 'run'));
  const pick = (l, f) => { const o = []; for (const a of l) { const v = f(a); if (v && (!o.length || o.at(-1).v !== v)) o.push({ d: a.date, v }); } return o; };
  const ftpG = pick(bikes, a => AN(a)?.ftp);
  const eftp = []; for (const a of bikes) { const win = bikes.filter(x => x.date <= a.date && x.date > addDays(a.date, -42)); const b = Math.max(0, ...win.map(x => pcOf(x)[1200] || 0)); if (b) eftp.push({ d: a.date, v: Math.round(b * 0.95) }); }
  const lthr = pick(runs, a => AN(a)?.lthr);
  const well = [...S.well].sort((a, b) => a.date.localeCompare(b.date));
  const vo2r = well.filter(w => w.vo2Run).map(w => ({ d: w.date, v: w.vo2Run })), vo2b = well.filter(w => w.vo2Bike).map(w => ({ d: w.date, v: w.vo2Bike }));
  const wt = well.filter(w => w.weight).map(w => ({ d: w.date, v: w.weight }));
  const wtp = pick(byDate(S.acts.filter(a => AN(a)?.wkg)), a => AN(a).wkg);
  const base = [...(S.base || [])].sort((a, b) => a.date.localeCompare(b.date));
  const bs = k => base.filter(b => b[k] != null).map(b => ({ d: b.date, v: b[k] }));
  const ftpNow = cfg().ftp;
  const fb = bs('ftp').length ? bs('ftp') : [{ d: todayStr(), v: ftpNow }];
  const wkg = fb.map(p => ({ d: p.d, v: +(p.v / weightAt(p.d)).toFixed(2) }));
  return { ftpG, fb, eftp, lthr, vo2r, vo2b, wt: wt.length ? wt : wtp, wtSrc: wt.length ? 'Garmin 體重紀錄' : 'Garmin 個人資料體重', base, bs, wkg, ftpNow };
}
function progTile(name, s, unit, better, digits = 0, fmt) {
  if (!s?.length) return `<div class="tile"><div class="k">${name}</div><div class="v">–</div><div class="h muted">沒有資料</div></div>`;
  const now = s.at(-1), from = s.find(p => p.d >= sinceD(180)) || s[0], d = now.v - from.v, p = pctCh(from.v, now.v);
  const good = better === 0 ? '' : (d * better > 0 ? 'good' : d * better < 0 ? 'bad' : '');
  const f = fmt || (v => (+v).toFixed(digits));
  return `<div class="tile"><div class="k">${name}</div><div class="v">${f(now.v)}<small>${unit}</small></div><div class="h ${good}">${s.length > 1 && from !== now ? `${d > 0 ? '+' : ''}${fmt ? (d > 0 ? '' : '−') + fmt(Math.abs(d)) : d.toFixed(digits)}（${sgn(p)}）<span class="muted"> 自 ${md(from.d)}</span>` : `<span class="muted">${md(now.d)}</span>`}</div></div>`;
}
function renderAbility() {
  const A = abilitySeries(), c = cfg();
  const css = A.bs('css'), lt = A.bs('runT');
  const fs400 = byDate(S.acts.filter(a => a.sport === 'swim' && a.fs?.['400'] && okField(a, 'distance'))).map(a => ({ d: a.date, v: a.fs['400'] }));
  const fs400p = fs400.map(p => ({ d: p.d, v: p.v / 4 })).filter(p => p.v >= 60 && p.v <= 240);
  const B = doSport('bike'), Rn = doSport('run'), Sw = doSport('swim'), only = (on, h) => on ? h : ''; // 只放有勾的運動
  $('#proBody').innerHTML = `${card('能力進步', `<div class="tiles abil">
      ${only(B, progTile('FTP', A.fb, 'W', 1) + progTile('W/kg', A.wkg, '', 1, 2))}
      ${only(Rn, progTile('VO₂max 跑步', A.vo2r, '', 1, 1))}${only(B, progTile('VO₂max 自行車', A.vo2b, '', 1, 1))}
      ${only(Rn, progTile('跑步閾值心率（Garmin 偵測）', A.lthr, 'bpm', 0))}${progTile('體重', A.wt, 'kg', 0, 1)}
      ${only(Sw, progTile('CSS', css, '/100m', -1, 0, mmss))}${only(Rn, progTile('跑步閾值配速', lt, '/km', -1, 0, mmss))}</div>
      ${pnote('和 180 天內最早的一筆比較。FTP 用你的能力基準（每次修改都會記錄）；閾值心率、體重來自 Garmin 手錶的設定；VO₂max 是 Garmin 每天的估算。CSS 和跑步閾值配速 Garmin 沒有提供，只會記錄你在「目標」頁更新能力基準的歷史。')}`)}
    ${only(B, card('FTP 變化', A.fb.length || A.eftp.length ? `${legend([['能力基準 FTP（網站使用）', '#e76624', 1], ['估算：42 天內最佳 20 分鐘 ×95%', '#f2a600', 'pt'], ['手錶裡的 FTP（只供參考）', '#9c9c9c', 1]])}${chartBox('aFtp')}` : emptyC('還沒有 FTP 資料。')))}
    ${only(B, card('W/kg 變化', A.wkg.length ? chartBox('aWkg', 'short') + pnote('FTP ÷ 當時體重。') : emptyC('需要 FTP 和體重資料。')))}
    ${only(B || Rn, card('VO₂max 變化', A.vo2r.length || A.vo2b.length ? `${legend([['跑步', '#00a888', 1], ['自行車', '#e76624', 1]])}${chartBox('aVo2')}${pnote('Garmin 依每次跑步、騎乘的心率和配速／功率估算。')}` : emptyC('Garmin 還沒有 VO₂max 資料。')))}
    ${only(Rn, card('跑步閾值心率', A.lthr.length ? chartBox('aLt', 'short') + pnote('手錶自動偵測或你在 Garmin 設定的乳酸閾值心率。閾值配速 Garmin 沒有提供給網站。') : emptyC('還沒有跑步閾值心率資料。')))}
    ${card('體重變化', A.wt.length >= 2 ? chartBox('aWt', 'short') + pnote(`來源：${A.wtSrc}。`) : emptyC(`體重紀錄只有 ${A.wt.length} 筆。用 Garmin 體重計或在 Garmin Connect 記錄體重，這裡就會有曲線。`))}
    ${only(Sw || Rn, card(Sw && Rn ? 'CSS 與跑步閾值配速' : Sw ? 'CSS' : '跑步閾值配速', css.length + lt.length >= 1 || fs400.length ? `<div class="hill-h" style="padding:4px 0 8px">${only(Sw, `<span style="white-space:nowrap;margin-right:14px"><span class="hill-n">CSS</span> <b>${css.length ? mmss(css.at(-1).v) : '–'}</b><span class="muted">/100m</span></span>`)}${only(Rn, `<span style="white-space:nowrap"><span class="hill-n">跑步閾值</span> <b>${lt.length ? mmss(lt.at(-1).v) : '–'}</b><span class="muted">/km</span></span>`)}</div>${!Sw ? '' : hillRow('aPace', '游泳最快 400m', '/100m', fs400p.map(p => p.v), v => mmss(v), -1)}${pnote(!Sw ? '上面是你在「目標」頁設定的跑步閾值配速，每次修改都會記錄。' : Rn ? '上面兩個是你在「目標」頁設定的能力基準。山坡圖是每次游泳中最快 400m 換算的每 100m 配速（Garmin 實測），可以當作 CSS 的參考，越往上越快。' : '上面是你在「目標」頁設定的 CSS。山坡圖是每次游泳中最快 400m 換算的每 100m 配速（Garmin 實測），可以當作 CSS 的參考，越往上越快。')}` : emptyC('更新「目標」頁的能力基準時，網站會自動記錄歷史。')))}`;
  const allD = [...new Set([...A.ftpG, ...A.eftp, ...A.fb].map(p => p.d))].sort();
  const at = (s, d) => s.find(p => p.d === d)?.v ?? null;
  const step = (s, d) => { const p = [...s].filter(x => x.d <= d).pop(); return p ? p.v : null; };
  if (allD.length) mk('aFtp', lineConf(allD.map(md), [
    { data: allD.map(d => step(A.fb, d) ?? A.fb[0].v), borderColor: '#e76624', borderWidth: 2.5, pointRadius: 0, stepped: true },
    pts(allD.map(d => at(A.eftp, d)), '#f2a600'),
    { data: allD.map(d => step(A.ftpG, d)), borderColor: '#9c9c9c', borderDash: [5, 4], borderWidth: 1.5, pointRadius: 0, stepped: true },
  ], { title: { display: true, text: '瓦' } }));
  if (A.wkg.length) mk('aWkg', lineConf(A.wkg.map(p => md(p.d)), [{ data: A.wkg.map(p => p.v), borderColor: '#e76624', stepped: true, pointRadius: 3, borderWidth: 2 }]));
  const vd = [...new Set([...A.vo2r, ...A.vo2b].map(p => p.d))].sort();
  if (vd.length) mk('aVo2', lineConf(vd.map(md), [{ data: vd.map(d => at(A.vo2r, d)), borderColor: '#00a888', pointRadius: 0, borderWidth: 2 }, { data: vd.map(d => at(A.vo2b, d)), borderColor: '#e76624', pointRadius: 0, borderWidth: 2 }]));
  if (A.lthr.length) mk('aLt', lineConf(A.lthr.map(p => md(p.d)), [{ data: A.lthr.map(p => p.v), borderColor: '#00a888', stepped: true, pointRadius: 3, borderWidth: 2 }], { title: { display: true, text: 'bpm' } }));
  if (A.wt.length >= 2) mk('aWt', lineConf(A.wt.map(p => md(p.d)), [{ data: A.wt.map(p => p.v), borderColor: '#d28e05', pointRadius: 3, borderWidth: 2 }], { title: { display: true, text: 'kg' } }));
  hillChart('aPace', fs400p.map(p => md(p.d)), fs400p.map(p => Math.round(p.v)), '#338ced', { reverse: true, fmt: v => mmss(v), tip: k => ` ${md(fs400p[k].d)}：最快 400m 每 100m ${mmss(fs400p[k].v)}` });
}

/* ---------- 恢復與訓練負荷 ---------- */
function dailyLoad() { const m = {}; for (const a of S.acts) m[a.date] = (m[a.date] || 0) + tss(a); return m; }
function corr(x, y) { const n = x.length; if (n < 8) return null; const mx = mean2(x), my = mean2(y); let a = 0, b = 0, c = 0; for (let i = 0; i < n; i++) { a += (x[i] - mx) * (y[i] - my); b += (x[i] - mx) ** 2; c += (y[i] - my) ** 2; } return b && c ? a / Math.sqrt(b * c) : null; }
function periodStats(days) {
  const s = sinceD(days), A = S.acts.filter(a => a.date > s), W = S.well.filter(w => w.date > s), wk = days / 7;
  const h = sp => A.filter(a => !sp || a.sport === sp).reduce((x, a) => x + a.moving, 0) / 3600 / wk;
  return { hrs: h(), swim: h('swim'), bike: h('bike'), run: h('run'), tss: A.reduce((x, a) => x + tss(a), 0) / wk, n: A.length / wk,
    hrv: mean2(W.map(w => w.hrv)), rhr: mean2(W.map(w => w.rhr)), sleep: mean2(W.map(w => w.sleepS)), score: mean2(W.map(w => w.sleepScore)), bb: mean2(W.map(w => w.bbHigh)) };
}
function loadRecovery() {
  const L = dailyLoad(), W = Object.fromEntries(S.well.map(w => [w.date, w])), out = { pairs: [] };
  const start = sinceD(180);
  for (let d = start; d < todayStr(); d = addDays(d, 1)) { const nx = W[addDays(d, 1)]; if (!nx) continue; out.pairs.push({ d, load: L[d] || 0, hrv: nx.hrv, rhr: nx.rhr, score: nx.sleepScore, bb: nx.bbHigh }); }
  const P = out.pairs, f = k => P.filter(p => p[k] != null);
  out.r = Object.fromEntries(['hrv', 'rhr', 'score', 'bb'].map(k => [k, corr(f(k).map(p => p.load), f(k).map(p => p[k]))]));
  const loads = P.map(p => p.load).filter(x => x > 0).sort((a, b) => a - b), hi = loads[Math.floor(loads.length * .75)] || 999;
  out.hi = hi; const H = P.filter(p => p.load >= hi), Lo = P.filter(p => p.load < 20);
  out.cmp = Object.fromEntries(['hrv', 'rhr', 'score', 'bb'].map(k => [k, { hi: mean2(H.map(p => p[k])), lo: mean2(Lo.map(p => p[k])), nh: H.filter(p => p[k] != null).length, nl: Lo.filter(p => p[k] != null).length }]));
  return out;
}
function renderRecovery() {
  const P = [7, 28, 90].map(periodStats), LR = loadRecovery();
  const row = (n, f, u = '', better = 0) => `<tr><td>${n}</td>${P.map((p, i) => { const v = f(p); const prev = i < 2 ? f(P[i + 1]) : null; const d = v != null && prev ? (v - prev) / prev * 100 : null; const cls = better && d != null && Math.abs(d) >= 5 ? (d * better > 0 ? 'good' : 'bad') : ''; return `<td>${v == null ? '–' : v.toFixed(u === 'h' ? 1 : 0)}${d != null && Math.abs(d) >= 5 ? `<br><span class="${cls || 'muted'}">${d > 0 ? '▲' : '▼'}${Math.abs(d).toFixed(0)}%</span>` : ''}</td>`; }).join('')}</tr>`;
  const say = (k, name, unit, betterUp) => { const c = LR.cmp[k]; if (!c || c.nh < 5 || c.nl < 5 || c.hi == null || c.lo == null) return ''; const d = c.hi - c.lo, small = Math.abs(d / c.lo) < 0.05; return `<li>訓練量大的隔天（每日訓練壓力 ≥${Math.round(LR.hi)}），${name}平均 <b>${c.hi.toFixed(0)}${unit}</b>，休息日隔天 ${c.lo.toFixed(0)}${unit}（${small ? '差不多，練多對它影響不大' : `${d > 0 ? '高' : '低'} ${Math.abs(d).toFixed(0)}${unit}，${(d > 0) === betterUp ? '恢復得不錯' : '練多會明顯影響'}`}）。<span class="muted">${c.nh}／${c.nl} 天</span></li>`; };
  const facts = [say('hrv', 'HRV', ' ms', true), say('rhr', '安靜心率', '', false), say('score', '睡眠分數', '', true), say('bb', 'Body Battery 最高', '', true)].filter(Boolean).join('');
  $('#proBody').innerHTML = `${card('訓練趨勢比較', `<table><tr><th></th><th>近 7 天</th><th>近 28 天</th><th>近 90 天</th></tr>
      ${row('每週時數', p => p.hrs, 'h')}${row('　游泳', p => p.swim, 'h')}${row('　自行車', p => p.bike, 'h')}${row('　跑步', p => p.run, 'h')}
      ${row('每週訓練壓力', p => p.tss)}${row('每週次數', p => p.n, 'h')}${row('HRV（ms）', p => p.hrv, '', 1)}${row('安靜心率', p => p.rhr, '', -1)}
      ${row('睡眠（時）', p => p.sleep != null ? p.sleep / 3600 : null, 'h', 1)}${row('睡眠分數', p => p.score, '', 1)}${row('Body Battery 最高', p => p.bb, '', 1)}</table>
      ${pnote('時數和訓練壓力換算成「每週平均」方便比較；▲▼ 是跟右邊較長期間比的差距（5% 以上才顯示）。訓練壓力是網站估算。')}`)}
    ${card('訓練負荷與恢復的關聯', LR.pairs.length >= 20 ? `${facts ? `<ul class="facts">${facts}</ul>` : emptyC('資料還不夠，分不出差異。')}
      ${legend([['每天（訓練壓力 → 隔天 HRV）', '#338ced', 'pt']])}${chartBox('rSc')}
      ${pnote(`用近 180 天的數據，看每天的訓練壓力和「隔天早上」的恢復數據。相關係數：HRV ${LR.r.hrv?.toFixed(2) ?? '–'}、安靜心率 ${LR.r.rhr?.toFixed(2) ?? '–'}、睡眠分數 ${LR.r.score?.toFixed(2) ?? '–'}（−1～1，越接近 0 關聯越弱）。這是統計上的關聯，不代表因果，也不是醫療判斷。`)}` : emptyC('需要至少 20 天同時有訓練和恢復的數據。'))}`;
  const pp = LR.pairs.filter(p => p.hrv != null);
  if (pp.length >= 20) mk('rSc', { type: 'scatter', data: { datasets: [{ data: pp.map(p => ({ x: Math.round(p.load), y: p.hrv, d: p.d })), backgroundColor: '#338ced99', borderColor: SURF(), borderWidth: 1, pointRadius: 4 }] },
    options: { scales: { x: { grid: { color: GRID() }, title: { display: true, text: '當天訓練壓力（估算）' } }, y: { grid: { color: GRID() }, title: { display: true, text: '隔天 HRV（ms）' } } }, plugins: { tooltip: { callbacks: { label: i => ` ${md(i.raw.d)}：壓力 ${i.raw.x} → 隔天 HRV ${i.raw.y}` } } } } });
}

/* ---------- 週報／月報 ---------- */
function periodOf() {
  const t = todayStr();
  if (PRO.rep === 'week') { const s = addDays(weekStart(t), PRO.repOff * 7); return { s, e: addDays(s, 7), ps: addDays(s, -7), label: `${md(s)}–${md(addDays(s, 6))}`, name: PRO.repOff === 0 ? '本週' : PRO.repOff === -1 ? '上週' : `${md(s)} 那週` }; }
  const d = new Date(t + 'T00:00:00Z'); d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth() + PRO.repOff);
  const s = d.toISOString().slice(0, 10); const n = new Date(d); n.setUTCMonth(n.getUTCMonth() + 1); const p = new Date(d); p.setUTCMonth(p.getUTCMonth() - 1);
  return { s, e: n.toISOString().slice(0, 10), ps: p.toISOString().slice(0, 10), label: `${+s.slice(0, 4)} 年 ${+s.slice(5, 7)} 月`, name: PRO.repOff === 0 ? '本月' : PRO.repOff === -1 ? '上個月' : `${+s.slice(5, 7)} 月` };
}
function reportData(P) {
  const A = S.acts.filter(a => a.date >= P.s && a.date < P.e), B = S.acts.filter(a => a.date >= P.ps && a.date < P.s), before = S.acts.filter(a => a.date < P.s);
  const W = S.well.filter(w => w.date >= P.s && w.date < P.e), WB = S.well.filter(w => w.date >= P.ps && w.date < P.s);
  const tot = (l, sp) => { const x = l.filter(a => !sp || a.sport === sp); return { n: x.length, t: x.reduce((s, a) => s + a.moving, 0), d: x.reduce((s, a) => s + okDist(a), 0), bad: x.filter(a => dq(a).bad.distance).length, tss: x.reduce((s, a) => s + tss(a), 0) }; };
  const PS = planStats(P.s, P.e), planned = PS.due, done = PS.dueDone; // core.js：和首頁、週曆同一個定義
  const prs = [];
  const bc = bestCurve(A.filter(a => a.sport === 'bike')), bb = bestCurve(before.filter(a => a.sport === 'bike'));
  PCD.forEach((d, i) => { if (bc[i] && bb[i] && bc[i].w > bb[i].w) prs.push(`自行車 ${PCL[i]}最佳功率 ${bc[i].w} W（原本 ${bb[i].w} W）`); });
  const rc = runBests(A.filter(a => a.sport === 'run')), rb = runBests(before.filter(a => a.sport === 'run'));
  rc.forEach((x, i) => { if (x.b && rb[i].b && x.b.t < rb[i].b.t) prs.push(`跑步 ${x.n} 最快 ${tStr(x.b.t)}（原本 ${tStr(rb[i].b.t)}）`); });
  const key = [...A].sort((a, b) => tss(b) - tss(a)).slice(0, 3);
  const flags = [];
  A.filter(a => AN(a)?.dec > 10).forEach(a => flags.push(`${md(a.date)}「${a.name}」心率解耦 ${AN(a).dec}%，後段心率飄高`));
  const low = W.filter(w => w.hrv && w.hrvLow && w.hrv < w.hrvLow); if (low.length) flags.push(`有 ${low.length} 天 HRV 低於平衡範圍`);
  bricks().filter(x => x.r.date >= P.s && x.r.date < P.e).forEach(x => flags.push(`${md(x.r.date)} 有騎跑轉換訓練`));
  // 期間還沒結束（例如本週才星期二）：和「上週同期」比，另外列出上週完整的量，不拿不完整的一週去比完整的一週
  const t = todayStr(), ongoing = P.e > t && P.s <= t, nDays = ongoing ? diffDays(P.s, t) + 1 : diffDays(P.s, P.e);
  const sameEnd = ongoing ? (addDays(P.ps, nDays) < P.s ? addDays(P.ps, nDays) : P.s) : P.s, BS = S.acts.filter(a => a.date >= P.ps && a.date < sameEnd);
  return { A, cur: tot(A), prev: tot(B), prevSame: tot(BS), ongoing, nDays, sameEnd, sp: MAIN4.map(s => [s, tot(A, s)]), planned, done, PS, prs, key, flags,
    hrv: mean2(W.map(w => w.hrv)), hrvB: mean2(WB.map(w => w.hrv)), rhr: mean2(W.map(w => w.rhr)), rhrB: mean2(WB.map(w => w.rhr)), sleep: mean2(W.map(w => w.sleepS)), sleepB: mean2(WB.map(w => w.sleepS)) };
}
function renderReport() {
  const P = periodOf(), D = reportData(P), wk = PRO.rep === 'week';
  const unit = wk ? '週' : '月', prevName = wk ? '上週' : '上個月';
  const prevShort = wk ? '上週' : '上月', sameLabel = D.ongoing ? `${prevShort}同期` : prevShort;
  const base = D.ongoing ? D.prevSame : D.prev;
  // 百分比旁邊寫清楚比的是哪一段；前一期是 0 就說沒有可比較的資料
  const ch = (a, b) => a == null ? '' : !b ? `<span class="muted">${sameLabel}沒有訓練，無可比較資料</span>` : `<span class="${a >= b ? 'good' : 'warn'}">${a >= b ? '▲' : '▼'}${Math.abs((a - b) / b * 100).toFixed(0)}%</span><span class="muted"> vs ${sameLabel}</span>`;
  const chAvg = (a, b) => a == null || !b ? '' : `<span class="${a >= b ? 'good' : 'warn'}">${a >= b ? '▲' : '▼'}${Math.abs((a - b) / b * 100).toFixed(0)}%</span><span class="muted"> vs ${prevName}平均</span>`; // 平均值不受天數影響，和完整的前一期比
  const full = (v, f) => D.ongoing ? `<div class="h muted">${prevShort}整${unit}：${f(v)}</div>` : '';
  $('#proBody').innerHTML = `${chips('rep', [['week', '週報'], ['month', '月報']], PRO.rep)}
    <div class="weeknav"><button data-pro-off="-1" aria-label="往前">‹</button><div class="wk">${P.name}<small>${P.label}${D.ongoing ? ` · 截至今天（第 ${D.nDays} 天）<br>比較：${prevShort}同期 ${md(P.ps)}–${md(addDays(D.sameEnd, -1))}` : ''}</small></div><button data-pro-off="1" aria-label="往後" ${PRO.repOff >= 0 ? 'disabled' : ''}>›</button></div>
    ${D.A.length ? `${card('訓練量', `<div class="tiles"><div class="tile"><div class="k">總時數</div><div class="v">${hrs(D.cur.t)}<small>時</small></div><div class="h">${ch(D.cur.t, base.t)}</div>${full(D.prev.t, v => hrs(v) + ' 時')}</div>
        <div class="tile"><div class="k">訓練壓力</div><div class="v">${Math.round(D.cur.tss)}</div><div class="h">${ch(D.cur.tss, base.tss)}</div>${full(D.prev.tss, v => Math.round(v))}</div>
        <div class="tile"><div class="k">課表完成</div><div class="v">${D.PS.n ? `${D.PS.done}/${D.PS.n}` : '–'}<small>${D.PS.n ? ' 堂' : ''}</small></div><div class="h muted">${D.PS.n ? `${P.e > todayStr() ? `到今天 ${D.PS.due ? `${D.PS.dueDone}/${D.PS.due}` : '還沒有到期'}` : `完成率 ${wsTxt.pct(D.PS.done, D.PS.n)}`}` : '未排課'}</div></div></div>
      <table style="margin-top:12px"><tr><th>項目</th><th>次數</th><th>距離</th><th>時數</th></tr>${D.sp.filter(([, x]) => x.n).map(([s, x]) => `<tr><td><span style="color:${SPORTS[s].color}">●</span> ${SPORTS[s].name}</td><td>${x.n}</td><td>${s === 'strength' ? '–' : s === 'swim' ? x.d.toLocaleString() + ' m' : km(x.d) + ' km'}</td><td>${hrs(x.t)}</td></tr>`).join('')}</table>`)}
      ${card('進步與新紀錄', D.prs.length ? `<ul class="facts">${D.prs.map(x => `<li>🎉 ${x}</li>`).join('')}</ul>` : emptyC('這段期間沒有刷新紀錄。'))}
      ${card('重點訓練', D.key.map(a => actRow(a)).join(''), '訓練壓力最高')}
      ${card('恢復', `<div class="tiles"><div class="tile"><div class="k">HRV</div><div class="v">${D.hrv?.toFixed(0) ?? '–'}<small>ms</small></div><div class="h">${chAvg(D.hrv, D.hrvB)}</div></div>
        <div class="tile"><div class="k">安靜心率</div><div class="v">${D.rhr?.toFixed(0) ?? '–'}</div><div class="h muted">${prevName}平均 ${D.rhrB?.toFixed(0) ?? '–'}</div></div>
        <div class="tile"><div class="k">平均睡眠時間</div><div class="v len">${D.sleep ? hmLen(D.sleep) : '–'}</div><div class="h muted">${prevName}平均 ${D.sleepB ? hmLen(D.sleepB, false) : '–'}</div></div></div>
        ${D.flags.length ? `<ul class="facts" style="margin-top:10px">${D.flags.map(x => `<li>${x}</li>`).join('')}</ul>` : ''}`)}
      ${pnote('以上由網站根據 Garmin 數據自動整理。')}` : card('沒有訓練', emptyC('這段期間沒有訓練紀錄。'))}`;
}

/* ---------- 分析頁切換 ---------- */
const PRO_VIEWS = [['overview', '總覽'], ['bike', '自行車'], ['run', '跑步'], ['swim', '游泳'], ['brick', '騎跑轉換'], ['ability', '能力'], ['recovery', '恢復'], ['report', '報告']];
// 分析分頁只放有練的運動（沒勾、但最近 180 天有紀錄的也放，資料才不會找不到）；騎跑轉換要同時練自行車和跑步
function proViews() {
  const has = k => doSport(k) || S.acts.some(a => a.sport === k && a.date >= addDays(todayStr(), -180));
  return PRO_VIEWS.filter(([k]) => ['bike', 'run', 'swim'].includes(k) ? has(k) : k === 'brick' ? has('bike') && has('run') : true);
}
function proNav() { const v = proViews(); if (!v.some(([k]) => k === PRO.view)) PRO.view = 'overview'; return `<div class="pro-nav">${v.map(([k, n]) => `<button data-pro-view="${k}" class="${PRO.view === k ? 'on' : ''}">${n}</button>`).join('')}</div>`; }
function renderPro() {
  S.charts.forEach(c => c.destroy()); S.charts = [];
  if (!proViews().some(([k]) => k === PRO.view)) { PRO.view = 'overview'; return renderStats(); }
  $('#tab-stats').innerHTML = `${sampleBanner()}${proNav()}<div id="proBody"></div>`;
  const vf = VIEW_FEAT[PRO.view];
  if (vf && window.TL_MEMBER && !TL_MEMBER.can(vf)) { $('#proBody').innerHTML = TL_MEMBER.lockHtml(vf); return; }
  ({ bike: renderBike, run: renderRun, swim: renderSwim, brick: renderBrick, ability: renderAbility, recovery: renderRecovery, report: renderReport })[PRO.view]();
  const fitN = Object.values(S.an || {}).filter(x => x.v).length;
  if (!fitN && ['bike', 'run', 'swim', 'brick'].includes(PRO.view)) $('#proBody').insertAdjacentHTML('afterbegin', `<div class="banner">${S.meta.browser ? '目前是「Garmin 直接同步」模式，只有 Garmin 摘要數據。分段、間歇、解耦等需要逐秒數據的分析，要用網站主人的 GitHub 自動同步才會有。' : '正在等 Garmin 的 FIT 檔分析，下次自動同步後就會出現分段、間歇、解耦等分析。'}</div>`);
}
document.addEventListener('click', e => {
  const v = e.target.closest('[data-pro-view]');
  if (v) { PRO.view = v.dataset.proView; if (['bike', 'run', 'swim', 'recovery', 'report'].includes(PRO.view)) window.TL_MEMBER?.use('view_' + PRO.view); window.scrollTo(0, 0); return renderStats(); }
  const s = e.target.closest('[data-pro-span],[data-pro-bike],[data-pro-swim],[data-pro-rep],[data-pro-off]');
  if (!s) return;
  const d = s.dataset;
  if (d.proSpan) PRO.span = +d.proSpan;
  if (d.proBike) PRO.bikeF = d.proBike;
  if (d.proSwim) PRO.swimF = d.proSwim;
  if (d.proRep) { PRO.rep = d.proRep; PRO.repOff = -1; }
  if (d.proOff) PRO.repOff = Math.min(0, PRO.repOff + +d.proOff);
  renderStats();
});
// 點表格列打開訓練
document.addEventListener('click', e => { const tr = e.target.closest('tr[data-act]'); if (tr) openAct(tr.dataset.act); });

/* ---------- 單次訓練詳細（加在原本的明細下面） ---------- */
function proActDetail(a) {
  const n = AN(a); if (!n && !a.pcs && !a.swolf && !a.gct && !(a.sport === 'swim' && a.cad)) return '';
  const T = (k, v) => v == null || v === '' ? '' : `<div class="tile"><div class="k">${k}</div><div class="v" style="font-size:18px">${v}</div></div>`;
  let h = '';
  if (a.sport === 'bike') {
    const pc = pcOf(a), w = weightAt(a.date);
    h += `<div class="kv">${T('變異指數 VI', n?.vi?.toFixed(2))}${T('有氧效率', efOf(a))}${T('心率解耦', n?.dec != null ? n.dec + '%' : null)}${T('做功', kjOf(a) ? `${kjOf(a)} kJ` : null)}${T('kJ/kg', kjOf(a) ? (kjOf(a) / w).toFixed(1) : null)}${T('類型', BK[bikeKind(a)])}</div>`;
    if (Object.keys(pc).length) h += `<h2 class="sh">最佳功率</h2><table class="pc"><tr>${PCD.filter(d => pc[d]).map(d => `<th>${PCL[PCD.indexOf(d)]}</th>`).join('')}</tr><tr>${PCD.filter(d => pc[d]).map(d => `<td>${pc[d]}</td>`).join('')}</tr></table>`;
    if (n?.h1) h += `<h2 class="sh">前後半段</h2><table><tr><th></th><th>功率</th><th>心率</th></tr><tr><td>前半</td><td>${n.h1.p} W</td><td>${n.h1.hr}</td></tr><tr><td>後半</td><td>${n.h2.p} W</td><td>${n.h2.hr}</td></tr></table>`;
    if (n?.thirds) h += `<h2 class="sh">三段比較</h2><table><tr><th></th><th>平均</th><th>最佳 5 分</th><th>最佳 20 分</th></tr>${n.thirds.map((x, i) => `<tr><td>${['前段', '中段', '後段'][i]}</td><td>${x.p} W</td><td>${x.b5 ?? '–'}</td><td>${x.b20 ?? '–'}</td></tr>`).join('')}</table>`;
  }
  if (a.sport === 'run') {
    h += `<div class="kv">${T('類型', RK[runKind(a)])}${T('心率解耦', n?.dec != null ? n.dec + '%' : null)}${T('步幅', a.stride ? a.stride + ' cm' : null)}${T('觸地時間', a.gct ? a.gct + ' ms' : null)}${T('垂直振幅', a.vo ? a.vo + ' cm' : null)}${T('移動比', a.vr ? a.vr + '%' : null)}${T('坡度調整配速', a.gap ? mmss(1000 / a.gap) + '/km' : null)}</div>`;
    if (n?.h1) h += `<h2 class="sh">前後半段</h2><table><tr><th></th><th>配速</th><th>心率</th></tr><tr><td>前半</td><td>${mmss(1000 / n.h1.v)}</td><td>${n.h1.hr}</td></tr><tr><td>後半</td><td>${mmss(1000 / n.h2.v)}</td><td>${n.h2.hr}</td></tr>${n.last5k ? `<tr><td>最後 5K</td><td>${mmss(1000 / n.last5k.v)}</td><td>${n.last5k.hr}</td></tr>` : ''}</table>`;
    const b = bricks().find(x => x.r.id === a.id);
    if (b && n) h += `<h2 class="sh">轉換跑（騎完 ${b.gap} 分鐘後）</h2><table><tr><th></th><th>配速</th><th>心率</th></tr>${n.first1k ? `<tr><td>前 1K</td><td>${mmss(n.first1k.t)}</td><td>${n.first1k.hr}</td></tr>` : ''}${n.first3k ? `<tr><td>前 3K</td><td>${mmss(n.first3k.t / 3)}/km</td><td>${n.first3k.hr}</td></tr>` : ''}</table>`;
    if (n?.km?.length >= 2) h += `<h2 class="sh">每公里</h2><div class="km">${n.km.map((k, i) => `<div><span>${i + 1}</span><b>${mmss(k.t)}</b><span class="muted">♥${k.hr ?? '–'}</span></div>`).join('')}</div>`;
  }
  if (a.sport === 'swim') {
    const x = n?.all;
    const ow = a.ow || /open_water/.test(a.type || ''), q = dq(a), sv = x?.swolf ?? a.swolf;
    // 開放水域沒有固定的泳池長度：手錶給的 SWOLF 只能自己跟自己比，不和泳池 SWOLF 放在一起
    const swT = ow ? (sv ? T('SWOLF<small>手錶估算・不和泳池比</small>', sv) : '') : q.bad.swolf ? T('SWOLF', '— <small class="dq-t">異常</small>') : T('SWOLF', sv);
    h += `<div class="kv">${swT}${T('划頻', x?.rate ? x.rate + ' 次/分' : a.cad ? a.cad + ' 次/分' : null)}${T('每划距離', x?.dps ? x.dps + ' m' : a.dps > 0.5 && a.dps < 5 ? a.dps.toFixed(2) + ' m' : null)}${T('每趟划數', ow ? null : a.spl)}${ow ? '' : T('泳池', n?.pool || a.poolLength ? (n?.pool || a.poolLength) + ' m' : null)}${ow ? '' : T('趟數', q.bad.lengths ? `${(n?.lengths ?? a.lengths).toLocaleString()} <small class="dq-t">異常</small>` : n?.lengths ?? a.lengths)}</div>`;
    if (n?.h1 && n?.h2) h += `<h2 class="sh">前後半段</h2><table><tr><th></th><th>配速/100m</th><th>SWOLF</th><th>划頻</th></tr><tr><td>前半</td><td>${mmss(n.h1.pace)}</td><td>${n.h1.swolf ?? '–'}</td><td>${n.h1.rate ?? '–'}</td></tr><tr><td>後半</td><td>${mmss(n.h2.pace)}</td><td>${n.h2.swolf ?? '–'}</td><td>${n.h2.rate ?? '–'}</td></tr></table>`;
  }
  // 每一組
  const L0 = (n?.laps || []).filter(l => l.t > 5), L = L0.filter(l => !lapBad(a.sport, l)), LB = L0.filter(l => lapBad(a.sport, l));
  if (L.length >= 2 || LB.length) {
    const head = a.sport === 'bike' ? '<th>時間</th><th>功率</th><th>心率</th><th>踏頻</th>' : a.sport === 'run' ? '<th>距離</th><th>配速</th><th>心率</th><th>步頻</th>' : '<th>距離</th><th>時間</th><th>配速</th><th>心率</th><th>划數</th>';
    const cell = l => a.sport === 'bike' ? `<td>${mmss(l.t)}</td><td>${l.p ?? '–'}</td><td>${l.hr ?? '–'}</td><td>${l.cad ?? '–'}</td>` : a.sport === 'run' ? `<td>${l.d ? km(l.d) : '–'}</td><td>${l.d ? mmss(l.t / l.d * 1000) : '–'}</td><td>${l.hr ?? '–'}</td><td>${l.cad ? l.cad * 2 : '–'}</td>` : `<td>${l.d}m</td><td>${mmss(l.t)}</td><td>${l.d ? mmss(l.t / l.d * 100) : '–'}</td><td>${l.hr ?? '–'}</td><td>${l.str ?? '–'}</td>`;
    const IN = { warmup: '熱身', cooldown: '緩和', rest: '休息', recovery: '恢復', interval: '', active: '' };
    const rows = list => list.map(l => `<tr class="${['rest', 'recovery', 'warmup', 'cooldown'].includes(l.int) ? 'muted' : ''}"><td>${L0.indexOf(l) + 1}${IN[l.int] ? `<br><span class="muted">${IN[l.int]}</span>` : ''}</td>${cell(l)}</tr>`).join('');
    // 游泳加一列總計（和 Garmin 的計圈頁一樣）
    const sum = a.sport === 'swim' && L.length >= 2 ? (() => { const d = L.reduce((x, l) => x + (l.d || 0), 0), t = L.reduce((x, l) => x + (l.t || 0), 0), st = L.every(l => l.str != null) ? L.reduce((x, l) => x + l.str, 0) : null; return `<tr class="tot"><td>總計</td><td>${d.toLocaleString()}m</td><td>${mmss(t)}</td><td>${d ? mmss(t / d * 100) : '–'}</td><td></td><td>${st ?? ''}</td></tr>`; })() : '';
    if (L.length) h += `<h2 class="sh" id="ad-laps">每一組 <small class="muted">${L.length} 組${LB.length ? `（另有 ${LB.length} 組異常，收在下面）` : ''}</small></h2><table class="tight laps"><tr><th>#</th>${head}</tr>${rows(L)}${sum}</table>`;
    // 異常分段：距離和時間對不上的分段獨立收合，預設不展開，也不參加最快分段、配速趨勢、划頻、SWOLF、效率等分析（心率仍可看）
    if (LB.length) h += `<details class="dq-laps"${L.length ? '' : ' id="ad-laps"'}><summary>異常分段 ${LB.length} 組 <small class="muted">距離和時間對不上，沒有算進任何分析</small></summary><table class="tight laps"><tr><th>#</th>${head}</tr>${rows(LB)}</table><p class="small muted" style="margin:6px 0 0">這些分段的距離、配速、划數不可信；心率是手錶另外量的，仍保留在心率區間裡。</p></details>`;
  }
  // 同課表比較
  const same = sameSessions(a);
  if (same.length) {
    const k = sessionKey(a), unit = a.sport === 'bike' ? ' W' : a.sport === 'swim' ? '/100m' : '/km', f = v => v == null ? '–' : a.sport === 'bike' ? Math.round(v) + unit : mmss(v) + unit;
    h += `<h2 class="sh">同課表比較 <small class="muted">${planTitleOf(a) ? '同一個教練課表' : '分組結構相同'}</small></h2><table class="tight"><tr><th>日期</th><th>主課</th><th>心率</th><th>${a.sport === 'bike' ? '踏頻' : a.sport === 'run' ? '步頻' : '划頻'}</th></tr>
      <tr class="me"><td>這次</td><td>${f(k.main)}</td><td>${k.hr ?? '–'}</td><td>${k.cad ?? '–'}</td></tr>
      ${same.map(x => { const s = sessionKey(x); return `<tr data-act="${esc(x.id)}" class="tap"><td>${md(x.date)}</td><td>${f(s.main)}</td><td>${s.hr ?? '–'}</td><td>${s.cad ?? '–'}</td></tr>`; }).join('')}</table>
      <p class="small muted" style="line-height:1.6">「主課」是去掉熱身、緩和、休息後，工作段的平均${a.sport === 'bike' ? '功率' : '配速'}。同樣心率下數字更好＝進步。</p>`;
  }
  return h;
}

/* ---------- 目標頁：備賽進程 ---------- */
const PHASES = [['base', '基礎期', '#338ced', '有氧量、技術和肌力打底'], ['build', '強化期', '#00a888', '加入比賽強度、長騎長跑、騎跑轉換'], ['peak', '巔峰期', '#e76624', '訓練量最大，模擬比賽配速和補給'], ['taper', '減量期', '#b6a4f5', '量減少、保留強度，讓身體恢復到最佳']];
function phaseOf(weeksLeft) { return weeksLeft > 12 ? 0 : weeksLeft > 5 ? 1 : weeksLeft > 2 ? 2 : 3; }
function prepCard() {
  const r = mainRace(); if (!r) return '';
  const t = todayStr(), left = diffDays(t, r.date); if (left < 0) return '';
  const wl = Math.ceil(left / 7), ph = phaseOf(wl), fit = fitness(), last = fit.at(-1);
  // 各期起訖（從比賽日往回推）
  const ends = [addDays(r.date, -84), addDays(r.date, -35), addDays(r.date, -14), r.date];
  const starts = [null, addDays(ends[0], 1), addDays(ends[1], 1), addDays(ends[2], 1)];
  const bar = PHASES.map((p, i) => { const w = Math.max(0, i === 0 ? diffDays(t, ends[0]) : diffDays(i === 1 ? (t > ends[0] ? t : ends[0]) : (t > ends[i - 1] ? t : ends[i - 1]), ends[i])); return `<i style="flex:${w};background:${p[2]}" title="${p[1]}"></i>`; }).join('');
  const rows = PHASES.map((p, i) => `<tr class="${i === ph ? 'me' : ''}"><td><span style="color:${p[2]}">●</span> ${p[1]}</td><td>${i < ph ? '已完成' : `${i === 0 || i === ph ? '現在' : md(starts[i])}–${md(ends[i])}`}</td><td class="small" style="text-align:left">${p[3]}</td></tr>`).join('');
  let proj = '';
  // 會員方案：體能推估屬於 PRO（開關關閉、既有用戶、出錯時照常顯示）；只換掉顯示，計算完全沒改
  const projLocked = last && window.TL_MEMBER && !TL_MEMBER.can('load_forecast');
  if (projLocked) proj = `<div style="margin-top:14px">${TL_MEMBER.lockHtml('load_forecast', { note: '備賽分期照常顯示。' })}</div>`;
  else if (last) {
    const L = (() => { const m = {}; for (const a of S.acts) if (a.date > addDays(t, -28)) m[a.date] = (m[a.date] || 0) + tss(a); return Object.values(m).reduce((a, b) => a + b, 0) / 28; })();
    const keep = []; let c = last.ctl; for (let d = 1; d <= left; d++) { c += (L - c) / 42; keep.push(c); }
    const need = r => Math.round(7 * (last.ctl + 6 * r));
    proj = `<h2 class="sh">體能到比賽日的推估</h2>${legend([['過去', '#9c9c9c', 1], ['照近 4 週的量', '#e76624', 1], ['每週 +3', '#00a888', 1], ['每週 +5', '#338ced', 1]])}${chartBox('gProj')}
      <ul class="facts" style="margin-top:10px">
        <li>現在體能 CTL <b>${last.ctl.toFixed(0)}</b>，近 4 週每週訓練壓力約 <b>${Math.round(L * 7)}</b>。</li>
        <li>照這個量練到比賽，CTL 會停在約 <b>${keep.at(-1).toFixed(0)}</b>。</li>
        <li>想每週穩定 +3（比賽日約 ${(last.ctl + 3 * wl).toFixed(0)}），每週訓練壓力要從約 ${need(3)} 開始慢慢往上加；+5（約 ${(last.ctl + 5 * wl).toFixed(0)}）要從約 ${need(5)} 開始。</li>
        <li class="muted">一週增加超過 5–7 受傷風險會變高。減量期 CTL 會自然下降一點，這是正常的。要練到多少請跟教練討論，這裡只是用數據推估。</li></ul>`;
    S._proj = { keep, base: last.ctl, left, hist: fit.filter(f => f.d > addDays(t, -90)) };
  }
  return `<div class="card"><h2>備賽進程 <small>還有 ${wl} 週</small></h2>
    <div class="phase-now" style="border-color:${PHASES[ph][2]}"><b style="color:${PHASES[ph][2]}">${PHASES[ph][1]}</b>　${PHASES[ph][3]}</div>
    <div class="phase-bar">${bar}</div><table class="tight phase">${rows}</table>
    ${pnote('依常見的耐力賽備賽分期，從比賽日往回推（減量 2 週、巔峰 3 週、強化 7 週）。實際安排以教練的課表為準。')}${proj}</div>`;
}
function drawProj() {
  const P = S._proj; if (!P || !document.getElementById('gProj')) return;
  const t = todayStr(), H = P.hist, n = P.left, step = Math.max(1, Math.round(n / 40));
  const labels = [...H.map(f => md(f.d)), ...[...Array(n)].map((_, i) => md(addDays(t, i + 1)))];
  const hist = [...H.map(f => +f.ctl.toFixed(1)), ...Array(n).fill(null)];
  const pad = Array(H.length - 1).fill(null);
  const line = f => [...pad, P.base, ...[...Array(n)].map((_, i) => +f(i + 1).toFixed(1))];
  try { S.goalChart?.destroy(); } catch {}
  S.goalChart = new Chart(document.getElementById('gProj'), { type: 'line', data: { labels, datasets: [
    { data: hist, borderColor: '#9c9c9c', borderWidth: 2, pointRadius: 0 },
    { data: line(d => P.keep[d - 1]), borderColor: '#e76624', borderWidth: 2, pointRadius: 0, borderDash: [5, 4] },
    { data: line(d => P.base + 3 * d / 7), borderColor: '#00a888', borderWidth: 2, pointRadius: 0, borderDash: [5, 4] },
    { data: line(d => P.base + 5 * d / 7), borderColor: '#338ced', borderWidth: 2, pointRadius: 0, borderDash: [5, 4] }] },
    options: { interaction: { mode: 'index', intersect: false }, scales: { x: { grid: { display: false }, ticks: { maxTicksLimit: 6, maxRotation: 0 } }, y: { grid: { color: GRID() }, title: { display: true, text: 'CTL' } } },
      plugins: { tooltip: { filter: i => i.raw != null, callbacks: { label: i => ` ${['過去', '照近 4 週的量', '每週 +3', '每週 +5'][i.datasetIndex]}：${i.raw}` } } } } });
}

/* ---------- 目標頁：補給計畫（依自己的主要賽事和 FTP） ---------- */
const FUEL = { // 比賽騎乘強度（FTP 的百分比）和每小時碳水，依賽事距離
  '226': { p: [0.68, 0.75], carb: '60–90', h: '226 常見建議' },
  '113': { p: [0.75, 0.82], carb: '60–90', h: '113 常見建議' },
  '51': { p: [0.83, 0.9], carb: '30–60', h: '51.5 常見建議' },
  '25': { p: [0.88, 0.95], carb: '0–30', h: '比賽短，喝運動飲料就夠' },
};
function fuelCard() {
  const c = cfg(), mr = mainRace(), rt = mr ? raceType(mr) : null, F = FUEL[rt?.[0]] || null;
  const rides = byDate(S.acts.filter(a => a.sport === 'bike' && a.moving >= 5400 && kjOf(a))).reverse().slice(0, 8);
  const runs = byDate(S.acts.filter(a => a.sport === 'run' && a.moving >= 5400 && a.cal)).reverse().slice(0, 4);
  const noFtp = c.unset.includes('ftp'), self = !window.ACCT_STUDENT && mode() !== 'coach';
  const rows = rides.map(a => { const h = a.moving / 3600, kj = kjOf(a); return `<tr data-act="${esc(a.id)}" class="tap"><td>${md(a.date)}<br><span class="muted">${dur(a.moving)}</span></td><td>${Math.round(kj / h)}</td><td>${Math.round(kj)}</td><td>${Math.round(h * 60)}–${Math.round(h * 90)} g</td></tr>`; }).join('');
  const avgKjh = rides.length ? rides.reduce((s, a) => s + kjOf(a) / (a.moving / 3600), 0) / rides.length : null;
  let tiles;
  if (F) {
    const lo = Math.round(c.ftp * F.p[0]), hi = Math.round(c.ftp * F.p[1]), pct = `${Math.round(F.p[0] * 100)}–${Math.round(F.p[1] * 100)}%`;
    tiles = noFtp
      ? `<div class="tile"><div class="k">比賽騎乘功率</div><div class="v">–</div><div class="h muted">FTP 的 ${pct}${self ? '<br><button class="link" id="fuelFtp">先填你的 FTP</button>' : '（學生還沒填 FTP）'}</div></div>
         <div class="tile"><div class="k">每小時消耗</div><div class="v">–</div><div class="h muted">填 FTP 後計算</div></div>`
      : `<div class="tile"><div class="k">比賽騎乘功率</div><div class="v">${lo}–${hi}<small>W</small></div><div class="h muted">FTP ${c.ftp} 的 ${pct}</div></div>
         <div class="tile"><div class="k">每小時消耗</div><div class="v">${Math.round(lo * 3.6)}–${Math.round(hi * 3.6)}<small>大卡</small></div><div class="h muted">≈ 每小時 kJ</div></div>`;
    tiles += `<div class="tile"><div class="k">每小時碳水</div><div class="v">${F.carb}<small>g</small></div><div class="h muted">${F.h}</div></div>`;
  } else {
    tiles = `<div class="tile"><div class="k">每小時碳水</div><div class="v">60–90<small>g</small></div><div class="h muted">騎 2 小時以上</div></div>
      <div class="tile"><div class="k">每小時水分</div><div class="v">500–750<small>ml</small></div><div class="h muted">熱天更多</div></div>
      <div class="tile"><div class="k">每小時鈉</div><div class="v">300–600<small>mg</small></div><div class="h muted">流汗多的人取高</div></div>`;
  }
  const short = rt?.[0] === '25', mid = rt?.[0] === '51', m = mr?.date ? +mr.date.slice(5, 7) : null;
  const tips = [
    short ? '短距離比賽大多 1.5 小時內結束，比賽中喝幾口運動飲料就夠；賽前 2–3 小時吃好一餐、比賽前喝足水比較重要。'
      : `騎車時每小時補 <b>${mid ? '30–60' : '60–90'} g 碳水</b>（例如 1 包能量膠約 20–25 g、500 ml 運動飲料約 30–40 g），每 15–20 分鐘補一次，不要等餓了才補。`,
    `水分每小時約 <b>500–750 ml</b>，熱天更多；鈉每小時約 <b>300–600 mg</b>。${mr && m ? `${esc(mr.name)}在 ${m} 月，` : ''}長騎時騎前騎後各量一次體重，就知道自己每小時流多少汗。`,
    short ? '' : '身體一次能吸收的碳水有限，超過 60 g/h 最好用葡萄糖＋果糖混合的產品。腸胃要靠練習適應，<b>比賽前的長騎都要照比賽的補給練</b>。',
    runs.length ? `你的長跑每小時大約消耗 ${Math.round(mean2(runs.map(a => a.cal / (a.moving / 3600))))} 大卡（Garmin 估算），跑步時腸胃比較敏感，碳水通常抓 40–60 g/h。` : '',
  ].filter(Boolean);
  setTimeout(() => { const b = document.getElementById('fuelFtp'); if (b) b.onclick = () => openSettings(); }, 0);
  return `<div class="card"><h2>補給計畫 <small>${mr ? esc(mr.name) : '長騎一般建議'}</small></h2>
    <div class="tiles sm">${tiles}</div>
    <ul class="facts" style="margin-top:12px">${tips.map(t => `<li>${t}</li>`).join('')}</ul>
    ${!mr && self ? pnote('加入你的主要賽事，這裡會依比賽距離算出騎乘功率和補給量。') : ''}
    ${rides.length ? `<h2 class="sh">長騎練習紀錄 <small class="muted">90 分鐘以上</small></h2><table class="tight"><tr><th>日期</th><th>kJ/小時</th><th>總 kJ</th><th>該補碳水</th></tr>${rows}</table>${pnote(`最近長騎平均每小時做功 ${Math.round(avgKjh)} kJ。kJ 做功大約等於身體消耗的大卡（人體效率約 20–25%）。`)}` : pnote('還沒有 90 分鐘以上、有功率的騎乘。')}
    ${pnote('以上是運動營養的一般建議，實際需求因人而異；有腸胃或健康問題請諮詢運動營養師或醫師。')}</div>`;
}
