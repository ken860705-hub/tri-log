/* ---------- trilog 會員管理後台（只限最高管理員） ----------
   權限：畫面會先檢查 admins/{我的 uid}，但真正擋人的是 Firestore 安全規則（非管理員讀不到任何後台資料）。
   隱私：後台只讀會員的「基本資料與方案」（members、subscriptions…），讀不到也不會讀任何人的訓練紀錄、健康數據、備註或 Garmin 授權。
   每一個修改都寫一筆管理員異動紀錄（audit）。 */
import { initializeApp } from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js';
import { getAuth, onAuthStateChanged, GoogleAuthProvider, signInWithPopup, signOut } from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js';
import { getFirestore, doc, getDoc, setDoc, collection, getDocs, serverTimestamp } from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js';

const app = initializeApp({ apiKey: 'AIzaSyDeNqigdkMaZOEEYdrpjVPpbNGPcIsw2Yc', authDomain: 'tri-log-app.firebaseapp.com', projectId: 'tri-log-app', storageBucket: 'tri-log-app.firebasestorage.app', messagingSenderId: '979190328453', appId: '1:979190328453:web:44536509cf478016da4dec' });
const auth = getAuth(app), db = getFirestore(app), M = window.TL_MEMBER;
const $ = s => document.querySelector(s), $$ = s => [...document.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const ref = (...p) => doc(db, ...p);
const DAY = 864e5, NOW = () => Date.now();
const ms = v => v == null ? null : typeof v === 'number' ? v : typeof v === 'string' ? Date.parse(v) : v.toMillis ? v.toMillis() : v.seconds ? v.seconds * 1000 : null;
const tw0 = (t = NOW()) => { const d = new Date(t + 8 * 3600e3); d.setUTCHours(0, 0, 0, 0); return d.getTime() - 8 * 3600e3; }; // 台灣時間今天 0 點
const fmt = v => { const t = ms(v); if (!t) return '—'; const d = new Date(t + 8 * 3600e3); return `${d.getUTCFullYear()}/${d.getUTCMonth() + 1}/${d.getUTCDate()}`; };
const fmtT = v => { const t = ms(v); if (!t) return '—'; const d = new Date(t + 8 * 3600e3); return `${fmt(t)} ${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')}`; };
const pct = (a, b) => b ? `${Math.round(a / b * 1000) / 10}%` : '—';
const money = n => `NT$${Math.round(n).toLocaleString()}`;
const toast = m => { const t = $('#toast'); t.textContent = m; t.classList.add('show'); clearTimeout(t._h); t._h = setTimeout(() => t.classList.remove('show'), 2600); };

let me = null, tab = 'overview', q = '', sel = null;
const D = { members: [], subs: {}, ents: {}, usage: {}, flags: {}, plans: {}, promos: [], events: [], audit: [], err: {} };
const TABS = [['overview', '營運總覽'], ['members', '會員管理'], ['plans', '方案管理'], ['promos', '優惠碼與合作'], ['usage', '功能使用分析'], ['flags', '功能開關'], ['audit', '異動紀錄']];

async function list(name) { try { return (await getDocs(collection(db, name))).docs.map(d => ({ id: d.id, ...d.data() })); } catch (e) { D.err[name] = e.code || e.message; return []; } }
async function one(...p) { try { const s = await getDoc(ref(...p)); return s.exists() ? s.data() : null; } catch (e) { D.err[p.join('/')] = e.code || e.message; return null; } }
async function loadAll() {
  D.err = {};
  const [members, subs, ents, usage, promos, events, audit, flags, plans] = await Promise.all([list('members'), list('subscriptions'), list('entitlements'), list('usage'), list('promos'), list('events'), list('audit'), one('meta', 'flags'), one('meta', 'plans')]); // 不讀教練與學生的關聯、也不讀任何訓練資料
  Object.assign(D, { members, promos, events, audit: audit.sort((a, b) => (ms(b.at) || 0) - (ms(a.at) || 0)), flags: { ...M.FLAGS_DEFAULT, ...(flags || {}) }, planOv: plans?.plans || {}, plans: M.mergePlans(plans?.plans || {}) });
  D.subs = Object.fromEntries(subs.map(x => [x.id, x])); D.ents = Object.fromEntries(ents.map(x => [x.id, x])); D.usage = Object.fromEntries(usage.map(x => [x.id, x]));
}
async function audit(action, target, summary, extra = {}) {
  await setDoc(ref('audit', `${NOW().toString(36)}_${Math.random().toString(36).slice(2, 6)}`), { by: me.uid, byName: me.displayName || '', action, target, summary, ...extra, at: serverTimestamp() });
}

/* ---------- 計算 ---------- */
const legacyOf = m => { const e = D.ents[m.id]; if (!D.flags.legacy_user_protection) return !!e?.legacy; if (e?.legacyRevoked) return false; if (e?.legacy) return true; const cut = ms(D.flags.legacy_cutoff); if (!cut) return true; const c = ms(m.createdAt) ?? ms(m.firstSeenAt); return c == null ? true : c < cut; };
const planOf = (uid, side) => { const s = D.subs[uid]?.[side]; return M.subActive(s) && D.plans[s.plan] ? { plan: D.plans[s.plan], sub: s } : { plan: D.plans[M.FREE_PLAN[side]], sub: s || null }; };
const paidSub = s => M.subActive(s) && s.status !== 'gifted' && (+s.amount || +D.plans[s.plan]?.price?.[s.cycle || 'month'] || 0) > 0;
const monthly = s => { const amt = +s.amount || +D.plans[s.plan]?.price?.[s.cycle || 'month'] || 0; return s.cycle === 'year' ? amt / 12 : amt; };
function stats() {
  const t = NOW(), mem = D.members, seen = m => ms(m.lastSeenAt) || 0, first = m => ms(m.firstSeenAt) || ms(m.createdAt) || 0;
  const subs = Object.entries(D.subs).flatMap(([u, s]) => ['athlete', 'coach'].filter(k => s[k]).map(k => ({ u, side: k, ...s[k] })));
  const paid = subs.filter(paidSub), paidUsers = new Set(paid.map(s => s.u));
  const ended30 = subs.filter(s => ['canceled', 'expired'].includes(s.status) && (ms(s.canceledAt) || ms(s.endsAt) || 0) > t - 30 * DAY && !M.subActive(s));
  const old = mem.filter(m => first(m) && first(m) < t - 30 * DAY);
  return {
    total: mem.length, dau: mem.filter(m => seen(m) >= tw0(t)).length, wau: mem.filter(m => seen(m) > t - 7 * DAY).length, mau: mem.filter(m => seen(m) > t - 30 * DAY).length,
    new30: mem.filter(m => first(m) > t - 30 * DAY).length, athletes: mem.filter(m => m.roles?.athlete).length, coaches: mem.filter(m => m.roles?.coach).length,
    garmin: mem.filter(m => m.garminLinked).length, paid: paidUsers.size, conv: pct(paidUsers.size, mem.length), mrr: paid.reduce((x, s) => x + monthly(s), 0),
    churn: pct(ended30.length, paid.length + ended30.length), retention: pct(old.filter(m => seen(m) > t - 30 * DAY).length, old.length), test: subs.some(s => s.test), legacy: mem.filter(legacyOf).length,
  };
}

/* ---------- 畫面 ---------- */
const tile = (k, v, h = '') => `<div class="tile"><div class="k">${k}</div><div class="v">${v}</div>${h ? `<div class="h muted">${h}</div>` : ''}</div>`;
function vOverview() {
  const s = stats(), errs = Object.keys(D.err);
  return `${errs.length ? `<div class="banner">有 ${errs.length} 項資料讀不到（${esc(errs.join('、'))}），數字可能不完整。</div>` : ''}
    ${!D.flags.billing_enabled ? `<div class="note">金流尚未啟用。${s.test ? '付費相關的數字全部來自<b>測試訂閱</b>，不是真的收入。' : '目前沒有任何付費訂閱。'}</div>` : ''}
    <h2 class="sh">使用者</h2><div class="tiles">${tile('總註冊人數', s.total)}${tile('今天活躍 DAU', s.dau)}${tile('近 7 日活躍', s.wau)}${tile('每月活躍 MAU', s.mau)}${tile('近 30 天新增', s.new30)}${tile('既有用戶保護', s.legacy, '原本功能全部保留')}</div>
    <h2 class="sh">身份與連結</h2><div class="tiles">${tile('選手', s.athletes)}${tile('教練', s.coaches)}${tile('已連結 Garmin', s.garmin, pct(s.garmin, s.total))}</div>
    <h2 class="sh">營收</h2><div class="tiles">${tile('付費會員', s.paid)}${tile('免費轉付費', s.conv)}${tile('月經常性收入 MRR', money(s.mrr), '年繳換算成每月')}${tile('近 30 天取消率', s.churn)}${tile('30 天留存率', s.retention, '註冊滿 30 天、近 30 天有回來')}</div>
    <p class="small muted">活躍＝最近一次打開網站的時間（members.lastSeenAt）。這些數字只用會員基本資料計算，不讀任何訓練紀錄。</p>`;
}
function vMembers() {
  const ql = q.toLowerCase(), rows = D.members.filter(m => !ql || [m.name, m.email, m.id].some(x => String(x || '').toLowerCase().includes(ql))).sort((a, b) => (ms(b.lastSeenAt) || 0) - (ms(a.lastSeenAt) || 0));
  if (sel) return vMember(D.members.find(m => m.id === sel));
  return `<div class="ad-search"><input id="adQ" placeholder="搜尋姓名、Email 或 ID" value="${esc(q)}"></div>
    <div class="ad-list">${rows.map(m => { const a = planOf(m.id, 'athlete'), c = planOf(m.id, 'coach'); return `<button class="ad-row" data-mem="${esc(m.id)}"><div><b>${esc(m.name || '（沒有名字）')}</b><small>${esc(m.email || m.id)}</small></div><div class="ad-tags">${legacyOf(m) ? '<span class="tag lg">既有</span>' : ''}<span class="tag${a.plan.id !== 'athlete_free' ? ' pro' : ''}">${a.plan.name.replace('ATHLETE ', '選手 ')}</span>${m.roles?.coach ? `<span class="tag${c.plan.id !== 'coach_free' ? ' pro' : ''}">${c.plan.name.replace('COACH ', '教練 ')}</span>` : ''}</div><small class="muted">最近 ${fmt(m.lastSeenAt)}</small></button>`; }).join('') || '<div class="empty">找不到會員</div>'}</div>`;
}
function vMember(m) {
  if (!m) { sel = null; return vMembers(); }
  const u = D.usage[m.id]?.m?.[M.ym()] || {}, hist = D.audit.filter(a => a.target === m.id || a.target === `subscriptions/${m.id}`);
  const side = s => { const { plan, sub } = planOf(m.id, s); return `<div class="ad-side"><div><small class="muted">${s === 'athlete' ? '選手方案' : '教練方案'}</small><b>${plan.name}</b><small>${sub ? `${{ free: '免費', trialing: '試用中', active: '使用中', past_due: '付款失敗', canceled: '已取消', expired: '已到期', gifted: '贈送' }[sub.status] || sub.status} · 到期 ${fmt(sub.endsAt)}${sub.test ? ' · 測試' : ''}` : '沒有訂閱'}</small></div>
      <div class="row-btns"><input type="number" min="1" value="30" class="ad-days" data-days="${s}" aria-label="天數"><button class="btn" data-gift="${s}">贈送 PRO</button>${sub && M.subActive(sub) ? `<button class="btn ghost" data-extend="${s}">延長</button>` : ''}${sub?.status === 'gifted' ? `<button class="btn ghost" data-ungift="${s}">取消贈送</button>` : ''}</div></div>`; };
  return `<button class="btn ghost" id="adBack">← 會員列表</button>
    <div class="card"><h2>${esc(m.name || '（沒有名字）')}</h2><div class="ad-kv">
      <div>Email<b>${esc(m.email || '—')}</b></div><div>ID<b>${esc(m.id)}</b></div><div>註冊日期<b>${fmt(m.createdAt || m.firstSeenAt)}</b></div><div>最近登入<b>${fmtT(m.lastSeenAt)}</b></div>
      <div>會員來源<b>${esc(m.source || '—')}</b></div><div>身份<b>${m.roles?.athlete ? '選手' : ''}${m.roles?.coach ? '・教練' : ''}${m.studentCount ? `（${m.studentCount} 位學生）` : ''}</b></div><div>Garmin<b>${m.garminLinked ? '已連結' : '未連結'}</b></div>
      <div>既有用戶保護<b>${legacyOf(m) ? '保護中' : '沒有'}${D.ents[m.id]?.legacyRevoked ? '（管理員已取消）' : D.ents[m.id]?.legacy ? '（管理員設定）' : ''}</b></div></div>
      <div class="row-btns"><button class="btn ghost" data-legacy="${legacyOf(m) ? 'off' : 'on'}">${legacyOf(m) ? '取消既有用戶保護' : '設為既有用戶保護'}</button></div></div>
    <div class="card"><h2>方案</h2>${side('athlete')}${m.roles?.coach ? side('coach') : ''}</div>
    <div class="card"><h2>本月功能使用次數</h2>${Object.keys(u).length ? `<div class="ad-kv">${Object.entries(u).map(([k, v]) => `<div>${esc(M.FEAT[k]?.zh || k)}<b>${v}</b></div>`).join('')}</div>` : '<p class="small muted">這個月沒有記錄</p>'}</div>
    <div class="card"><h2>會員異動紀錄</h2><div id="adHist"><p class="small muted">讀取中…</p></div>${hist.length ? `<h2 class="sh">管理員操作</h2>${hist.map(a => `<div class="ad-log"><b>${esc(a.summary || a.action)}</b><small>${fmtT(a.at)} · ${esc(a.byName || a.by)}</small></div>`).join('')}` : ''}</div>
    <p class="small muted">後台看不到這位會員的訓練紀錄、健康數據、備註或 Garmin 授權。</p>`;
}
function vPlans() {
  const order = Object.values(D.plans).sort((a, b) => (a.reserved ? 1 : 0) - (b.reserved ? 1 : 0) || a.side.localeCompare(b.side) || (a.order || 0) - (b.order || 0));
  return `<p class="small muted">修改後存到 meta/plans，全站的價格、功能、次數與人數上限都從這裡讀；不用改程式。空白的上限＝不限。</p>${order.map(p => {
    const feats = M.FEATURES.filter(f => f.side === p.side), lims = Object.entries(M.LIMITS).filter(([, L]) => (M.FEAT[L.feature]?.side || 'athlete') === p.side);
    return `<details class="card ad-plan" ${p.reserved ? '' : 'open'}><summary><b>${esc(p.name)}</b> <small class="muted">${esc(p.zh || '')}${p.reserved ? ' · 預留' : ''}${p.enabled === false ? ' · 停用' : ''}${D.planOv[p.id] ? ' · 已修改' : ''}</small></summary>
      <form data-plan="${p.id}" class="ad-form">
        <label>名稱<input name="name" value="${esc(p.name)}"></label><label>中文名稱<input name="zh" value="${esc(p.zh || '')}"></label>
        <label>月費（NT$）<input name="month" type="number" min="0" value="${p.price?.month ?? ''}"></label><label>年費（NT$）<input name="year" type="number" min="0" value="${p.price?.year ?? ''}"></label>
        <label>免費試用天數<input name="trialDays" type="number" min="0" value="${p.trialDays || 0}"></label><label class="chk"><input type="checkbox" name="enabled" ${p.enabled !== false ? 'checked' : ''}>啟用這個方案</label>
        <div class="full ad-sub">使用次數與人數上限</div>${lims.map(([k, L]) => `<label>${L.zh}（${L.unit}）<input name="lim_${k}" type="number" min="0" placeholder="不限" value="${p.limits?.[k] ?? ''}"></label>`).join('')}
        <div class="full ad-sub">功能權限</div><div class="full ad-feats">${feats.map(f => `<label class="chk"><input type="checkbox" name="f_${f.id}" ${p.features.includes(f.id) ? 'checked' : ''}>${esc(f.zh)}${f.status === 'future' ? ' <small class="muted">未來</small>' : f.status === 'partial' ? ' <small class="muted">基本版</small>' : ''}</label>`).join('')}</div>
        <div class="full row-btns"><button class="btn" type="submit">儲存 ${esc(p.name)}</button></div></form></details>`; }).join('')}`;
}
function vPromos() {
  const stat = c => { const via = D.members.filter(m => m.source === `promo:${c}` || m.source === `ref:${c}`); return { su: via.length, paid: via.filter(m => ['athlete', 'coach'].some(s => paidSub(D.subs[m.id]?.[s]))).length }; };
  const kind = p => p.kind === 'percent' ? `${p.value}% 折扣` : p.kind === 'fixed' ? `折抵 NT$${p.value}` : `送 ${p.value} 天`;
  return `<div class="card"><h2>建立優惠碼</h2><form id="promoForm" class="ad-form">
      <label>代碼<input name="code" required placeholder="例：TRI2027" autocapitalize="characters"></label>
      <label>類型<select name="kind"><option value="percent">百分比折扣</option><option value="fixed">固定金額折扣</option><option value="free_days">免費贈送天數</option></select></label>
      <label>數值<input name="value" type="number" min="0" required placeholder="20"></label><label>使用次數上限<input name="maxUses" type="number" min="1" placeholder="不限"></label>
      <label>開始日期<input name="startsAt" type="date"></label><label>到期日期<input name="endsAt" type="date"></label>
      <div class="full ad-sub">適用方案（都不勾＝全部付費方案）</div><div class="full ad-feats">${Object.values(D.plans).filter(p => !p.reserved && (p.price?.month || 0) > 0).map(p => `<label class="chk"><input type="checkbox" name="p_${p.id}">${esc(p.name)}</label>`).join('')}<label class="chk"><input type="checkbox" name="cy_month">只限月繳</label><label class="chk"><input type="checkbox" name="cy_year">只限年繳</label></div>
      <label>教練合作邀請碼（教練 ID，選填）<input name="coachRef" placeholder="這個碼註冊的人算在這位教練"></label><label>備註<input name="note"></label>
      <div class="full row-btns"><button class="btn" type="submit">建立</button></div></form></div>
    <div class="card"><h2>優惠碼 <small>${D.promos.length} 個</small></h2><div class="ad-tbl"><table class="tight"><tr><th>代碼</th><th>內容</th><th>期限</th><th>使用</th><th>註冊</th><th>轉付費</th><th></th></tr>${D.promos.map(p => { const s = stat(p.id), ex = p.endsAt && ms(p.endsAt) < NOW(); return `<tr class="${p.active === false || ex ? 'off' : ''}"><td><b>${esc(p.id)}</b>${p.coachRef ? '<br><small class="muted">教練合作</small>' : ''}</td><td>${kind(p)}${p.plans?.length ? `<br><small class="muted">${p.plans.map(x => D.plans[x]?.name || x).join('、')}</small>` : ''}</td><td>${p.startsAt ? fmt(p.startsAt) : '—'} ～ ${p.endsAt ? fmt(p.endsAt) : '不限'}${ex ? '<br><small class="muted">已過期</small>' : ''}</td><td>${p.used || 0}${p.maxUses ? ` / ${p.maxUses}` : ''}</td><td>${s.su}</td><td>${s.su ? `${s.paid}（${pct(s.paid, s.su)}）` : '—'}</td><td><button class="btn ghost sm" data-promo-toggle="${esc(p.id)}">${p.active === false ? '啟用' : '停用'}</button></td></tr>`; }).join('')}</table></div>
    <p class="small muted">註冊＝會員來源是這個碼（promo: 或 ref:）。目前沒有開放付款，優惠碼只會在測試付款中套用。</p></div>`;
}
const FOCUS = [['garmin_sync', 'Garmin 同步'], ['line_import', 'LINE 課表匯入'], ['plan_manual', '手動排課'], ['interval_analysis', '間歇分析'], ['view_swim', '游泳分析'], ['view_run', '跑步分析'], ['view_bike', '自行車分析'], ['view_recovery', '恢復數據'], ['view_report', '週報與月報'], ['coach_invite', '教練邀請'], ['coach_view_student', '學生管理'], ['plan_compare', '課表比對']];
function vUsage() {
  const t = NOW(), ev = D.events.map(e => ({ ...e, t: ms(e.t) || Date.parse(e.d) }));
  const rows = FOCUS.map(([f, n]) => {
    const e = ev.filter(x => x.f === f), users = new Set(e.map(x => x.u)), days = {}; e.forEach(x => { (days[x.u] ||= new Set()).add(x.d); });
    const back = Object.values(days).filter(s => s.size >= 2).length, last = Math.max(0, ...e.map(x => x.t));
    const d30 = [...Array(30)].map((_, i) => e.filter(x => x.t > t - (30 - i) * DAY && x.t <= t - (29 - i) * DAY).length), mx = Math.max(1, ...d30);
    return `<tr><td><b>${n}</b></td><td>${users.size}</td><td>${e.length}</td><td>${users.size ? (e.length / users.size).toFixed(1) : '—'}</td><td>${last ? fmt(last) : '—'}</td><td>${e.filter(x => x.t > t - 7 * DAY).length}</td><td>${e.filter(x => x.t > t - 30 * DAY).length}</td><td>${pct(back, users.size)}</td><td><span class="spark">${d30.map(v => `<i style="height:${Math.round(v / mx * 100)}%"></i>`).join('')}</span></td></tr>`;
  }).join('');
  return `${!D.flags.usage_tracking_enabled ? '<div class="note">功能使用統計目前<b>關閉</b>（正式環境預設關閉，確認隱私說明後才開）。下面是已經記錄的資料。</div>' : ''}
    <div class="card"><h2>功能使用 <small>近 30 天</small></h2><div class="ad-tbl"><table class="tight"><tr><th>功能</th><th>使用人數</th><th>次數</th><th>每人</th><th>最近</th><th>7 日</th><th>30 日</th><th>回訪率</th><th>30 日趨勢</th></tr>${rows}</table></div>
    <p class="small muted">每筆紀錄只有：使用者 ID、功能代碼、日期。不記錄任何訓練內容、健康數據、私人備註、Garmin Token 或登入憑證。回訪率＝在 2 天以上用過這個功能的人。</p></div>`;
}
const FLAG_TXT = { membership_enabled: ['會員系統總開關', '關閉＝和更新前完全一樣'], billing_enabled: ['金流（真的扣款）', '本次不啟用'], paywall_enabled: ['付費牆', '鎖住 PRO 功能'], quota_enforcement_enabled: ['使用次數與人數上限', ''], upgrade_prompt_enabled: ['升級提示', ''], trial_countdown_enabled: ['試用倒數', ''], legacy_user_protection: ['既有用戶保護', '建議永遠開啟'], maintenance_mode: ['會員服務維護中', '會員畫面暫停，原本功能照常'], usage_tracking_enabled: ['功能使用統計', '確認隱私說明後才開'], emergency_off: ['緊急關閉所有會員限制', '開啟＝立刻回到原本體驗，不用重新部署'] };
function vFlags() {
  const f = D.flags, cut = ms(f.legacy_cutoff), local = cut ? new Date(cut + 8 * 3600e3).toISOString().slice(0, 16) : '';
  return `<div class="card ad-emer"><h2>緊急總開關</h2><p class="small muted" style="margin:0 0 10px">${f.emergency_off ? '<b style="color:var(--warn)">目前已緊急關閉</b>：所有會員限制都不生效，所有人回到原本體驗。' : '按下後所有會員限制立刻失效，所有人回到原本體驗（不用重新部署）。'}</p><button class="btn ${f.emergency_off ? '' : 'danger'}" id="adEmer">${f.emergency_off ? '解除緊急關閉' : '緊急關閉所有會員限制'}</button></div>
    <form class="card ad-form" id="flagForm"><h2 class="full">功能開關 <small>存在 meta/flags</small></h2>${Object.keys(M.FLAGS_DEFAULT).filter(k => !['legacy_cutoff', 'emergency_off'].includes(k)).map(k => `<label class="chk full"><input type="checkbox" name="${k}" ${f[k] ? 'checked' : ''} ${k === 'billing_enabled' ? 'disabled' : ''}><span><b>${FLAG_TXT[k]?.[0] || k}</b> <small class="muted">${k}${FLAG_TXT[k]?.[1] ? ' · ' + FLAG_TXT[k][1] : ''}</small></span></label>`).join('')}
      <label class="full">既有用戶判定時間（這個時間以前註冊的人保留原本所有功能；留空＝所有人）<input type="datetime-local" name="legacy_cutoff" value="${local}"></label>
      <p class="small muted full">金流開關本次鎖定，不能開啟。正式環境現在全部關閉，所有人的使用體驗和更新前一樣。</p>
      <div class="full row-btns"><button class="btn" type="submit">儲存開關</button></div></form>`;
}
function vAudit() { return `<div class="card"><h2>管理員異動紀錄 <small>${D.audit.length} 筆</small></h2>${D.audit.map(a => `<div class="ad-log"><b>${esc(a.summary || a.action)}</b><small>${fmtT(a.at)} · ${esc(a.byName || a.by)} · ${esc(a.target || '')}</small></div>`).join('') || '<p class="small muted">還沒有紀錄</p>'}</div>`; }

function render() {
  $('#adNav').innerHTML = TABS.map(([k, n]) => `<button data-tab="${k}" class="${tab === k ? 'on' : ''}">${n}</button>`).join('');
  $('#adMain').innerHTML = ({ overview: vOverview, members: vMembers, plans: vPlans, promos: vPromos, usage: vUsage, flags: vFlags, audit: vAudit })[tab]();
  bind();
}
function bind() {
  $$('#adNav [data-tab]').forEach(b => b.onclick = () => { tab = b.dataset.tab; sel = null; render(); window.scrollTo(0, 0); });
  const qi = $('#adQ'); if (qi) qi.oninput = () => { q = qi.value; const pos = qi.selectionStart; render(); const n = $('#adQ'); n.focus(); n.setSelectionRange(pos, pos); };
  $$('[data-mem]').forEach(b => b.onclick = () => { sel = b.dataset.mem; render(); loadHist(sel); });
  $('#adBack') && ($('#adBack').onclick = () => { sel = null; render(); });
  const gift = async (s, kind) => {
    const uid = sel, days = Math.max(1, +$(`[data-days="${s}"]`).value || 30), cur = D.subs[uid]?.[s], t = NOW(), plan = s === 'athlete' ? 'athlete_pro' : 'coach_pro';
    let nx, sum;
    if (kind === 'gift') { nx = { plan, status: 'gifted', cycle: null, startedAt: t, endsAt: t + days * DAY, provider: 'gift', grantedBy: me.uid, amount: 0 }; sum = `贈送 ${D.plans[plan].name} ${days} 天`; }
    else if (kind === 'extend') { nx = { ...cur, endsAt: Math.max(ms(cur.endsAt) || t, t) + days * DAY }; sum = `延長 ${D.plans[cur.plan]?.name || cur.plan} ${days} 天`; }
    else { nx = { ...cur, status: 'expired', endsAt: t, revokedBy: me.uid }; sum = `取消贈送 ${D.plans[cur.plan]?.name || cur.plan}`; }
    for (const k of Object.keys(nx)) if (nx[k] && typeof nx[k] === 'object' && typeof nx[k].toMillis === 'function') nx[k] = nx[k].toMillis();
    try {
      await setDoc(ref('subscriptions', uid), { [s]: nx, updatedAt: serverTimestamp() }, { merge: true });
      await setDoc(ref('subscriptions', uid, 'history', t.toString(36)), { side: s, plan: nx.plan, status: nx.status, amount: 0, provider: 'admin', by: me.uid, note: sum, at: serverTimestamp() });
      if (s === 'coach') await setDoc(ref('memberPub', uid), { coachPro: M.subActive(nx) }, { merge: true });
      await audit('subscription.' + kind, uid, `${D.members.find(m => m.id === uid)?.name || uid}：${sum}`);
      await loadAll(); toast('已更新'); render(); loadHist(uid);
    } catch (e) { toast('沒有更新：' + (e.code || e.message)); }
  };
  $$('[data-gift]').forEach(b => b.onclick = () => gift(b.dataset.gift, 'gift'));
  $$('[data-extend]').forEach(b => b.onclick = () => gift(b.dataset.extend, 'extend'));
  $$('[data-ungift]').forEach(b => b.onclick = () => { if (confirm('取消這個贈送？會員會回到免費方案，資料都保留。')) gift(b.dataset.ungift, 'ungift'); });
  $('[data-legacy]') && ($('[data-legacy]').onclick = async e => {
    const on = e.target.dataset.legacy === 'on', uid = sel, nm = D.members.find(m => m.id === uid)?.name || uid;
    if (!on && !confirm(`確定取消「${nm}」的既有用戶保護？他之後會照方案限制使用（只有在付費牆開啟時才有差別）。`)) return;
    try { await setDoc(ref('entitlements', uid), on ? { legacy: true, legacyRevoked: false, by: me.uid, at: serverTimestamp() } : { legacy: false, legacyRevoked: true, by: me.uid, at: serverTimestamp() }, { merge: true }); await audit(on ? 'legacy.grant' : 'legacy.revoke', uid, `${nm}：${on ? '設為' : '取消'}既有用戶保護`); await loadAll(); toast('已更新'); render(); loadHist(uid); } catch (x) { toast('沒有更新：' + (x.code || x.message)); }
  });
  $$('form[data-plan]').forEach(f => f.onsubmit = async e => {
    e.preventDefault(); const id = f.dataset.plan, fd = new FormData(f), p = D.plans[id], num = v => v === '' || v == null ? null : Math.max(0, +v);
    const o = { name: fd.get('name').trim() || p.name, zh: fd.get('zh').trim(), price: { month: num(fd.get('month')), year: num(fd.get('year')) }, trialDays: num(fd.get('trialDays')) || 0, enabled: !!fd.get('enabled'),
      limits: Object.fromEntries(Object.keys(M.LIMITS).filter(k => fd.has('lim_' + k)).map(k => [k, num(fd.get('lim_' + k))])), features: M.FEATURES.filter(x => fd.get('f_' + x.id)).map(x => x.id) };
    try { await setDoc(ref('meta', 'plans'), { plans: { ...D.planOv, [id]: o }, updatedAt: serverTimestamp() }); await audit('plan.update', 'meta/plans', `修改方案 ${o.name}：月費 ${o.price.month ?? '—'}、年費 ${o.price.year ?? '—'}、${o.features.length} 項功能`); await loadAll(); toast(`已儲存 ${o.name}`); render(); } catch (x) { toast('沒有儲存：' + (x.code || x.message)); }
  });
  $('#promoForm') && ($('#promoForm').onsubmit = async e => {
    e.preventDefault(); const fd = new FormData(e.target), code = String(fd.get('code')).trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '');
    if (!code) return toast('代碼只能用英文、數字、- 和 _'); if (D.promos.some(p => p.id === code)) return toast('這個代碼已經有了');
    const o = { kind: fd.get('kind'), value: +fd.get('value') || 0, maxUses: fd.get('maxUses') ? +fd.get('maxUses') : null, startsAt: fd.get('startsAt') || null, endsAt: fd.get('endsAt') ? fd.get('endsAt') + 'T23:59:59+08:00' : null, plans: Object.keys(D.plans).filter(k => fd.get('p_' + k)), cycles: ['month', 'year'].filter(k => fd.get('cy_' + k)), coachRef: String(fd.get('coachRef') || '').trim() || null, note: String(fd.get('note') || '').trim(), used: 0, active: true, createdBy: me.uid, createdAt: serverTimestamp() };
    if (o.kind === 'percent' && o.value > 100) return toast('百分比不能超過 100');
    try { await setDoc(ref('promos', code), o); await audit('promo.create', 'promos/' + code, `建立優惠碼 ${code}`); await loadAll(); toast('已建立 ' + code); render(); } catch (x) { toast('沒有建立：' + (x.code || x.message)); }
  });
  $$('[data-promo-toggle]').forEach(b => b.onclick = async () => { const c = b.dataset.promoToggle, p = D.promos.find(x => x.id === c); try { await setDoc(ref('promos', c), { active: p.active === false }, { merge: true }); await audit('promo.' + (p.active === false ? 'enable' : 'disable'), 'promos/' + c, `${p.active === false ? '啟用' : '停用'}優惠碼 ${c}`); await loadAll(); render(); } catch (x) { toast('沒有更新：' + (x.code || x.message)); } });
  const saveFlags = async (patch, sum) => { try { const before = { ...D.flags }; await setDoc(ref('meta', 'flags'), { ...patch, updatedAt: serverTimestamp(), updatedBy: me.uid }, { merge: true }); await audit('flags.update', 'meta/flags', sum, { before: JSON.stringify(Object.fromEntries(Object.keys(patch).map(k => [k, before[k] ?? null]))), after: JSON.stringify(patch) }); await loadAll(); toast('已儲存，所有人下次打開網站就會生效'); render(); } catch (x) { toast('沒有儲存：' + (x.code || x.message)); } };
  $('#flagForm') && ($('#flagForm').onsubmit = e => { e.preventDefault(); const fd = new FormData(e.target), patch = Object.fromEntries(Object.keys(M.FLAGS_DEFAULT).filter(k => !['legacy_cutoff', 'emergency_off', 'billing_enabled'].includes(k)).map(k => [k, !!fd.get(k)])); const lc = fd.get('legacy_cutoff'); patch.legacy_cutoff = lc ? new Date(lc + ':00+08:00').toISOString() : null; const ch = Object.keys(patch).filter(k => patch[k] !== D.flags[k]); saveFlags(patch, ch.length ? '修改開關：' + ch.map(k => `${FLAG_TXT[k]?.[0] || k}${typeof patch[k] === 'boolean' ? (patch[k] ? ' 開' : ' 關') : ''}`).join('、') : '儲存開關（沒有變更）'); });
  $('#adEmer') && ($('#adEmer').onclick = () => { const on = !D.flags.emergency_off; if (on && !confirm('確定緊急關閉所有會員限制？所有人立刻回到原本的使用體驗。')) return; saveFlags({ emergency_off: on }, on ? '緊急關閉所有會員限制' : '解除緊急關閉'); });
}
async function loadHist(uid) {
  const box = $('#adHist'); if (!box) return;
  try { const h = (await getDocs(collection(db, 'subscriptions', uid, 'history'))).docs.map(d => d.data()).sort((a, b) => (ms(b.at) || 0) - (ms(a.at) || 0)); box.innerHTML = h.map(x => `<div class="ad-log"><b>${esc(D.plans[x.plan]?.name || x.plan)} · ${esc(x.status)}${x.amount ? ` · NT$${x.amount}` : ''}${x.test ? ' · 測試' : ''}</b><small>${fmtT(x.at)} · ${esc(x.note || x.provider || '')}</small></div>`).join('') || '<p class="small muted">沒有方案異動</p>'; }
  catch (e) { box.innerHTML = `<p class="small muted">讀不到（${esc(e.code || e.message)}）</p>`; }
}

/* ---------- 登入與權限 ---------- */
function gate(html) { $('#adMain').innerHTML = html; $('#adNav').innerHTML = ''; }
onAuthStateChanged(auth, async u => {
  me = u;
  if (!u) { gate(`<div class="card ad-gate"><h2>會員管理後台</h2><p class="small muted">只限管理員。請用管理員的 Google 帳號登入。</p><button class="btn" id="adIn">用 Google 登入</button></div>`); $('#adIn').onclick = () => signInWithPopup(auth, new GoogleAuthProvider()).catch(e => toast(e.message)); return; }
  $('#adWho').textContent = u.displayName || u.email || '';
  let ok = false; try { ok = (await getDoc(ref('admins', u.uid))).exists(); } catch { ok = false; }
  if (!ok) { gate(`<div class="card ad-gate"><h2>沒有權限</h2><p class="small muted">這個帳號（${esc(u.email || u.uid)}）不是管理員，不能進入會員管理後台。</p><div class="row-btns"><a class="btn" href="${window.TL_SANDBOX ? 'sandbox/' : 'beta/'}">回到 trilog</a><button class="btn ghost" id="adOut">登出</button></div></div>`); $('#adOut').onclick = () => signOut(auth); document.body.dataset.denied = '1'; return; }
  gate('<div class="card"><p class="small muted">讀取中…</p></div>');
  await loadAll(); render();
});
