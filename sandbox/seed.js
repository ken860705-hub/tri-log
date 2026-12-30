/* ---------- 會員系統測試環境：假帳號、假資料庫（不連 Google、Firebase、Garmin） ----------
   這個頁面只在預覽網址（*.vercel.app）或本機開；在正式網址 tri.kangyuzt.com 一律不執行，
   免得測試資料寫到正式網站這個瀏覽器的資料裡。 */
(function () {
  'use strict';
  const H = location.hostname;
  const OK_HOST = H === 'localhost' || H === '127.0.0.1' || /\.vercel\.app$/.test(H) || window.__SB_TEST_HOST === H;
  if (!OK_HOST) {
    window.__SB_BLOCKED = true;
    document.addEventListener('DOMContentLoaded', () => { document.body.innerHTML = '<div style="font:16px/1.7 system-ui;padding:40px;max-width:520px;margin:auto"><h1 style="font-size:22px">測試環境不在正式網址開放</h1><p>會員系統的測試環境只在預覽網址開啟，避免測試資料影響正式網站。</p><p><a href="/">回到 trilog 首頁</a></p></div>'; });
    throw new Error('sandbox blocked on ' + H);
  }
  window.TL_SANDBOX = true;
  const DAY = 864e5, NOW = Date.now(), iso = t => new Date(t).toISOString();
  const today = new Date(NOW + 8 * 3600e3).toISOString().slice(0, 10), ym = today.slice(0, 7);
  const TS = ms => ({ __ts: ms });

  /* 示範數據：日期平移到「最後一筆＝昨天」 */
  const demo = window.__SB_DEMO;
  const last = demo.acts.reduce((m, a) => a.date > m ? a.date : m, '');
  const shift = Math.round((Date.parse(today) - DAY - Date.parse(last)) / DAY);
  const sh = d => { if (!d) return d; const t = new Date(Date.parse(d.slice(0, 10)) + shift * DAY).toISOString().slice(0, 10); return t + d.slice(10); };
  const acts = demo.acts.map(a => ({ ...a, date: sh(a.date), start: sh(a.start) })).filter(a => a.date < today);
  const well = demo.well.map(w => ({ ...w, date: sh(w.date) })).filter(w => w.date <= today);
  const plan = demo.plan.map(p => ({ ...p, date: sh(p.date) }));
  const actsJ = JSON.stringify(acts), wellJ = JSON.stringify(well), planJ = JSON.stringify(plan);
  const race = { name: 'Challenge Taiwan 226', date: '2027-04-24', goal: 'Sub-12', main: true, type: '226' };
  const set = (extra = {}) => JSON.stringify({ ftp: 184, weightKg: 62, cssPer100m: '1:55', runThresholdPace: '4:44', maxHr: 196, lthr: 176, races: [race], ...extra });

  /* 測試帳號：legacy＝會員方案推出前就註冊（判定時間 2026/12/1） */
  const ACC = {
    u_legacy: { name: '王小明', email: 'legacy@test.trilog', created: '2026-10-02', label: '既有用戶（有教練、已連 Garmin）', athlete: true },
    u_free: { name: '林小華', email: 'free@test.trilog', created: '2026-12-10', label: '免費選手（新註冊，教練是 PRO）', athlete: true },
    u_pro: { name: '陳小安', email: 'pro@test.trilog', created: '2026-12-15', label: 'PRO 選手', athlete: true },
    u_expired: { name: '周到期', email: 'expired@test.trilog', created: '2026-12-08', label: 'PRO 已到期（降級）', athlete: true },
    u_cfree: { name: '張教練', email: 'coachfree@test.trilog', created: '2026-12-12', label: '免費教練（3 位學生，已滿）', athlete: true },
    u_cpro: { name: '李教練', email: 'coachpro@test.trilog', created: '2026-12-05', label: 'PRO 教練（4 位學生）', athlete: true },
    u_dual: { name: '黃雙雙', email: 'dual@test.trilog', created: '2026-12-18', label: '雙身份（選手 PRO＋免費教練）', athlete: true },
    u_cover: { name: '吳老教練', email: 'coachold@test.trilog', created: '2026-09-15', label: '既有教練（5 位學生，超過免費上限）', athlete: true },
    u_new: { name: '新朋友', email: 'new@test.trilog', created: today, label: '全新註冊（沒有任何資料）', athlete: false, fresh: true },
    u_admin: { name: '管理員（測試）', email: 'admin@test.trilog', created: '2026-08-01', label: '管理員', athlete: true },
  };
  const STU = { s_1: '學生一', s_2: '學生二', s_3: '學生三', s_4: '學生四', s_5: '學生五', s_6: '學生六' };
  for (const [k, n] of Object.entries(STU)) ACC[k] = { name: n, email: k + '@test.trilog', created: '2026-11-0' + k.slice(2), label: '學生 ' + n, athlete: true, hidden: true };
  const LINKS = [['u_legacy', 'u_cpro'], ['u_free', 'u_cpro'], ['s_4', 'u_cpro'], ['s_5', 'u_cpro'], ['s_1', 'u_cfree'], ['s_2', 'u_cfree'], ['s_3', 'u_cfree'], ['s_6', 'u_dual'], ['s_1', 'u_cover'], ['s_2', 'u_cover'], ['s_3', 'u_cover'], ['s_4', 'u_cover'], ['s_5', 'u_cover']];

  function seed() {
    const db = {};
    for (const [uid, a] of Object.entries(ACC)) {
      if (a.fresh) continue;
      db[`users/${uid}`] = { name: a.name, data: { settings: set() } };
      db[`users/${uid}/private/keys`] = { garminOAuth: { access: 'sandbox', refresh: 'sandbox', exp: NOW + 365 * DAY, rexp: NOW + 365 * DAY, userId: 'SB_' + uid } };
      db[`users/${uid}/shared/garmin`] = { acts: actsJ, well: wellJ, syncedAt: iso(NOW - 2 * 3600e3) };
      db[`users/${uid}/shared/plan`] = { items: planJ };
      const coachOf = LINKS.filter(l => l[1] === uid).length;
      db[`members/${uid}`] = { name: a.name, email: a.email, createdAt: a.created + 'T09:00:00+08:00', firstSeenAt: TS(Date.parse(a.created) + 9 * 3600e3), lastSeenAt: TS(NOW - (uid.charCodeAt(2) % 9) * DAY - 3600e3), roles: { athlete: true, coach: coachOf > 0 }, garminLinked: true, source: uid === 'u_free' ? 'ref:COACHLI' : uid === 'u_pro' ? 'promo:TRI2027' : uid.startsWith('s_') ? 'invite' : 'direct', studentCount: coachOf };
    }
    for (const [s, c] of LINKS) db[`links/${s}_${c}`] = { student: s, coach: c, studentName: ACC[s].name, coachName: ACC[c].name, code: 'SANDBOX1', at: TS(NOW - 20 * DAY) };
    // 會員系統的設定：測試環境預設「已啟用、限制開啟」，才看得到效果；真的金流一律關閉
    db['meta/flags'] = { membership_enabled: true, billing_enabled: false, paywall_enabled: true, quota_enforcement_enabled: true, upgrade_prompt_enabled: true, trial_countdown_enabled: false, legacy_user_protection: true, maintenance_mode: false, usage_tracking_enabled: true, emergency_off: false, legacy_cutoff: '2026-12-01T00:00:00+08:00' };
    db['admins/u_admin'] = { note: '測試管理員' };
    const sub = (plan, cycle, start, end, status = 'active', amount = null) => ({ plan, status, cycle, startedAt: TS(start), endsAt: TS(end), provider: 'mock', test: true, amount, currency: 'TWD' });
    db['subscriptions/u_pro'] = { athlete: sub('athlete_pro', 'month', NOW - 10 * DAY, NOW + 20 * DAY, 'active', 119) };
    db['subscriptions/u_cpro'] = { coach: sub('coach_pro', 'year', NOW - 25 * DAY, NOW + 340 * DAY, 'active', 9900) };
    db['subscriptions/u_dual'] = { athlete: sub('athlete_pro', 'year', NOW - 12 * DAY, NOW + 353 * DAY, 'active', 1490) };
    db['subscriptions/u_expired'] = { athlete: sub('athlete_pro', 'month', NOW - 31 * DAY, NOW - DAY, 'expired', 149) };
    for (const [u, side, plan, st, amt, d] of [['u_pro', 'athlete', 'athlete_pro', 'active', 119, 10], ['u_cpro', 'coach', 'coach_pro', 'active', 9900, 25], ['u_dual', 'athlete', 'athlete_pro', 'active', 1490, 12], ['u_expired', 'athlete', 'athlete_pro', 'active', 149, 31], ['u_expired', 'athlete', 'athlete_pro', 'expired', null, 1]])
      db[`subscriptions/${u}/history/${(NOW - d * DAY).toString(36)}`] = { side, plan, status: st, amount: amt, provider: 'mock', test: true, note: '測試資料', at: TS(NOW - d * DAY) };
    db['memberPub/u_cpro'] = { coachPro: true };
    db['memberPub/u_dual'] = { coachPro: false };
    db['promos/TRI2027'] = { kind: 'percent', value: 20, plans: ['athlete_pro'], startsAt: '2026-12-01', endsAt: '2027-03-31', maxUses: 100, used: 3, active: true, note: '新年 8 折' };
    db['promos/COACHLI'] = { kind: 'free_days', value: 30, plans: ['athlete_pro'], maxUses: 50, used: 2, active: true, coachRef: 'u_cpro', note: '李教練合作邀請碼' };
    db['promos/OLD10'] = { kind: 'percent', value: 10, endsAt: '2026-11-30', maxUses: 10, used: 10, active: true, note: '已過期' };
    db['usage/u_free'] = { m: { [ym]: { line_import: 4, interval_analysis: 2 } } };
    db['usage/u_pro'] = { m: { [ym]: { line_import: 11, interval_analysis: 9 } } };
    // 功能使用統計（測試資料）：只有功能代碼、日期、使用者 ID
    const F = ['garmin_sync', 'line_import', 'plan_manual', 'interval_analysis', 'view_swim', 'view_run', 'view_bike', 'view_recovery', 'view_report', 'coach_invite', 'coach_view_student', 'plan_compare'];
    let r = 7; const rnd = () => (r = (r * 9301 + 49297) % 233280) / 233280;
    const users = Object.keys(ACC).filter(u => !ACC[u].fresh);
    for (let i = 0; i < 260; i++) { const t = NOW - Math.floor(rnd() * 30) * DAY - Math.floor(rnd() * 20) * 3600e3, u = users[Math.floor(rnd() * users.length)], f = F[Math.floor(rnd() * (rnd() < .5 ? 4 : F.length))]; db[`events/${u}_${t.toString(36)}${i}`] = { u, f, d: new Date(t + 8 * 3600e3).toISOString().slice(0, 10), t: TS(t) }; }
    db['audit/' + (NOW - 3 * DAY).toString(36)] = { by: 'u_admin', byName: '管理員（測試）', action: 'flags.update', target: 'meta/flags', summary: '測試環境開啟會員限制', at: TS(NOW - 3 * DAY) };
    return db;
  }

  /* 資料庫：示範種子＋這個瀏覽器的修改（sb.overlay），可以按「重設測試資料」回到初始 */
  const BASE = seed();
  let OV = {}; try { OV = JSON.parse(localStorage.getItem('sb.overlay') || '{}'); } catch { OV = {}; }
  const save = () => { try { localStorage.setItem('sb.overlay', JSON.stringify(OV)); } catch (e) { console.warn('sandbox save', e); } };
  window.__SB_DB = {
    get: p => (p in OV ? (OV[p] === null ? undefined : OV[p]) : BASE[p]),
    set: (p, v) => { OV[p] = v; save(); },
    del: p => { OV[p] = null; save(); },
    keys: () => [...new Set([...Object.keys(BASE), ...Object.keys(OV)])].filter(k => (k in OV ? OV[k] !== null : true)),
  };
  window.__SB_ACCOUNTS = ACC;

  /* 目前登入的測試帳號 */
  const cur = localStorage.getItem('sb.user') || 'u_legacy', a = ACC[cur] || ACC.u_legacy;
  window.__SB_USER = localStorage.getItem('sb.signedOut') ? null : { uid: cur, displayName: a.name, email: a.email, photoURL: '', metadata: { creationTime: new Date(a.created + 'T09:00:00+08:00').toUTCString() }, getIdToken: async () => 'sandbox' };
  window.__SB_OFFLINE = localStorage.getItem('sb.offline') === '1';
  function switchTo(uid) {
    // 換帳號：清掉這個預覽網址上 trilog 的本機資料（只在測試網址，正式網址不會執行到這裡），再重新載入
    for (const k of Object.keys(localStorage)) if (k.startsWith('trilog.')) localStorage.removeItem(k);
    try { sessionStorage.clear(); indexedDB.deleteDatabase('trilog-an'); } catch {}
    localStorage.setItem('sb.user', uid); localStorage.removeItem('sb.signedOut'); location.reload();
  }
  window.__SB_SWITCH = switchTo;
  window.__SB_PICK = () => switchTo(cur);
  window.__SB_SIGNOUT = () => { localStorage.setItem('sb.signedOut', '1'); };
  window.__SB_RESET = () => { localStorage.removeItem('sb.overlay'); switchTo(cur); };

  /* Garmin 轉送站和 Garmin 網站：測試環境一律回假的結果，不連出去 */
  const realFetch = window.fetch.bind(window);
  window.fetch = async (u, o) => {
    const url = String(u?.url || u);
    if (/workers\.dev/.test(url)) {
      const J = (b, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { 'Content-Type': 'application/json' } });
      if (/\/garmin\/data/.test(url)) return J({ rows: [], files: [], more: false });
      if (/\/gapi\/.*user\/id/.test(url)) return J({ userId: 'SB' });
      if (/\/gapi\/.*permissions/.test(url)) return J(['ACTIVITY_EXPORT', 'HEALTH_EXPORT', 'WORKOUT_IMPORT']);
      if (/\/garmin\/backfill/.test(url)) return J({ ok: true, status: {} });
      if (/\/oauth\/garmin\/client/.test(url)) return J({ client_id: 'sandbox' });
      return J({ error: 'sandbox' }, 404);
    }
    if (/connect\.garmin\.com|garmin\.com\/oauth|googleapis\.com|firebaseio|identitytoolkit/.test(url)) return new Response('', { status: 204 });
    return realFetch(u, o);
  };

  /* 上方的測試列：切換帳號、模擬會員服務離線、重設資料、打開管理後台 */
  document.addEventListener('DOMContentLoaded', () => {
    const bar = document.createElement('div'); bar.className = 'sb-bar'; bar.setAttribute('translate', 'no');
    const opts = Object.entries(ACC).filter(([, v]) => !v.hidden).map(([k, v]) => `<option value="${k}" ${k === cur ? 'selected' : ''}>${v.name}｜${v.label}</option>`).join('') + `<optgroup label="學生帳號">${Object.entries(ACC).filter(([, v]) => v.hidden).map(([k, v]) => `<option value="${k}" ${k === cur ? 'selected' : ''}>${v.name}</option>`).join('')}</optgroup>`;
    bar.innerHTML = `<b>測試環境</b><select id="sbUser" aria-label="測試帳號">${opts}</select><label><input type="checkbox" id="sbOff" ${window.__SB_OFFLINE ? 'checked' : ''}>會員服務離線</label>${/admin\.html$/.test(location.pathname) ? '<a href="sandbox/">回到 App</a>' : '<a href="sandbox/admin.html">管理後台</a>'}<button type="button" id="sbReset">重設測試資料</button>`;
    document.body.prepend(bar); document.body.classList.add('sb-on');
    bar.querySelector('#sbUser').onchange = e => switchTo(e.target.value);
    bar.querySelector('#sbOff').onchange = e => { e.target.checked ? localStorage.setItem('sb.offline', '1') : localStorage.removeItem('sb.offline'); location.reload(); };
    bar.querySelector('#sbReset').onclick = () => { if (confirm('把測試資料恢復成初始狀態？（只影響這個瀏覽器的測試環境）')) window.__SB_RESET(); };
    // 不連真的 Garmin
    const t = setInterval(() => { if (window.ACCT_GARMIN) { window.ACCT_GARMIN.link = () => window.toast?.('測試環境不會連到真的 Garmin'); clearInterval(t); } }, 300);
  });
})();
