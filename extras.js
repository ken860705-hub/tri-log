// 額外功能（全部免費）：練完打分、FTP／最大心率自動發現、Zwift 課表、受傷風險提醒、外觀、資料同步、行事曆、照片與 PDF 附件
const LS_FEEL = 'trilog.feel', LS_THEME = 'trilog.theme';

/* ---------- 外觀：淺色／深色／跟系統 ---------- */
const isLight = () => document.documentElement.classList.contains('light');
const GRID = () => isLight() ? '#e6e9ed' : '#262a31', SURF = () => isLight() ? '#ffffff' : '#191c21';
function chartTheme() { if (!window.Chart) return; Chart.defaults.color = isLight() ? '#6b7079' : '#9c9c9c'; Chart.defaults.borderColor = isLight() ? '#dde1e6' : '#2e333b'; }
function applyTheme() {
  let t = 'dark'; try { t = localStorage.getItem(LS_THEME) || 'dark'; } catch {}
  const light = t === 'light' || (t === 'system' && matchMedia('(prefers-color-scheme: light)').matches);
  document.documentElement.classList.toggle('light', light);
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', light ? '#f4f5f7' : '#111418');
  chartTheme(); try { if (typeof renderAll === 'function' && S.acts) renderAll(); } catch {}
}
applyTheme();
try { matchMedia('(prefers-color-scheme: light)').addEventListener('change', applyTheme); } catch {}

/* ---------- 練完打分（RPE 與身體狀態） ---------- */
const FEELS = [['great', '😄 很好'], ['ok', '🙂 普通'], ['tired', '😮‍💨 很累'], ['sore', '🦵 痠痛'], ['pain', '⚠️ 不舒服']];
let feelRepo = {};
fetch('data/feel.json?t=' + Date.now()).then(r => r.ok ? r.json() : {}).then(j => { feelRepo = j || {}; }).catch(() => {});
function feelAll() { if (window.ACCT_STUDENT) return window.ACCT_FEEL || {}; let l = {}; try { l = JSON.parse(localStorage.getItem(LS_FEEL) || '{}'); } catch {} return mode() === 'owner' || S.meta?.ownerLinked || mode() === 'coach' || mode() === 'visitor' ? { ...feelRepo, ...l } : l; }
const feelOf = id => feelAll()[id] || null;
const rpeColor = r => r <= 3 ? 'var(--good)' : r <= 5 ? 'var(--swim)' : r <= 7 ? 'var(--warn)' : 'var(--bad)';
const RPE_TXT = ['', '非常輕鬆', '很輕鬆', '輕鬆', '有點用力', '中等', '有點硬', '硬', '很硬', '非常硬', '極限'];
function feelCard(a) {
  const f = feelOf(a.id) || {}, can = mode() !== 'coach' && mode() !== 'visitor' && !window.ACCT_STUDENT;
  if (!can) return f.r ? `<div class="feel-card"><h2 style="font-size:14px;margin:0 0 6px">練完感覺</h2><div><span class="rpe-big" style="background:${rpeColor(f.r)}">${f.r}</span> ${RPE_TXT[f.r]}${f.f ? ' · ' + (FEELS.find(x => x[0] === f.f)?.[1] || '') : ''}</div>${f.n ? `<p class="small" style="margin:6px 0 0">${esc(f.n)}</p>` : ''}</div>` : '';
  return `<div class="feel-card" id="feelCard"><h2 style="font-size:14px;margin:0 0 4px">練完感覺 <small class="muted">${f.r ? '已記錄，可以修改' : '教練看得到'}</small></h2>
    <div class="small muted">費力程度（1 非常輕鬆 → 10 極限）</div>
    <div class="rpe">${[...Array(10)].map((_, i) => `<button data-rpe="${i + 1}" class="${f.r === i + 1 ? 'on' : ''}" style="--c:${rpeColor(i + 1)}">${i + 1}</button>`).join('')}</div>
    <div class="small muted" id="rpeTxt" style="min-height:18px">${f.r ? RPE_TXT[f.r] : ''}</div>
    <div class="feels">${FEELS.map(([k, n]) => `<button data-feel="${k}" class="${f.f === k ? 'on' : ''}">${n}</button>`).join('')}</div>
    <input id="feelNote" placeholder="一句話，例如：最後兩組腿很沉" value="${esc(f.n || '')}" maxlength="200">
    <button class="btn" id="feelSave" style="margin-top:8px;width:100%">儲存感覺</button></div>`;
}
function wireFeel(a) {
  const c = $('#feelCard'); if (!c) return;
  const f = { ...(feelOf(a.id) || {}) };
  c.querySelectorAll('[data-rpe]').forEach(b => b.onclick = () => { f.r = +b.dataset.rpe; c.querySelectorAll('[data-rpe]').forEach(x => x.classList.toggle('on', x === b)); $('#rpeTxt').textContent = RPE_TXT[f.r]; });
  c.querySelectorAll('[data-feel]').forEach(b => b.onclick = () => { f.f = f.f === b.dataset.feel ? null : b.dataset.feel; c.querySelectorAll('[data-feel]').forEach(x => x.classList.toggle('on', x.dataset.feel === f.f)); });
  $('#feelSave').onclick = async () => {
    if (!f.r) return toast('先選費力程度 1–10');
    const item = { r: f.r, f: f.f || null, n: $('#feelNote').value.trim() || null, t: new Date().toISOString() };
    let l = {}; try { l = JSON.parse(localStorage.getItem(LS_FEEL) || '{}'); } catch {}
    l[a.id] = item; localStorage.setItem(LS_FEEL, JSON.stringify(l));
    if (ghCfg()) { try { feelRepo = await ghSaveJson('data/feel.json', o => ({ ...(o && !Array.isArray(o) ? o : {}), [a.id]: item }), '記錄練完感覺'); } catch {} }
    toast('已儲存'); $('#feelSave').textContent = '已儲存 ✓'; renderAll();
  };
}
function feelChip(a) { const f = feelOf(a.id); return f?.r ? `<span class="rpe-chip" style="background:${rpeColor(f.r)}">RPE ${f.r}</span>` : ''; }
function feelPrompt() {
  if (!['owner', 'garmin'].includes(mode()) || window.ACCT_STUDENT) return '';
  const cut = addDays(todayStr(), -2), a = S.acts.find(x => x.date >= cut && ['swim', 'bike', 'run'].includes(x.sport) && !feelOf(x.id));
  return a ? `<div class="banner" style="display:flex;align-items:center;gap:10px"><span style="flex:1">📝 ${md(a.date)} 的<b>${esc(a.name)}</b>練起來感覺如何？打個分數，教練和你都看得到。</span><button class="btn" data-act="${a.id}" style="white-space:nowrap">打分</button></div>` : '';
}

/* ---------- FTP／最大心率自動發現 ---------- */
function baselineHints() {
  const c = cfg(), t = todayStr(), out = [], an = S.an || {};
  const rides = S.acts.filter(a => a.sport === 'bike' && a.date >= addDays(t, -56) && an[a.id]?.pc?.['1200']);
  if (rides.length && doSport('bike')) {
    const best = rides.reduce((m, a) => an[a.id].pc['1200'] > (m ? an[m.id].pc['1200'] : 0) ? a : m, null), p20 = an[best.id].pc['1200'], est = Math.round(p20 * 0.95);
    if (c.unset.includes('ftp')) out.push({ k: 'ftp', v: est, t: `你還沒填 FTP。從${md(best.date)}「${best.name}」最佳 20 分鐘 ${p20}W 推算，FTP 約 <b>${est}W</b>。` });
    else if (est >= c.ftp + 3) out.push({ k: 'ftp', v: est, t: `FTP 可能進步了：${md(best.date)}「${best.name}」最佳 20 分鐘 ${p20}W，推算 FTP 約 <b>${est}W</b>（目前設定 ${c.ftp}W）。` });
  }
  // 最大心率：只看跑步和自行車，取一年內第 3 高的值（避免心率帶或手錶偶爾亂跳的單一數字）
  const hrs = S.acts.filter(a => ['run', 'bike'].includes(a.sport) && a.date >= addDays(t, -365) && a.maxHr && a.maxHr < 230).sort((a, b) => b.maxHr - a.maxHr), mx = hrs[2];
  if (mx && c.unset.includes('maxHr')) out.push({ k: 'maxHr', v: mx.maxHr, t: `你還沒填最大心率。一年內至少 3 次訓練達到 <b>${mx.maxHr}</b> 以上，可以先用這個數字。` });
  else if (mx && mx.maxHr > (c.maxHr || 0)) out.push({ k: 'maxHr', v: mx.maxHr, t: `最大心率可能比設定高：一年內至少 3 次訓練達到 <b>${mx.maxHr}</b> 以上（最近一次 ${md(hrs.slice(0, 3).sort((a, b) => b.date.localeCompare(a.date))[0].date)}），目前設定 ${c.maxHr}。更新後心率區間會更準。` });
  return out;
}
function baselineCard() {
  const h = baselineHints(); if (!h.length || mode() === 'coach' || mode() === 'visitor' || window.ACCT_STUDENT) return '';
  return `<div class="card hint-card"><h2>📈 ${h.some(x => cfg().unset.includes(x.k)) ? '從你的紀錄推算能力基準' : '能力基準可以更新'}</h2>${h.map(x => `<div class="hint-row"><div>${x.t}</div><button class="btn" data-base="${x.k}" data-v="${x.v}">${cfg().unset.includes(x.k) ? '用這個' : '更新'}</button></div>`).join('')}
    <p class="small muted" style="margin:6px 0 0">FTP 用最佳 20 分鐘功率 × 0.95 推算，跟正式 FTP 測試會有些差距。已經填過的只會在數字變高時提醒；還沒填的會從你的紀錄推算。</p></div>`;
}
async function applyBaseline(k, v) {
  const patch = { [k]: +v }, snap = { date: todayStr(), [k]: +v };
  const pushHist = h => [...(Array.isArray(h) ? h : []).filter(x => x.date !== snap.date), { ...((Array.isArray(h) ? h : []).find(x => x.date === snap.date) || {}), ...snap }];
  if (ghCfg()) {
    try { S.cfg = await ghSaveJson('config.json', c => ({ ...c, ...patch }), '更新能力基準'); S.base = await ghSaveJson('data/baselines.json', pushHist, '記錄能力基準歷史'); toast('已更新'); }
    catch (e) { toast('更新失敗：' + e.message); return; }
  } else { store.set(LS_SET, { ...store.get(LS_SET, {}), ...patch }); store.set(LS_BASE, pushHist(store.get(LS_BASE, []))); S.base = store.get(LS_BASE, []); toast('已更新'); }
  renderAll();
}

/* ---------- 受傷風險提醒 ---------- */
function riskCard() {
  if (!S.acts.length || window.ACCT_STUDENT && false) return '';
  const t = todayStr(), daily = {};
  for (const a of S.acts) daily[a.date] = (daily[a.date] || 0) + tss(a);
  const sum = (from, n) => { let s = 0; for (let i = 0; i < n; i++) s += daily[addDays(from, -i)] || 0; return s; };
  const acute = sum(t, 7), chronic = sum(t, 28) / 4, out = [];
  if (chronic > 150 && acute / chronic > 1.5) out.push(`這 7 天訓練壓力 ${Math.round(acute)}，是前 4 週平均每週的 <b>${(acute / chronic).toFixed(1)} 倍</b>（超過 1.5 倍受傷風險會升高）。`);
  const runKm = (from, n) => S.acts.filter(a => a.sport === 'run' && a.date <= from && a.date > addDays(from, -n) && !badDistance(a)).reduce((s, a) => s + a.distance / 1000, 0);
  const wk = runKm(t, 7), prev = runKm(addDays(t, -7), 28) / 4;
  if (prev >= 10 && wk > prev * 1.3 && wk - prev >= 8) out.push(`這 7 天跑了 <b>${wk.toFixed(0)} km</b>，比前 4 週平均 ${prev.toFixed(0)} km 多 ${Math.round((wk / prev - 1) * 100)}%。跑量一週增加最好不要超過 10–20%。`);
  const W = [...(S.well || [])].filter(w => w.hrv != null).sort((a, b) => b.date.localeCompare(a.date));
  if (W.length >= 21) {
    const base = W.slice(3, 31).reduce((s, w) => s + w.hrv, 0) / Math.min(28, W.length - 3), last3 = W.slice(0, 3);
    if (last3.every(w => w.hrv < base * 0.92) && last3[0].date >= addDays(t, -1)) out.push(`HRV 已經連續 3 天低於平常（平常約 ${Math.round(base)} ms，最近 ${last3.map(w => w.hrv).join('、')}），身體可能還沒恢復。`);
  }
  const pain = Object.entries(feelAll()).filter(([id, f]) => f.f === 'pain' || f.f === 'sore').map(([id]) => S.acts.find(a => a.id === id)).filter(a => a && a.date >= addDays(t, -7));
  if (pain.length >= 2) out.push(`這週有 <b>${pain.length} 次</b>練完記錄「痠痛」或「不舒服」，同一個地方一直痛就先休息或找專業人員看看。`);
  if (!out.length) return '';
  return `<div class="card risk-card"><h2>⚠️ 受傷風險提醒</h2><ul>${out.map(x => `<li>${x}</li>`).join('')}</ul><p class="small muted" style="margin:6px 0 0">依訓練量和恢復數據的常見原則提醒，不是醫療判斷；身體不舒服請先休息，必要時就醫。</p></div>`;
}

/* ---------- Zwift 課表檔（.zwo） ---------- */
function zwoOf(p) {
  const w = p.wo; if (!w || p.sport !== 'bike' || w.z) return null;
  const pc = x => (x / 100).toFixed(2), on = ((+w.lo || 70) + (+w.hi || +w.lo || 70)) / 2, sets = Math.max(1, +w.sets || 1), mins = m => Math.round(m * 60);
  const x = s => String(s).replace(/[<>&"]/g, c => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' }[c]));
  let body = '';
  if (+w.wu) body += `    <Warmup Duration="${mins(w.wu)}" PowerLow="0.45" PowerHigh="0.72"/>\n`;
  if (sets > 1 && +w.rest) body += `    <IntervalsT Repeat="${sets}" OnDuration="${mins(w.work)}" OffDuration="${mins(w.rest)}" OnPower="${pc(on)}" OffPower="0.48"/>\n`;
  else for (let i = 0; i < sets; i++) body += `    <SteadyState Duration="${mins(w.work)}" Power="${pc(on)}"/>\n`;
  if (+w.cd) body += `    <Cooldown Duration="${mins(w.cd)}" PowerLow="0.65" PowerHigh="0.42"/>\n`;
  return `<?xml version="1.0" encoding="UTF-8"?>\n<workout_file>\n  <author>TRI LOG</author>\n  <name>${x(p.title)}</name>\n  <description>${x((p.note || '').slice(0, 500))}</description>\n  <sportType>bike</sportType>\n  <tags><tag name="TRI LOG"/></tags>\n  <workout>\n${body}  </workout>\n</workout_file>\n`;
}
function downloadText(name, text, type) { const u = URL.createObjectURL(new Blob([text], { type })), l = document.createElement('a'); l.href = u; l.download = name; document.body.appendChild(l); l.click(); l.remove(); setTimeout(() => URL.revokeObjectURL(u), 3000); }
function zwoButton(p) { return zwoOf(p) ? `<button class="btn ghost" id="zwoDl">⬇ Zwift 課表</button>` : ''; }
function wireZwo(p) {
  const b = $('#zwoDl'); if (!b) return;
  b.onclick = () => { downloadText(`${p.date}-${p.title.replace(/[\\/:*?"<>|\s]+/g, '_')}.zwo`, zwoOf(p), 'application/xml'); toast('已下載。放到「文件 › Zwift › Workouts › 你的 ID」資料夾，Zwift 的自訂課表就會出現'); };
}

/* ---------- 課表加到行事曆（.ics，Apple／Google 行事曆都能匯入） ---------- */
function icsOf(plans) {
  const z = n => String(n).padStart(2, '0'), stamp = new Date().toISOString().replace(/[-:]/g, '').slice(0, 15) + 'Z';
  const esc2 = s => String(s || '').replace(/\\/g, '\\\\').replace(/\n/g, '\\n').replace(/[,;]/g, m => '\\' + m);
  const ev = plans.filter(p => p.sport !== 'rest').map(p => {
    const d = p.date.replace(/-/g, '');
    let when;
    if (p.time) { const [h, m] = p.time.split(':').map(Number), mins = p.mins || 60, e = h * 60 + m + mins; when = `DTSTART;TZID=Asia/Taipei:${d}T${z(h)}${z(m)}00\r\nDTEND;TZID=Asia/Taipei:${e >= 1440 ? d : d}T${z(Math.min(23, Math.floor(e / 60)))}${z(e >= 1440 ? 59 : e % 60)}00`; }
    else { const n = addDays(p.date, 1).replace(/-/g, ''); when = `DTSTART;VALUE=DATE:${d}\r\nDTEND;VALUE=DATE:${n}`; }
    return `BEGIN:VEVENT\r\nUID:${p.id}@tri-log\r\nDTSTAMP:${stamp}\r\n${when}\r\nSUMMARY:${esc2((SPORTS[p.sport]?.short || '') + ' ' + p.title)}\r\nDESCRIPTION:${esc2(p.note || '')}\r\nEND:VEVENT`;
  });
  return `BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:-//TRI LOG//ZH-TW\r\nCALSCALE:GREGORIAN\r\nX-WR-CALNAME:TRI LOG 課表\r\n${ev.join('\r\n')}\r\nEND:VCALENDAR\r\n`;
}
function exportCalendar() {
  const t = todayStr(), plans = allPlan().filter(p => p.date >= t).sort((a, b) => a.date.localeCompare(b.date));
  if (!plans.length) return toast('之後還沒有課表');
  downloadText('TRI-LOG課表.ics', icsOf(plans), 'text/calendar');
  toast(`已下載 ${plans.length} 堂課。打開檔案就能加進 iPhone 或 Google 行事曆`);
}

/* ---------- App 設定與資料同步 ---------- */
function openAppSettings() {
  let th = 'dark'; try { th = localStorage.getItem(LS_THEME) || 'dark'; } catch {}
  const src = gKey() || gLinked() ? 'garmin' : fileSrc() ? 'file' : mode();
  openSheet(`<div class="grab"></div><h3>設定</h3>
    <div class="set-group"><div class="set-h">外觀</div><div class="seg3" id="thSeg">${[['light', '☀️ 淺色'], ['dark', '🌙 深色'], ['system', '📱 跟系統']].map(([k, n]) => `<button data-th="${k}" class="${th === k ? 'on' : ''}">${n}</button>`).join('')}</div></div>
    <div class="set-group"><div class="set-h">語言</div><div class="seg3 seg2" id="lnSeg" translate="no">${[['zh-Hant', '中文'], ['en', 'English']].map(([k, n]) => `<button data-ln="${k}" class="${(window.LANG || 'zh-Hant') === k ? 'on' : ''}">${n}</button>`).join('')}</div></div>
    ${window.ACCT_STUDENT || mode() === 'coach' ? '' : `<div class="set-group"><div class="set-h">運動項目</div>${sportsPicker()}<p class="small muted" style="margin:6px 0 0;line-height:1.6">能力基準、區間、分析和賽事選單只列你有勾的。手錶紀錄全部照常保存，也照常算進訓練量。</p></div>`}
    ${(() => { const M = window.TL_MEMBER; if (!M || window.ACCT_STUDENT) return ''; const st = M.state(), out = [];
      // 會員方案：只有測試環境、管理員，或之後正式啟用時才出現；現在一般使用者看不到
      if (M.visible() || st.preview) out.push(`<div class="set-group"><div class="set-h">會員方案</div><div class="src-row"><span class="src-ic" style="background:#bfff00;color:#000">★</span><div class="src-t"><b>${M.plan('athlete').name}${window.ACCT_COACH ? ' · ' + M.plan('coach').name : ''}</b><small>${M.legacy() ? '既有用戶：原本的功能全部保留' : '查看方案、額度與訂閱'}</small></div><button class="btn ghost" data-member-open="athlete">查看</button></div></div>`);
      if (st.isAdmin || st.sandbox) out.push(`<div class="set-group"><div class="set-h">管理員</div><div class="src-row"><span class="src-ic" style="background:#111;border:1px solid #444">⚙</span><div class="src-t"><b>會員管理後台</b><small>營運總覽、會員、方案、優惠碼、功能開關</small></div><a class="btn ghost" href="${st.sandbox ? 'sandbox/admin.html' : 'admin/'}">打開</a></div>
        <div class="src-row"><div class="src-t"><b>用某個方案預覽限制</b><small>只影響這個分頁，不會改任何人的方案</small></div><select id="mbPrev" class="mb-sel"><option value="">不預覽</option>${['athlete_free', 'athlete_pro'].map(k => `<option value="${k}" ${st.preview?.athlete === k ? 'selected' : ''}>${st.plans[k]?.name || k}</option>`).join('')}${['coach_free', 'coach_pro'].map(k => `<option value="c:${k}" ${st.preview?.coach === k ? 'selected' : ''}>${st.plans[k]?.name || k}</option>`).join('')}</select></div></div>`);
      return out.join(''); })()}
    <div class="set-group"><div class="set-h">資料同步</div>
      <div class="src-row"><span class="src-ic" style="background:#0a7ac4">G</span><div class="src-t"><b>Garmin</b><small>活動 · 睡眠 · HRV · Body Battery</small></div>${(window.ACCT_BETA ? gLinked() : gKey()) || mode() === 'owner' ? '<span class="src-on">● 已連結</span>' : '<button class="btn ghost" id="srcGarmin">連結</button>'}</div>
      <div class="src-row"><span class="src-ic" style="background:#111;border:1px solid #444">C</span><div class="src-t"><b>COROS</b><small>上傳手錶檔案（一鍵連結申請中）</small></div><button class="btn ghost" data-src-up>上傳</button></div>
      <div class="src-row"><span class="src-ic" style="background:#d40f2a">P</span><div class="src-t"><b>Polar</b><small>上傳手錶檔案（一鍵連結準備中）</small></div><button class="btn ghost" data-src-up>上傳</button></div>
      <div class="src-row"><span class="src-ic" style="background:#fff;color:#e33">♥</span><div class="src-t"><b>Apple Watch</b><small>用 HealthFit 匯出 FIT 再上傳</small></div><button class="btn ghost" data-src-up>上傳</button></div>
      <div class="src-row"><span class="src-ic" style="background:#2a6ae0">W</span><div class="src-t"><b>Suunto · Wahoo · Zwift · 其他</b><small>匯出 .fit 上傳</small></div><button class="btn ghost" data-src-up>上傳</button></div>
      <p class="small muted" style="margin:6px 0 0">目前資料來源：${src === 'garmin' ? 'Garmin 自動同步' : src === 'file' ? '上傳手錶檔案' : src === 'owner' ? '網站主人（GitHub 自動同步）' : '還沒設定'}</p></div>
    <div class="set-group"><div class="set-h">行事曆</div><div class="src-row"><span class="src-ic" style="background:#e74c3c">📅</span><div class="src-t"><b>課表加到行事曆</b><small>下載之後的課表，匯入 iPhone 或 Google 行事曆</small></div><button class="btn ghost" id="calDl">下載</button></div></div>
    <div class="set-group"><div class="set-h">訓練</div><div class="src-row"><span class="src-ic" style="background:var(--accent)">⚡</span><div class="src-t"><b>能力基準</b><small>${[doSport('bike') && `FTP ${cfg().ftp}W`, doSport('run') && `閾值配速 ${cfg().runThresholdPace}`, doSport('swim') && `CSS ${cfg().cssPer100m}`, `最大心率 ${cfg().maxHr}`].filter(Boolean).join(' · ')}</small></div><button class="btn ghost" id="setBase">修改</button></div></div>
    <div class="row-btns"><button class="btn ghost" data-close>關閉</button></div>`);
  $('#lnSeg').onclick = e => { const b = e.target.closest('[data-ln]'); if (!b || b.dataset.ln === window.LANG) return; window.setLang ? window.setLang(b.dataset.ln) : (localStorage.setItem('trilog.uiLang', b.dataset.ln), location.reload()); };
  $('#thSeg').onclick = e => { const b = e.target.closest('[data-th]'); if (!b) return; try { localStorage.setItem(LS_THEME, b.dataset.th); } catch {} applyTheme(); $('#thSeg').querySelectorAll('button').forEach(x => x.classList.toggle('on', x === b)); };
  document.querySelectorAll('[data-src-up]').forEach(b => b.onclick = () => openWatchPicker());
  $('#srcGarmin') && ($('#srcGarmin').onclick = () => window.ACCT_BETA && window.ACCT_GARMIN?.link ? (closeSheet(), window.ACCT_GARMIN.link()) : openSetup());
  $('#calDl').onclick = exportCalendar;
  $('#setBase').onclick = () => openSettings();
  bindSportsPicker();
  const mp = document.getElementById('mbPrev'); if (mp) mp.onchange = () => { const v = mp.value, cur = window.TL_MEMBER.state().preview || {}; const nx = !v ? null : v.startsWith('c:') ? { ...cur, coach: v.slice(2) } : { ...cur, athlete: v }; window.TL_MEMBER.setPreview(nx); renderAll(); toast(v ? '預覽中：只影響這個分頁' : '已取消預覽'); };
}
function addGear() {
  const rb = $('#refreshBtn'); if (!rb || $('#gearBtn')) return;
  const g = document.createElement('button'); g.className = 'icon-btn'; g.id = 'gearBtn'; g.setAttribute('aria-label', '設定'); g.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/></svg>'; g.style.marginRight = '8px';
  g.onclick = () => openAppSettings(); rb.before(g);
  const wrap = rb.parentElement; if (wrap && getComputedStyle(wrap).display !== 'flex') { wrap.style.display = 'flex'; wrap.style.alignItems = 'center'; }
}

/* ---------- 照片與 PDF 附件（存在這支手機；帳號版另外存一份在自己的帳號） ---------- */
const fdb = (mode2, fn) => new Promise(res => { try { const r = indexedDB.open('trilog-files', 1); r.onupgradeneeded = () => r.result.createObjectStore('f', { keyPath: 'id' }).createIndex('ref', 'ref'); r.onsuccess = () => { const tx = r.result.transaction('f', mode2), q = fn(tx.objectStore('f')); tx.oncomplete = () => res(q?.result); tx.onerror = () => res(null); }; r.onerror = () => res(null); } catch { res(null); } });
const filesOf = async ref => { if (window.ACCT_STUDENT && window.ACCT_FILES) return window.ACCT_FILES(ref); const l = (await fdb('readonly', st => st.index('ref').getAll(ref))) || []; return l.length || !window.ACCT_FILES ? l : window.ACCT_FILES(ref); };
async function shrinkImage(file) {
  const img = await createImageBitmap(file).catch(() => null); if (!img) return file;
  const s = Math.min(1, 1600 / Math.max(img.width, img.height)), cv = document.createElement('canvas'); cv.width = Math.round(img.width * s); cv.height = Math.round(img.height * s);
  cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height);
  return await new Promise(r => cv.toBlob(b => r(b || file), 'image/jpeg', .82));
}
function attachBox(ref) { return `<div class="att"><div class="att-h"><b>照片與 PDF</b>${!window.ACCT_STUDENT && mode() !== 'visitor' && mode() !== 'coach' ? `<label class="btn ghost att-add">＋ 附加<input type="file" id="attIn" accept="image/*,application/pdf" multiple hidden></label>` : ''}</div><div class="att-list" id="attList" data-ref="${esc(ref)}"><span class="small muted">讀取中…</span></div></div>`; }
async function renderAttach(ref) {
  const box = $('#attList'); if (!box) return;
  const fs = await filesOf(ref);
  box.innerHTML = fs.length ? fs.map(f => { const u = URL.createObjectURL(f.blob); return f.type.startsWith('image/') ? `<a href="${u}" target="_blank" class="att-img"><img src="${u}" alt=""></a>` : `<a href="${u}" target="_blank" class="att-pdf">📄 ${esc(f.name)}</a>`; }).join('') + (window.ACCT_STUDENT ? '' : fs.map(f => `<button class="att-del" data-fdel="${f.id}">刪除 ${esc(f.name.slice(0, 14))}</button>`).join('')) : '<span class="small muted">可以附上比賽照片、教練給的 PDF 課表、心率帶截圖。</span>';
  box.querySelectorAll('[data-fdel]').forEach(b => b.onclick = async () => { if (!b.dataset.sure) { b.dataset.sure = 1; b.textContent = '確定刪除？'; return; } await fdb('readwrite', st => st.delete(b.dataset.fdel)); window.ACCT_DEL_FILE?.(b.dataset.fdel); renderAttach(ref); });
  const inp = $('#attIn'); if (inp) inp.onchange = async e => {
    for (const f0 of [...e.target.files]) {
      const isImg = f0.type.startsWith('image/'), blob = isImg ? await shrinkImage(f0) : f0;
      if (blob.size > 8e6) { toast(`${f0.name} 太大（超過 8MB）`); continue; }
      const rec = { id: 'f' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), ref, name: f0.name, type: isImg ? 'image/jpeg' : f0.type || 'application/pdf', blob, at: new Date().toISOString() };
      await fdb('readwrite', st => st.put(rec)); window.ACCT_PUT_FILE?.(rec);
    }
    toast('已附加'); renderAttach(ref);
  };
}

/* ---------- 掛到原本的畫面上 ---------- */
document.addEventListener('click', e => {
  const b = e.target.closest('[data-base]'); if (b) { b.disabled = true; applyBaseline(b.dataset.base, b.dataset.v); }
});
window.addEventListener('load', () => setTimeout(() => { if (!window.ACCT_BETA) addGear(); }, 300)); // 帳號版：設定在下方「設定」分頁
