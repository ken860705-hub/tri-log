/* ===== TrainingPeaks 風格：月曆／週曆、完成度顏色、TSS、體能圖（不改原本功能，只疊在上面） ===== */
const LS_PV = 'trilog.planView';
S.mo = 0; S.calSel = null; S.pmcR = 90;
const isWide = () => matchMedia('(min-width: 1000px)').matches;
const okMin = p => { const m = +p?.mins || 0; return m > 0 && m <= 720 ? m : 0; };
const hmin = m => { m = Math.round(m || 0); return m >= 60 ? `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}` : `${m}分`; };

/* 課表預估 TSS：有組數就照強度算，沒有就依項目抓一般強度 */
function planTss(p) {
  if (!p || p.sport === 'rest') return 0;
  if (p.wo) { try { let t = 0; for (const x of woSegs(p.sport, p.wo)) { const f = (x.a + x.b) / 200; t += x.d / 60 * f * f * 100; } if (t > 0) return t; } catch {} }
  else if (typeof woFromTextBR === 'function') { try { const b = woFromTextBR(p); if (b) { let t = 0; for (const x of b.segs) { const f = (x.a + x.b) / 200; t += x.d / 60 * f * f * 100; } if (t > 0) return t; } } catch {} } // 文字課表讀得出強度就照強度算
  const IF = { bike: .72, run: .78, swim: .75, strength: .55 }[p.sport] ?? .65;
  return okMin(p) / 60 * IF * IF * 100;
}
/* 完成度：照時間比對（TrainingPeaks 規則）綠 80–120%、黃 50–150%、紅 其他或沒練、灰 還沒到 */
function comp(r) {
  if (r.st === 'rest') return 'rest';
  if (!r.a) return r.st === 'miss' ? 'r' : 'n';
  const pm = okMin(r.p); if (!pm) return 'g';
  const q = r.a.moving / 60 / pm;
  return q >= .8 && q <= 1.2 ? 'g' : q >= .5 && q <= 1.5 ? 'y' : 'r';
}
const CP_TXT = { g: '照課表完成', y: '差一點', r: '沒完成', n: '', rest: '', x: '課表外' };

function tile(r, wide) {
  const p = r.p, a = r.a, s = SPORTS[p.sport] || SPORTS.other, c = comp(r);
  if (p.sport === 'rest') return `<div class="cal-t cp-rest${wide ? ' item' : ''}" data-plan="${esc(p.id)}" data-act=""><span class="ct-s">休</span><span class="ct-n">${esc(p.title || '休息')}</span></div>`;
  const bad = !a && +p.mins > 720, m = a ? a.moving / 60 : okMin(p), t = Math.round(a ? tss(a) : planTss(p));
  return `<div class="cal-t cp-${c}${wide ? ' item' : ''}" data-plan="${esc(p.id)}" data-act="${a ? a.id : ''}" style="--sc:${s.hex}" title="${esc(p.title)}">
    <span class="ct-s">${s.short}</span><span class="ct-n">${esc(p.title)}</span><span class="ct-m">${bad ? '<b class="bad-t" title="課表時間可能填錯">時間?</b>' : m ? hmin(m) : ''}${t ? `<i class="${a ? '' : 'est'}" title="${a ? '實際' : '預估'} TSS"><span class="tl">TSS </span>${a ? '' : '<b class="est-m">≈</b>'}${t}${a ? '' : '<small>預估</small>'}</i>` : ''}</span></div>`;
}
function xtile(a, wide) {
  const s = SPORTS[a.sport] || SPORTS.other;
  return `<div class="cal-t cp-x${wide ? ' item' : ''}" data-act="${a.id}" style="--sc:${s.hex}" title="${esc(a.name)}"><span class="ct-s">${s.short}</span><span class="ct-n">${esc(a.name)}</span><span class="ct-m">${hmin(a.moving / 60)}<i title="實際 TSS"><span class="tl">TSS </span>${Math.round(tss(a))}</i></span></div>`;
}

function raceTile(r, wide) {
  return `<div class="cal-t cal-race${wide ? ' item' : ''}" data-race-go="1" title="${esc(r.name)}"><span class="ct-s">賽</span><span class="ct-n">${esc(r.name)}</span><span class="ct-m">${raceType(r)[1]}${r.goal ? ` · ${esc(r.goal)}` : ''}</span></div>`;
}
/* 每週合計（TrainingPeaks 右邊那一欄） */
function wkSum(ws) { return weekStats(ws); } // core.js：和首頁、週報同一個定義
const distTxt = d => [d.swim ? `游 ${(d.swim / 1000).toFixed(1)}k` : '', d.bike ? `騎 ${Math.round(d.bike / 1000)}k` : '', d.run ? `跑 ${(d.run / 1000).toFixed(1)}k` : ''].filter(Boolean);
function sumCell(ws) {
  const o = wkSum(ws);
  return `<div class="cal-sum">${o.n ? `<div class="cs-r"><span>時數</span><b>${hmin(o.am)}</b><small>/ ${hmin(o.pm)}</small></div>
    <div class="cs-r"><span>TSS</span><b>${Math.round(o.at)}</b><small>/ ${Math.round(o.pt)}</small></div>
    <div class="cs-r cs-done"><span>完成</span><b>${o.done}</b><small>/ ${o.n} 堂</small></div>` : o.am ? `<div class="cs-r"><span>時數</span><b>${hmin(o.am)}</b></div><div class="cs-r"><span>TSS</span><b>${Math.round(o.at)}</b></div><div class="cs-r cs-np"><span>未排課</span></div>` : `<div class="cs-r cs-np0"><span>未排課</span></div>`}
    <div class="cs-d">${distTxt(o.dist).join('<br>')}</div></div>`;
}
function sumCard(ws) {
  const o = wkSum(ws), pct = (a, b) => b ? Math.min(100, a / b * 100) : 0;
  if (!o.n) return `<div class="card wk-sum"><div class="ws-g"><div><div class="k">這週</div><div class="v">未排課</div></div><div><div class="k">實際時數</div><div class="v">${hmin(o.am)}</div></div><div><div class="k">實際 TSS</div><div class="v">${Math.round(o.at)}</div></div></div></div>`;
  return `<div class="card wk-sum"><div class="ws-g">
    <div><div class="k">時數 <small>實際/預定</small></div><div class="v">${hmin(o.am)}<small> / ${hmin(o.pm)}</small></div><div class="bar"><i style="width:${pct(o.am, o.pm)}%"></i></div></div>
    <div><div class="k">TSS <small>實際/預估</small></div><div class="v">${Math.round(o.at)}<small> / ${Math.round(o.pt)}</small></div><div class="bar"><i style="width:${pct(o.at, o.pt)}%"></i></div></div>
    <div><div class="k">課表完成</div><div class="v">${o.done}<small> / ${o.n} 堂</small></div><div class="bar"><i style="width:${pct(o.done, o.n)}%;background:var(--good)"></i></div><div class="ws-sub">${wsTxt.due(o)}</div></div></div>
    ${distTxt(o.dist).length ? `<div class="ws-d">${distTxt(o.dist).join(' · ')}</div>` : ''}
    <div class="cp-legend"><span class="cp-g">照課表</span><span class="cp-y">差一點</span><span class="cp-r">沒完成</span><span class="cp-n">還沒練</span></div>
    <p class="small muted" style="margin:6px 2px 0;line-height:1.6">時數和 TSS 的實際值含課表外的訓練。顏色看時間：練了課表的 80–120% 是綠、50–150% 是黃。</p></div>`;
}

/* 行事曆格子：weeks＝每週的星期一 */
function calGrid(weeks, { month = null, tall = false } = {}) {
  const t = todayStr(), wide = isWide();
  const head = `<div class="cal-h">${['一', '二', '三', '四', '五', '六', '日'].map(x => `<div>${x}</div>`).join('')}<div>週合計</div></div>`;
  const rows = weeks.map(ws => `<div class="cal-w">${[...Array(7)].map((_, i) => {
    const d = addDays(ws, i), v = dayView(d), out = month && d.slice(0, 7) !== month;
    return `<div class="cal-d${d === t ? ' today' : ''}${out ? ' out' : ''}${S.calSel === d ? ' sel' : ''}" data-cal="${d}"><div class="cd-n">${+d.slice(8)}${d.slice(8) === '01' ? `<small>${+d.slice(5, 7)}月</small>` : ''}<button class="cd-add" data-add="${d}" aria-label="新增 ${md(d)} 的課表">＋</button></div>
      ${racesOn(d).map(r => raceTile(r, wide)).join('')}${v.rows.map(r => tile(r, wide)).join('')}${v.extra.map(a => xtile(a, wide)).join('')}</div>`;
  }).join('')}${sumCell(ws)}</div>`).join('');
  return `<div class="cal${tall ? ' tall' : ''}">${head}${rows}</div>`;
}
function dayDetail(d) {
  const v = dayView(d);
  return `<div class="card"><h2>${md(d)}（${wday(d)}）</h2>${racesOn(d).map(raceItem).join('')}${v.rows.map(r => planRow(r).replace('<div class="item"', `<div class="item cp-row cp-${comp(r)}"`)).join('')}${v.extra.map(a => actRow(a, '<span class="chip extra">課表外</span>')).join('')}${v.rows.length || v.extra.length || racesOn(d).length ? '' : '<div class="empty">這天沒有課表。</div>'}<button class="btn ghost" data-add="${d}" style="width:100%;margin-top:10px">＋ 新增這天的課表</button></div>`;
}

/* 原本的清單加上完成度顏色和 TSS */
function decorate(root) {
  const P = new Map(allPlan().map(p => [p.id, p]));
  root.querySelectorAll('.ps[data-plan]').forEach(el => {
    const p = P.get(el.dataset.plan); if (!p) return;
    const r = dayView(p.date).rows.find(x => x.p.id === p.id); if (!r) return;
    const c = comp(r); el.classList.add('cp-row', 'cp-' + c);
    const t = Math.round(r.a ? tss(r.a) : planTss(p)), m = el.querySelector('.m');
    if (m && t) m.insertAdjacentHTML('beforeend', ` <span class="tss">TSS ${t}${r.a ? '' : ' 預估'}</span>`);
    if (m && (c === 'y' || (c === 'r' && r.a))) m.insertAdjacentHTML('beforeend', ` <span class="chip cpc-${c}">${CP_TXT[c]}</span>`);
  });
  root.querySelectorAll('.ps[data-act]:not([data-plan])').forEach(el => {
    const a = S.acts.find(x => x.id === el.dataset.act), m = el.querySelector('.m');
    if (a && m) m.insertAdjacentHTML('beforeend', ` <span class="tss">TSS ${Math.round(tss(a))}</span>`);
  });
}

const _renderPlan = renderPlan;
renderPlan = function () {
  _renderPlan();
  try {
    const root = $('#tab-plan'), view = store.get(LS_PV, 'week'), wide = isWide(), nav = root.querySelector('.weeknav');
    if (!nav) return;
    nav.insertAdjacentHTML('beforebegin', `<div class="pv-seg">${[['week', '週'], ['month', '月']].map(([k, n]) => `<button data-pv="${k}" class="${view === k ? 'on' : ''}">${n}</button>`).join('')}</div>`);
    if (view === 'week') {
      const ws = addDays(weekStart(todayStr()), S.week * 7);
      if (wide) { root.querySelector('.ptoday')?.remove(); const pl = root.querySelector('.plist'); if (pl) pl.outerHTML = `<div class="card cal-card">${calGrid([ws], { tall: true })}</div>`; }
      else { nav.insertAdjacentHTML('afterend', sumCard(ws)); decorate(root); }
    } else {
      const base = todayStr().slice(0, 7) + '-01', [y, m] = base.split('-').map(Number), dt = new Date(Date.UTC(y, m - 1 + S.mo, 1));
      const first = dt.toISOString().slice(0, 10), mon = first.slice(0, 7), last = new Date(Date.UTC(dt.getUTCFullYear(), dt.getUTCMonth() + 1, 0)).toISOString().slice(0, 10);
      const weeks = []; for (let w = weekStart(first); w <= last; w = addDays(w, 7)) weeks.push(w);
      const M = planStats(first, addDays(last, 1)), at = M.at, pt = M.pt; // 只算這個月的日子，不含前後月
      nav.outerHTML = `<div class="weeknav"><button data-mo="-1" aria-label="上個月">‹</button><div class="wk">${dt.getUTCFullYear()} 年 ${dt.getUTCMonth() + 1} 月<small>${M.n ? `完成 ${M.done}/${M.n} 堂 · ` : '未排課 · '}TSS ${Math.round(at)}${M.n ? ` / ${Math.round(pt)}` : ''}</small></div><button data-mo="1" aria-label="下個月">›</button></div>`;
      root.querySelector('.ptoday')?.remove();
      const pl = root.querySelector('.plist');
      if (pl) pl.outerHTML = `<div class="card cal-card">${calGrid(weeks, { month: mon })}<div class="cp-legend"><span class="cp-g">照課表</span><span class="cp-y">差一點</span><span class="cp-r">沒完成</span><span class="cp-n">還沒練</span><span class="cp-x">課表外</span></div>${wide ? '' : '<p class="small muted" style="margin:6px 2px 0">點一下日期看當天內容；長按課表可以刪除或編輯。每格寫的是時間，下面的數字是 TSS（前面有 ≈ 的是還沒練的預估）。</p>'}</div>${!wide && S.calSel ? dayDetail(S.calSel) : ''}`;
      if (S.mo !== 0) root.querySelector('[data-wk="0"]')?.replaceWith(Object.assign(document.createElement('button'), { className: 'btn ghost', textContent: '回到本月', onclick: () => { S.mo = 0; S.calSel = null; renderPlan(); } }));
    }
  } catch (e) { console.error(e); }
};
document.addEventListener('click', e => {
  const ad = e.target.closest('[data-add]'); if (ad) { e.stopPropagation(); return openPlanForm(null, { date: ad.dataset.add }); }
  const pv = e.target.closest('[data-pv]'); if (pv) { store.set(LS_PV, pv.dataset.pv); S.calSel = null; return renderPlan(); }
  const mo = e.target.closest('[data-mo]'); if (mo) { S.mo += +mo.dataset.mo; S.calSel = null; return renderPlan(); }
  const cd = e.target.closest('[data-cal]');
  if (cd && !e.target.closest('.item') && !isWide()) { S.calSel = S.calSel === cd.dataset.cal ? null : cd.dataset.cal; renderPlan(); const dt = document.querySelector('#tab-plan .cal-card + .card'); if (dt && S.calSel) dt.scrollIntoView({ behavior: 'smooth', block: 'nearest' }); return; }
  const pr = e.target.closest('[data-pmc]'); if (pr) { S.pmcR = +pr.dataset.pmc; return renderHome(); }
});
let _wideNow = isWide();
addEventListener('resize', () => { if (isWide() !== _wideNow) { _wideNow = isWide(); if (S.cfg) renderPlan(); } });

/* ---------- 體能／疲勞／狀態圖（Performance Management Chart） ---------- */
function pmcSeries() {
  const fit = fitness(); if (!fit.length) return null;
  const t = todayStr(), daily = {};
  for (const p of allPlan()) if (p.date > t) daily[p.date] = (daily[p.date] || 0) + planTss(p);
  const fut = pmcRun(daily, addDays(t, 1), addDays(t, 14), fit.at(-1)).map(x => ({ ...x, f: 1 })); // 未來 14 天：用課表的預估 TSS 推算，不是實際數據
  const past = fit.slice(-S.pmcR);
  return { all: [...past, ...(Object.keys(daily).length ? fut : [])], ti: past.length - 1 };
}
let _pmcCharts = [];
const _renderHome = renderHome;
renderHome = function () {
  _renderHome();
  try {
    _pmcCharts.forEach(c => c.destroy()); _pmcCharts = [];
    const card = [...document.querySelectorAll('#tab-home .card')].find(c => /^(體能狀態|Fitness & form)/.test(c.querySelector('h2')?.textContent || ''));
    const ser = pmcSeries(); if (!card || !ser || !window.Chart) return;
    card.querySelector('h2').insertAdjacentHTML('afterend', `<div class="pmc-seg">${[[42, '6 週'], [90, '3 個月'], [180, '6 個月'], [365, '1 年']].map(([k, n]) => `<button data-pmc="${k}" class="chip-btn${S.pmcR === k ? ' on' : ''}">${n}</button>`).join('')}</div>
      ${legend([['體能 CTL', '#338ced', 1], ['疲勞 ATL', '#d6457e', 1], ['狀態 TSB', '#d28e05', 1], ['虛線＝照課表推估', '#9c9c9c', 1]])}
      <div class="chart pmc"><canvas id="pmcC"></canvas></div><div class="k pmc-k">每日 TSS</div><div class="chart pmc-t"><canvas id="pmcT"></canvas></div>`);
    const L = ser.all, ti = ser.ti, lab = L.map(x => md(x.d)), dash = { borderDash: c => c.p1DataIndex > ti ? [5, 4] : undefined };
    const common = { animation: false, interaction: { mode: 'index', intersect: false }, maintainAspectRatio: false };
    _pmcCharts.push(new Chart($('#pmcC'), { type: 'line', data: { labels: lab, datasets: [
      { label: '體能 CTL', data: L.map(x => +x.ctl.toFixed(1)), borderColor: '#338ced', borderWidth: 2.5, pointRadius: 0, tension: .3, fill: 'origin', segment: dash,
        backgroundColor: c => { const a = c.chart.chartArea; if (!a) return '#338ced22'; const g = c.chart.ctx.createLinearGradient(0, a.top, 0, a.bottom); g.addColorStop(0, '#338ced55'); g.addColorStop(1, '#338ced05'); return g; } },
      { label: '疲勞 ATL', data: L.map(x => +x.atl.toFixed(1)), borderColor: '#d6457e', borderWidth: 1.8, pointRadius: 0, tension: .3, segment: dash },
      { label: '狀態 TSB', data: L.map(x => +x.tsb.toFixed(1)), borderColor: '#d28e05', borderWidth: 1.8, pointRadius: 0, tension: .3, segment: dash },
    ] }, options: { ...common, scales: { x: { grid: { display: false }, ticks: { maxTicksLimit: 6, maxRotation: 0 } }, y: { position: 'right', grid: { color: GRID() }, border: { display: false } } },
      plugins: { tooltip: { callbacks: { title: i => `${L[i[0].dataIndex].d.replace(/-/g, '/')}${L[i[0].dataIndex].f ? '（推估）' : ''}`, label: i => ` ${i.dataset.label}：${Math.round(i.raw)}` } } } } }));
    _pmcCharts.push(new Chart($('#pmcT'), { type: 'bar', data: { labels: lab, datasets: [{ data: L.map(x => Math.round(x.t)), backgroundColor: L.map(x => x.f ? '#9c9c9c55' : '#e76624cc'), borderRadius: 2, maxBarThickness: 8 }] },
      options: { ...common, scales: { x: { display: false }, y: { position: 'right', grid: { color: GRID() }, border: { display: false }, ticks: { maxTicksLimit: 3 } } },
        plugins: { tooltip: { callbacks: { title: i => L[i[0].dataIndex].d.replace(/-/g, '/'), label: i => ` TSS ${i.raw}${L[i.dataIndex].f ? '（課表預估）' : ''}` } } } } }));
  } catch (e) { console.error(e); }
};
