/* ===== 貼上 LINE 課表 → 自動建立 ===== */
function normText(t) {
  return String(t || '').replace(/[０-９]/g, c => String.fromCharCode(c.charCodeAt(0) - 0xFEE0)).replace(/：/g, ':').replace(/／/g, '/').replace(/～|〜/g, '~').replace(/\r/g, '');
}
const DATE_RE = /(?:(\d{4})\s*[\/\-.年]\s*)?(\d{1,2})\s*[\/月]\s*(\d{1,2})\s*日?/;
const TIME_RE = /(?:(上午|早上|清晨|下午|晚上|中午)\s*)?(\d{1,2})(?::(\d{2})|\s*點\s*(半|\d{1,2}分?)?)(?:\s*[~\-–—至到]\s*(?:(上午|早上|下午|晚上|中午)\s*)?(\d{1,2})(?::(\d{2})|\s*點\s*(半|\d{1,2}分?)?))?/;
const WEEK_RE = /[（(]?\s*(?:週|周|星期|禮拜)?[一二三四五六日天]\s*[）)]|[（(](?:Mon|Tue|Wed|Thu|Fri|Sat|Sun)[a-z]*\.?[）)]|(?:週|周|星期|禮拜)[一二三四五六日天]/gi;
function toHm(ap, h, m, half) {
  h = +h; m = m != null ? +m : half === '半' ? 30 : half ? parseInt(half) : 0;
  if (/下午|晚上/.test(ap || '') && h < 12) h += 12;
  if (/中午/.test(ap || '') && h < 11) h += 12;
  if (h > 23 || m > 59) return null;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}
function guessYear(mo, d) {
  const t = todayStr(), y = +t.slice(0, 4);
  for (const yy of [y, y + 1, y - 1]) { const s = `${yy}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`; if (s >= addDays(t, -60) && s <= addDays(t, 300)) return yy; }
  return y;
}
function guessSport(text) {
  const has = { swim: /游|泳|swim|CSS|划手|打水/i, bike: /騎|自行車|單車|公路車|飛輪|訓練台|踩|bike|ride|FTP|功率|\d+\s*W\b|挪威|環島|環大|爬坡|TT\b/i, run: /跑|run|LSD|配速|馬拉松|間歇跑|節奏跑|\/km/i, strength: /重訓|肌力|核心|健身|strength|深蹲|硬舉/i, rest: /休息|rest|off/i };
  const found = Object.keys(has).filter(k => has[k].test(text));
  if (found.includes('rest') && found.length === 1) return { sport: 'rest', alt: [] };
  const f = found.filter(k => k !== 'rest');
  if (!f.length) return { sport: 'other', alt: [] };
  // 「輕鬆跑或輕鬆游」→ 兩個都算
  const order = f.map(k => ({ k, i: text.search(has[k]) })).sort((a, b) => a.i - b.i).map(x => x.k);
  return { sport: order[0], alt: /或|or|\//i.test(text) ? order.slice(1) : [] };
}
function parseLinePlans(raw) {
  const lines = normText(raw).split('\n').map(l => l.replace(/^\s*[\[【]?(?:行事曆|日曆|活動|calendar)[\]】]?\s*[:：]?\s*/i, '').trim());
  const strip = l => l.replace(DATE_RE, ' ').replace(new RegExp(TIME_RE.source, 'g'), ' ').replace(WEEK_RE, ' ').replace(/^(日期|時間|標題|名稱|活動|主題)\s*[:：]/, '').replace(/[📅🗓⏰🕒🕘•·\-–~|，,]+/g, ' ').replace(/\s+/g, ' ').trim();
  const isDate = l => DATE_RE.test(l) && !/^\d+\s*[x*×]\s*\d+/i.test(l);
  const firstDate = lines.find(isDate);
  const titleFirst = firstDate != null && !strip(firstDate);
  const ev = []; let cur = null, buf = [];
  const flush = keepLast => {
    if (!cur) { buf = keepLast ? buf.slice(-1) : []; return; }
    const extra = keepLast ? buf.slice(0, -1) : buf;
    cur.notes.push(...extra.filter(Boolean)); buf = keepLast ? buf.slice(-1) : [];
  };
  for (const l of lines) {
    if (!l) { if (!titleFirst && cur) buf.push(''); continue; }
    if (isDate(l)) {
      if (titleFirst) { flush(true); if (cur) ev.push(cur); }
      else { flush(false); if (cur) ev.push(cur); }
      const m = l.match(DATE_RE), y = m[1] ? +m[1] : guessYear(+m[2], +m[3]);
      const date = `${y}-${String(+m[2]).padStart(2, '0')}-${String(+m[3]).padStart(2, '0')}`;
      const tm = l.replace(DATE_RE, ' ').match(TIME_RE);
      const st = tm ? toHm(tm[1], tm[2], tm[3], tm[4]) : null, en = tm && tm[6] ? toHm(tm[5] || (tm[1] && /下午|晚上/.test(tm[1]) ? tm[1] : ''), tm[6], tm[7], tm[8]) : null;
      const own = strip(l);
      cur = { date, time: st, end: en, title: titleFirst ? (buf.filter(Boolean).pop() || own) : own, notes: [] };
      buf = [];
      continue;
    }
    if (cur && !cur.time && TIME_RE.test(l) && strip(l).length <= 4) { const tm = l.match(TIME_RE); cur.time = toHm(tm[1], tm[2], tm[3], tm[4]); if (tm[6]) cur.end = toHm(tm[5] || '', tm[6], tm[7], tm[8]); continue; }
    if (cur && !titleFirst && !cur.title) { cur.title = l; continue; }
    buf.push(l);
  }
  if (cur) { cur.notes.push(...buf.filter(Boolean)); ev.push(cur); }
  const hm2m = x => +x.slice(0, 2) * 60 + +x.slice(3, 5);
  return ev.filter(e => e.title || e.notes.length).map((e, i) => {
    const title = (e.title || e.notes.shift() || '課表').slice(0, 60), note = e.notes.join('\n').trim();
    const prev = typeof allPlan === 'function' ? allPlan().filter(x => x.title && x.title.replace(/\s/g, '') === title.replace(/\s/g, '')).pop() : null; // 以前有同名課表 → 沿用項目
    const g = prev ? { sport: prev.sport, alt: prev.alt || [] } : guessSport(`${title} ${note}`);
    let mins = e.time && e.end ? Math.max(0, hm2m(e.end) - hm2m(e.time)) || null : null;
    if (!mins) { const d = `${title} ${note}`.match(/(\d+(?:\.\d+)?)\s*(小時|hr|h)\b|(\d+)\s*(分鐘|min)/i); if (d) mins = d[1] ? Math.round(+d[1] * 60) : +d[3]; }
    return { id: 'm' + Date.now().toString(36) + i, date: e.date, time: e.time, end: e.end, mins, sport: g.sport, alt: g.alt, title, note };
  });
}
async function upsertPlans(items) {
  const src = mode() === 'coach' ? 'coach' : ghCfg() ? 'manual' : 'local';
  items = items.map(x => ({ ...x, src }));
  if (mode() === 'coach') { for (const p of items) S.plan = (await coachCall({ action: 'upsert', item: p })).plan; toast(`已存進學生的課表（${items.length} 筆）`); }
  else if (ghCfg()) { S.plan = await ghSavePlan(list => [...list.filter(x => !items.some(p => p.id === x.id)), ...items]); toast(`已存到 GitHub（${items.length} 筆）`); }
  else if (ownerWrite() && await ownerCall({ action: 'bulk', items: items.map(x => ({ ...x, src: 'manual' })) }).then(() => true, () => false)) { applyBrowserData(); toast(`已存到 GitHub（${items.length} 筆），教練看得到`); return; }
  else { const list = store.get(LS_PLAN, []); store.set(LS_PLAN, [...list, ...items]); toast(window.ACCT_BETA ? `已存到你的帳號（${items.length} 筆）` : `已存在這支手機（${items.length} 筆）`); }
  renderAll();
}
function openPasteForm() {
  // 會員方案：只有開啟額度限制後才可能擋（現在正式環境不會）；教練幫學生貼不算學生的額度
  const M = window.TL_MEMBER, lf = mode() === 'coach' || window.ACCT_STUDENT ? null : M?.left('line_import_month');
  if (lf === 0) return openSheet(`<h3>貼上 LINE 課表</h3>${M.lockHtml('line_import', { note: `免費方案每月可以匯入 ${M.limit('line_import_month')} 次，這個月已經用完；手動新增課表不受影響。` })}<div class="row-btns"><button class="btn ghost" data-close>關閉</button></div>`);
  openSheet(`<h3>貼上 LINE 課表</h3>
    <p class="small muted" style="line-height:1.6">在 LINE 行事曆打開教練的活動 →「分享」或長按複製，整段貼到下面。可以一次貼很多筆，網站會自動找出日期、時間和項目。</p>
    <textarea id="pasteIn" class="paste" placeholder="例如：\n長閾值間歇\n12/31（四）09:00~10:00\n4×12分 Z4，組間休 4 分\n\n輕鬆跑或輕鬆游\n1/1（五）09:00"></textarea>
    <div class="row-btns"><button class="btn" id="pasteGo">解析</button><button class="btn ghost" data-close>取消</button></div>
    <div id="pasteOut"></div>`);
  $('#pasteGo').onclick = () => {
    const list = parseLinePlans($('#pasteIn').value);
    if (!list.length) return $('#pasteOut').innerHTML = '<div class="banner" style="margin-top:12px">找不到日期。請確認貼上的文字裡有日期（例如 12/31 或 2026/12/31）。</div>';
    const opts = sel => Object.entries(SPORTS).map(([k, s]) => `<option value="${k}" ${k === sel ? 'selected' : ''}>${s.name}</option>`).join('');
    $('#pasteOut').innerHTML = `<h2 class="sh">找到 ${list.length} 筆，確認後建立</h2>${list.map((p, i) => `<div class="pv" data-i="${i}">
      <label class="pv-chk"><input type="checkbox" checked data-pv="on"></label>
      <div class="pv-main"><input class="pv-title" data-pv="title" value="${esc(p.title)}">
        <div class="pv-row"><input type="date" data-pv="date" value="${p.date}"><input type="time" data-pv="time" value="${p.time || ''}"><select data-pv="sport">${opts(p.sport)}</select></div>
        ${p.sport === 'other' ? '<div class="small" style="color:var(--warn)">看不出項目，請選一下</div>' : ''}${p.alt.length ? `<div class="small muted">也算完成：${p.alt.map(k => SPORTS[k].name).join('、')}</div>` : ''}${p.note ? `<div class="pv-note">${esc(p.note)}</div>` : ''}</div></div>`).join('')}
      <div class="row-btns"><button class="btn" id="pasteSave">建立勾選的課表</button></div>`;
    $('#pasteSave').onclick = async () => {
      const out = [...document.querySelectorAll('.pv')].map(el => { const p = { ...list[+el.dataset.i] }, v = k => el.querySelector(`[data-pv=${k}]`); if (!v('on').checked) return null;
        p.title = v('title').value.trim() || p.title; p.date = v('date').value || p.date; p.time = v('time').value || null; p.sport = v('sport').value; p.alt = p.alt.filter(x => x !== p.sport); return p; }).filter(Boolean);
      if (!out.length) return toast('沒有勾選任何課表');
      const b = $('#pasteSave'); b.disabled = true; b.textContent = '儲存中…';
      try { await upsertPlans(out); if (lf != null || M?.state().flags.usage_tracking_enabled) M?.use('line_import'); closeSheet(); } catch (e) { b.disabled = false; b.textContent = '建立勾選的課表'; toast(e.message); }
    };
  };
}
document.addEventListener('click', e => { if (e.target.id === 'pastePlan') openPasteForm(); });
