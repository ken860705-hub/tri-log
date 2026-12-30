// TRI LOG 帳號版：Google 登入，資料存在自己的雲端帳號；可以邀請教練看自己的數據、排課表
// 只在 beta/ 頁面載入；原本的網站完全不受影響。
//
// 雲端資料（Firestore）怎麼放、誰看得到：
//   users/{uid}                 名字、能力設定、天氣地點          → 本人讀寫；本人邀請的教練只能讀
//   users/{uid}/private/keys    Garmin 直接同步                      → 只有本人（教練也看不到）
//   users/{uid}/shared/plan     課表                             → 本人和教練都能讀寫
//   users/{uid}/shared/garmin   訓練、睡眠、HRV（從手錶同步）      → 本人寫；教練只能讀
//   users/{uid}/an/{活動}        手錶檔案分析結果                  → 本人寫；教練只能讀
//   invites/{邀請碼}             學生產生，7 天內有效
//   links/{學生}_{教練}          教練用邀請碼加入後建立；學生或教練都可以刪掉（解除）
import { initializeApp } from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js';
import { getAuth, onAuthStateChanged, GoogleAuthProvider, signInWithPopup, signInWithRedirect, getRedirectResult, signOut, deleteUser, reauthenticateWithPopup } from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js';
import { getFirestore, doc, getDoc, setDoc, deleteDoc, updateDoc, deleteField, collection, getDocs, query, where, onSnapshot, runTransaction, serverTimestamp, Timestamp, writeBatch, increment } from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js';

const app = initializeApp({
  apiKey: 'AIzaSyDeNqigdkMaZOEEYdrpjVPpbNGPcIsw2Yc',
  authDomain: 'tri-log-app.firebaseapp.com',
  projectId: 'tri-log-app',
  storageBucket: 'tri-log-app.firebasestorage.app',
  messagingSenderId: '979190328453',
  appId: '1:979190328453:web:44536509cf478016da4dec',
});
const auth = getAuth(app), db = getFirestore(app);

const K = { key: 'trilog.garminKey', plan: 'trilog.manualPlan', set: 'trilog.settings', base: 'trilog.baseHist', wx: 'trilog.wxLoc', data: 'trilog.garminData', src: 'trilog.source', feel: 'trilog.feel' };
const PROFILE_KEYS = [K.set, K.base, K.wx, K.src, K.feel];
let user = null, ready = false, timers = {}, lastPlanJson = null, deleting = false;
const $q = s => document.querySelector(s);
const ref = (...p) => doc(db, ...p);
const say = m => (window.toast ? window.toast(m) : alert(m));
const escH = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/* ---------- 本機資料改了就自動存上雲端 ---------- */
const SP = Storage.prototype, rawSet = SP.setItem, rawDel = SP.removeItem;
SP.setItem = function (k, v) { rawSet.call(this, k, v); if (this === localStorage) changed(k); };
SP.removeItem = function (k) { rawDel.call(this, k); if (this === localStorage) changed(k); };
function changed(k) {
  if (!user || !ready || window.ACCT_STUDENT) return;
  if (PROFILE_KEYS.includes(k)) later('profile', pushProfile, 800);
  else if (k === K.key) later('key', pushKey, 300);
  else if (k === K.plan) later('plan', pushPlan, 600);
  else if (k === K.data) { later('garmin', pushGarmin, 2000); later('fit', runFitQueue, 4000); }
}
function later(n, fn, ms) { clearTimeout(timers[n]); timers[n] = setTimeout(() => fn().catch(e => console.warn(n, e)), ms); }
const getLS = k => localStorage.getItem(k);

async function pushProfile() { if (deleting) return;
  const data = {}; for (const k of PROFILE_KEYS) data[k.replace('trilog.', '')] = getLS(k);
  await setDoc(ref('users', user.uid), { name: user.displayName || '', photo: user.photoURL || '', data, updatedAt: serverTimestamp() }, { merge: true });
}
async function pushKey() { if (deleting) return; const v = getLS(K.key); await setDoc(ref('users', user.uid, 'private', 'keys'), { garminKey: v || null, updatedAt: serverTimestamp() }, { merge: true }); }
async function pushPlan() { if (deleting) return;
  const j = getLS(K.plan) || '[]'; if (j === lastPlanJson) return;
  lastPlanJson = j; await setDoc(ref('users', user.uid, 'shared', 'plan'), { items: j, by: user.uid, updatedAt: serverTimestamp() });
}
async function pushGarmin() { if (deleting) return;
  let d; try { d = JSON.parse(getLS(K.data) || 'null'); } catch { return; } if (!d) return;
  const cut = new Date(Date.now() - 400 * 864e5).toISOString().slice(0, 10);
  let acts = (d.acts || []).filter(a => a.date >= cut), well = (d.well || []).filter(w => w.date >= cut);
  let s = JSON.stringify(acts), w = JSON.stringify(well);
  while (s.length + w.length > 900000 && acts.length > 50) { acts = acts.slice(0, Math.floor(acts.length * .8)); s = JSON.stringify(acts); } // 一份文件上限 1MB
  await setDoc(ref('users', user.uid, 'shared', 'garmin'), { acts: s, well: w, syncedAt: d.syncedAt || null, updatedAt: serverTimestamp() });
}

/* ---------- 登入後：取回雲端資料 ---------- */
async function pull() {
  await loadAnCache(); // 這支手機上存的分析結果（最多等 3 秒）
  const needG = !getLS(K.data), needAn = !Object.keys(window.ACCT_AN || {}).length;
  // 需要的雲端資料一次一起讀（以前一份一份讀，網路慢的時候會等很久）
  const [u, k, pl, g, ans] = await Promise.all([getDoc(ref('users', user.uid)), getDoc(ref('users', user.uid, 'private', 'keys')), getDoc(ref('users', user.uid, 'shared', 'plan')),
    needG ? getDoc(ref('users', user.uid, 'shared', 'garmin')).catch(() => null) : null, needAn ? getDocs(collection(db, 'users', user.uid, 'an')).catch(() => null) : null]);
  const data = u.exists() ? u.data().data || {} : {};
  let needProfile = !u.exists(), needKey = false;
  for (const key of PROFILE_KEYS) { const c = data[key.replace('trilog.', '')]; if (c != null) rawSet.call(localStorage, key, c); else if (getLS(key) != null) needProfile = true; }
  // 舊版把金鑰和課表放在 users/{uid} 裡：搬到新的位置（金鑰只有本人讀得到），並從原處刪掉
  const oldKey = data.garminKey, cloudKey = k.exists() ? k.data().garminKey : null;
  gOAuth = k.exists() ? k.data().garminOAuth || null : null;
  gPkceCloud = k.exists() ? k.data().gpkce || null : null;
  setLinked(!!gOAuth?.refresh);
  if (cloudKey) rawSet.call(localStorage, K.key, cloudKey);
  else if (oldKey) { rawSet.call(localStorage, K.key, oldKey); needKey = true; }
  else if (getLS(K.key)) needKey = true;
  const cloudPlan = pl.exists() ? pl.data().items : null, oldPlan = data.manualPlan;
  if (cloudPlan != null) { rawSet.call(localStorage, K.plan, cloudPlan); lastPlanJson = cloudPlan; }
  else if (oldPlan) rawSet.call(localStorage, K.plan, oldPlan);
  ready = true;
  // 寫回雲端：在背景做，不讓畫面等
  (async () => {
    if (needProfile) await pushProfile();
    if (needKey) await pushKey();
    if (cloudPlan == null && getLS(K.plan)) await pushPlan();
    if ('garminKey' in data || 'manualPlan' in data) await updateDoc(ref('users', user.uid), { 'data.garminKey': deleteField(), 'data.manualPlan': deleteField() }).catch(() => {});
  })().catch(e => console.warn('寫回雲端失敗', e));
  // 教練在別的地方改了課表 → 這裡馬上更新
  onSnapshot(ref('users', user.uid, 'shared', 'plan'), s => {
    if (!s.exists() || window.ACCT_STUDENT) return; const j = s.data().items;
    if (j != null && j !== getLS(K.plan)) { lastPlanJson = j; rawSet.call(localStorage, K.plan, j); window.renderAll?.(); }
  }, () => {});
  // 換新手機：從雲端取回訓練紀錄和分析結果（上傳手錶檔案的人沒有 Garmin 可以重新同步）
  if (g?.exists() && !getLS(K.data)) { try { const d = g.data(); rawSet.call(localStorage, K.data, JSON.stringify({ acts: JSON.parse(d.acts || '[]'), well: JSON.parse(d.well || '[]'), syncedAt: d.syncedAt, v: 3 })); } catch (e) { console.warn(e); } }
  if (ans?.size) { ans.forEach(d => { try { window.ACCT_AN[d.id] = JSON.parse(d.data().j); } catch {} }); saveAnCache(); }
}



/* ---------- Garmin 官方連接（OAuth 2.0 + PKCE）：Client Secret 只在轉送站，權杖只存在本人的 private/keys ---------- */
let gOAuth = null;
const GW = () => (window.S?.cfg?.proxyUrl || window.S?.baseCfg?.proxyUrl || 'https://tri-log-garmin.ken860705.workers.dev').replace(/\/$/, '');
const G_REDIRECT = 'https://tri.kangyuzt.com/beta/';
const b64u = buf => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const GPK = 'trilog.gpkce', GPK_TTL = 20 * 60e3;
let gPkceCloud = null, gStarted = 0;
async function garminConnect() {
  if (location.origin !== 'https://tri.kangyuzt.com') return say('請到 tri.kangyuzt.com 連接 Garmin');
  const r = await fetch(GW() + '/oauth/garmin/client'); const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.client_id) return say(j.error || 'Garmin 官方連接還沒設定好');
  const verifier = b64u(crypto.getRandomValues(new Uint8Array(48))), state = b64u(crypto.getRandomValues(new Uint8Array(16)));
  const challenge = b64u(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier)));
  // 存三份：同一分頁、同一瀏覽器的其他分頁、帳號雲端。iPhone 從 Garmin Connect App 回來常會開新分頁，或回到 Safari 而不是主畫面的 App
  const pk = { verifier, state, uid: user.uid, at: Date.now() }, pks = JSON.stringify(pk);
  try { sessionStorage.setItem(GPK, pks); rawSet.call(localStorage, GPK, pks); } catch {}
  gPkceCloud = pk; gStarted = pk.at;
  await setDoc(ref('users', user.uid, 'private', 'keys'), { gpkce: pk }, { merge: true }).catch(e => console.warn('gpkce', e));
  const q = new URLSearchParams({ response_type: 'code', client_id: j.client_id, code_challenge: challenge, code_challenge_method: 'S256', redirect_uri: G_REDIRECT, state });
  location.href = 'https://connect.garmin.com/oauth2Confirm?' + q;
}
async function saveGOAuth(t) {
  const now = Date.now();
  gOAuth = { access: t.access_token, refresh: t.refresh_token, exp: now + ((+t.expires_in || 86400) - 600) * 1000, rexp: now + ((+t.refresh_token_expires_in || 7776000) - 86400) * 1000, scope: t.scope || '', userId: gOAuth?.userId || null, at: now };
  await setDoc(ref('users', user.uid, 'private', 'keys'), { garminOAuth: gOAuth, updatedAt: serverTimestamp() }, { merge: true });
}
async function gAccess() {
  if (!gOAuth?.refresh) return null;
  if (gOAuth.access && Date.now() < gOAuth.exp) return gOAuth.access;
  const r = await fetch(GW() + '/oauth/garmin/refresh', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ refresh_token: gOAuth.refresh }) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(r.status === 401 ? 'Garmin 授權過期，請重新連接' : (j.error || 'Garmin 連線失敗'));
  await saveGOAuth(j); return gOAuth.access;
}
async function gApi(method, path, body) {
  const tok = await gAccess(); if (!tok) throw new Error('還沒連接 Garmin');
  const r = await fetch(GW() + '/gapi' + path, { method, headers: { Authorization: 'Bearer ' + tok, ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const t = await r.text(); let j = null; try { j = t ? JSON.parse(t) : null; } catch { j = t; }
  if (!r.ok) throw new Error(`Garmin 回覆 ${r.status}${typeof j === 'string' && j ? '：' + j.slice(0, 120) : j?.message ? '：' + j.message : ''}`);
  return j;
}
window.ACCT_GARMIN = { connected: () => !!gOAuth?.refresh, api: gApi, connect: () => garminConnect().catch(e => say(e.message)), link: () => garminLinkSheet(), sync: full => garminSync({ full }) };
const LS_GLINK = 'trilog.gLink', LS_GCUR = 'trilog.gCursor', LS_GFILES = 'trilog.gFiles';
function setLinked(on) { try { on ? rawSet.call(localStorage, LS_GLINK, '1') : rawDel.call(localStorage, LS_GLINK); } catch {} }
/* 連結前先說明 Garmin 那一頁會看到什麼（開關、「未驗證的 app」提示） */
function garminLinkSheet() {
  if (!user) return say('請先登入');
  const row = (t, hot) => `<div class="gl-row${hot ? ' hot' : ''}"><span>${t}${hot ? '<span class="gl-tag">記得打開</span>' : ''}</span><span class="gl-sw"></span></div>`;
  window.openSheet(`<h3>連結 Garmin</h3>
    <p class="small muted" style="line-height:1.7;margin:0">下一頁會打開 Garmin Connect。請確認這幾項都是<b>開啟</b>的，再按「同意」：</p>
    <div class="gl-h">從 Garmin 分享到 TRI LOG</div>
    <div class="gl-perm">${row('活動')}${row('每日健康數據')}</div>
    <div class="gl-h">從 TRI LOG 分享到 Garmin</div>
    <div class="gl-perm">${row('訓練（課表傳到手錶）')}</div>
    <p class="small muted" style="line-height:1.7">如果最上面出現「未驗證的 app」，意思是 TRI LOG 還沒經過 Garmin 審核，不影響連結，往下滑按「同意」就可以。</p>
    <p class="small muted" style="line-height:1.7">連結之後，每次手錶同步到 Garmin Connect，訓練、睡眠、HRV 就會自動出現在這裡。</p>
    <div class="row-btns"><button class="btn" id="glGo">繼續</button><button class="btn ghost" data-close>取消</button></div>`);
  $q('#glGo').onclick = e => { e.target.disabled = true; e.target.textContent = '前往 Garmin…'; garminConnect().catch(err => { e.target.disabled = false; e.target.textContent = '繼續'; say(err.message); }); };
}
/* Garmin 送來的資料（存在轉送站）→ 轉成網站原本的格式 */
const gPick = o => Object.fromEntries(Object.entries(o).filter(([, v]) => v != null && v !== '' && !(typeof v === 'number' && !Number.isFinite(v))));
const gLocal = (sec, off) => new Date((sec + (off || 0)) * 1000).toISOString().slice(0, 19);
function gHAct(x) {
  const type = String(x.activityType || '').toLowerCase(), start = gLocal(x.startTimeInSeconds || 0, x.startTimeOffsetInSeconds), r = v => v == null ? null : Math.round(v);
  const sport = typeof window.gSport === 'function' ? window.gSport(type) : 'other';
  return gPick({ id: 'g' + x.activityId, src: 'garmin', name: x.activityName || type, type, sport, date: start.slice(0, 10), start, distance: r(x.distanceInMeters) ?? 0, moving: r(x.durationInSeconds) ?? 0, elapsed: r(x.durationInSeconds),
    elev: r(x.totalElevationGainInMeters) ?? 0, avgHr: r(x.averageHeartRateInBeatsPerMinute), maxHr: r(x.maxHeartRateInBeatsPerMinute), cal: r(x.activeKilocalories),
    cad: r(x.averageRunCadenceInStepsPerMinute ?? x.averageBikeCadenceInRoundsPerMinute ?? x.averageSwimCadenceInStrokesPerMinute), lengths: x.numberOfActiveLengths,
    trainer: /indoor|virtual|treadmill/.test(type), ow: /open_water/.test(type) || null, detailed: true });
}
const gHm2 = (sec, off) => sec ? gLocal(sec, off).slice(11, 16) : null;
let gSyncing = false, gSyncAt = 0;
/* 同步紀錄：最後一次嘗試、最後一次成功、最新匯入的活動（存在這支手機；成功時間另外跟著資料存到帳號） */
const LS_GLOG = 'trilog.gSyncLog';
function gLog(patch) { try { const o = JSON.parse(getLS(LS_GLOG) || '{}'); rawSet.call(localStorage, LS_GLOG, JSON.stringify({ ...o, ...patch })); } catch {} }
function gLogGet() { try { return JSON.parse(getLS(LS_GLOG) || '{}'); } catch { return {}; } }
async function garminSync({ full = false, quiet = false } = {}) {
  if (gSyncing || !user || !gOAuth?.refresh || window.ACCT_STUDENT) return true;
  gSyncing = true; gSyncAt = Date.now();
  gLog({ tryAt: new Date().toISOString(), state: 'running' });
  try {
    if (!quiet) window.setSync?.('同步 Garmin 中…');
    const tok = await gAccess();
    let old = null; try { old = JSON.parse(getLS(K.data) || 'null'); } catch {}
    old ||= { acts: [], well: [] };
    const A = new Map((old.acts || []).map(a => [a.id, a])), W = new Map((old.well || []).map(w => [w.date, w]));
    const put = (d, patch) => { if (!d) return; W.set(d, { ...(W.get(d) || { date: d }), ...gPick(patch) }); };
    let cur = full ? 0 : +(getLS(LS_GCUR) || 0), n = 0, files = new Set(JSON.parse(getLS(LS_GFILES) || '[]'));
    for (let i = 0; i < 30; i++) {
      const r = await fetch(GW() + '/garmin/data?since=' + cur, { headers: { Authorization: 'Bearer ' + tok } });
      if (r.status === 401) throw new Error('Garmin 授權過期，請到設定重新連結');
      if (!r.ok) throw new Error(`Garmin 同步失敗（${r.status}）`);
      const j = await r.json();
      if (j.perms && gOAuth) gOAuth.perms = j.perms;
      for (const id of j.files || []) files.add('g' + id);
      for (const [k, , day, raw, u] of j.rows || []) {
        cur = Math.max(cur, u); n++;
        let x; try { x = JSON.parse(raw); } catch { continue; }
        if (k === 'act') { if (x.isParent || !x.activityId) continue; const a = gHAct(x); A.set(a.id, { ...A.get(a.id), ...a }); }
        else if (k === 'day') put(day, { rhr: x.restingHeartRateInBeatsPerMinute, stress: x.averageStressLevel, steps: x.steps });
        else if (k === 'stress') put(day, { bbHigh: x.bbHigh, bbLow: x.bbLow });
        else if (k === 'sleep') put(day, { sleepS: x.durationInSeconds, deepS: x.deepSleepDurationInSeconds, remS: x.remSleepInSeconds, sleepScore: x.score,
          bed: gHm2(x.startTimeInSeconds, x.startTimeOffsetInSeconds), wake: gHm2(x.startTimeInSeconds && x.startTimeInSeconds + (x.durationInSeconds || 0) + (x.awakeDurationInSeconds || 0), x.startTimeOffsetInSeconds) });
        else if (k === 'hrv') put(day, { hrv: x.lastNightAvg });
      }
      if (!j.more) break;
    }
    rawSet.call(localStorage, LS_GCUR, String(cur));
    rawSet.call(localStorage, LS_GFILES, JSON.stringify([...files].slice(-400)));
    const data = { ...old, acts: [...A.values()].sort((a, b) => b.start.localeCompare(a.start)), well: [...W.values()].sort((a, b) => b.date.localeCompare(a.date)), syncedTo: new Date().toISOString().slice(0, 10), syncedAt: new Date().toISOString(), v: 3, via: 'garmin-link' };
    localStorage.setItem(K.data, JSON.stringify(data)); // 會自動存上雲端（教練看得到）並排隊分析手錶檔案
    window.setSync?.(null);
    window.applyBrowserData?.(data);
    if (!quiet) say(n ? `已同步 Garmin ✓（${n} 筆更新）` : 'Garmin 已是最新 ✓');
    window.TL_MEMBER?.use('garmin_sync'); // 功能使用統計：只在會員系統開啟且統計開啟時才記
    gLog({ okAt: new Date().toISOString(), state: 'ok', err: '', n, newest: data.acts[0] ? { start: data.acts[0].start, name: data.acts[0].name } : null });
    return true;
  } catch (e) { window.setSync?.(null); gLog({ state: 'fail', err: e.message }); if (!quiet) say(e.message); return false; }
  finally { gSyncing = false; }
}
/* 剛連結好：試著跟 Garmin 要過去的紀錄。Garmin 的開發者方案不一定提供，所以看它有沒有接受，再告訴使用者。
   之後幾分鐘內每隔一陣子拉一次（手錶剛同步的新紀錄也會這時候進來） */
const LS_GHIST = 'trilog.gHist';
async function garminBackfill() {
  let ok = false;
  try {
    const tok = await gAccess();
    const r = await fetch(GW() + '/garmin/backfill', { method: 'POST', headers: { Authorization: 'Bearer ' + tok, 'Content-Type': 'application/json' }, body: JSON.stringify({ days: 180 }) });
    const j = await r.json().catch(() => ({}));
    ok = r.ok && Object.values(j.status || {}).flat().some(c => (c >= 200 && c < 300) || c === 409);
  } catch (e) { console.warn('backfill', e); }
  try { ok ? rawSet.call(localStorage, LS_GHIST, String(Date.now())) : rawDel.call(localStorage, LS_GHIST); } catch {}
  [20, 60, 120, 240, 480, 900].forEach(s => setTimeout(() => garminSync({ quiet: true }), s * 1000));
  return ok;
}
async function garminCallback() {
  const q = new URLSearchParams(location.search); if (!q.has('code') && !q.has('error')) return;
  const st = q.get('state'), parse = v => { try { return JSON.parse(v || 'null'); } catch { return null; } };
  const saved = [parse(sessionStorage.getItem(GPK)), parse(localStorage.getItem(GPK)), gPkceCloud].find(x => x && x.state === st && x.uid === user.uid) || null;
  history.replaceState(null, '', location.pathname);
  if (saved) gPkceClear();
  if (q.has('error')) return say(q.get('error') === 'access_denied' ? '你在 Garmin 按了「不同意」，所以沒有連結。要連結請再按一次 Garmin 的「連結」' : 'Garmin 沒有授權：' + q.get('error'));
  if (!saved) return say('沒有接上 Garmin（可能是從別的帳號或很久以前開始的）。請再按一次 Garmin 的「連結」');
  if (Date.now() - saved.at > GPK_TTL) return say('Garmin 連接超過 20 分鐘，已經失效。請再按一次 Garmin 的「連結」');
  say('正在連接 Garmin…');
  try {
    const r = await fetch(GW() + '/oauth/garmin/token', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code: q.get('code'), verifier: saved.verifier, redirect_uri: G_REDIRECT }) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error || `連接失敗（${r.status}）`);
    await saveGOAuth(j);
    try { const u = await gApi('GET', '/wellness-api/rest/user/id'); gOAuth.userId = u?.userId || null; const p = await gApi('GET', '/wellness-api/rest/user/permissions'); gOAuth.perms = Array.isArray(p) ? p : []; await setDoc(ref('users', user.uid, 'private', 'keys'), { garminOAuth: gOAuth }, { merge: true }); } catch (e) { console.warn(e); }
    setLinked(true);
    say('已連結 Garmin ✓');
    $q('#welcome') && ($q('#welcome').dataset.ready = '');
    await window.load?.();
    garminSync({ quiet: true });
    const hist = await garminBackfill();
    window.renderAll?.();
    say(hist ? '已連結 Garmin ✓ 過去的紀錄 Garmin 會陸續送來，通常幾分鐘內出現' : '已連結 Garmin ✓ 打開 Garmin Connect App 讓手錶同步一次，新的紀錄幾分鐘內就會出現');
  } catch (e) { say('Garmin 連結失敗：' + e.message); }
}
function gPkceClear() {
  try { sessionStorage.removeItem(GPK); rawDel.call(localStorage, GPK); } catch {}
  if (gPkceCloud) { gPkceCloud = null; setDoc(ref('users', user.uid, 'private', 'keys'), { gpkce: deleteField() }, { merge: true }).catch(() => {}); }
}
/* 從 Garmin 回來時如果開在別的地方（例如 iPhone 主畫面的 App 跳到 Safari 完成連結），回到這裡時重新看一次有沒有連好 */
async function garminRecheck() {
  const b = $q('#glGo'); if (b?.disabled) { b.disabled = false; b.textContent = '繼續'; }
  if (gOAuth?.refresh || !user) return;
  let pk = null; try { pk = JSON.parse(localStorage.getItem(GPK) || 'null'); } catch {}
  const t = Math.max(gStarted, pk?.at || 0); if (!t || Date.now() - t > GPK_TTL) return;
  try {
    const k = await getDoc(ref('users', user.uid, 'private', 'keys'));
    const o = k.exists() ? k.data().garminOAuth : null;
    if (!o?.refresh) return;
    gOAuth = o; setLinked(true); gStarted = 0;
    try { sessionStorage.removeItem(GPK); rawDel.call(localStorage, GPK); } catch {}
    say('已連結 Garmin ✓');
    $q('#welcome') && ($q('#welcome').dataset.ready = '');
    window.closeSheet?.();
    await window.load?.();
    garminSync({ quiet: true });
  } catch (e) { console.warn(e); }
}
async function garminDisconnect() {
  try { const tok = await gAccess(); if (tok) await fetch(GW() + '/garmin/forget', { method: 'POST', headers: { Authorization: 'Bearer ' + tok } }); } catch (e) { console.warn(e); }
  try { await gApi('DELETE', '/wellness-api/rest/user/registration'); } catch (e) { console.warn(e); }
  setLinked(false); rawDel.call(localStorage, LS_GCUR); rawDel.call(localStorage, LS_GFILES);
  gOAuth = null; await setDoc(ref('users', user.uid, 'private', 'keys'), { garminOAuth: deleteField() }, { merge: true }).catch(() => {});
  say('已中斷 Garmin 連接');
}
function garminBlock(sh = $q('#sheet')) {
  if (!sh || $q('#gOfficial')) return;
  const el = document.createElement('div'); el.id = 'gOfficial'; el.className = 'card'; el.style.margin = '12px 0';
  if (!gOAuth?.refresh) return; // 還沒連結：用「資料同步」裡 Garmin 的「連結」按鈕
  // 只留同步狀態一行和「中斷連結」；要馬上同步用上方的重新整理按鈕
  const gd = (() => { try { return JSON.parse(getLS(K.data) || 'null') || {}; } catch { return {}; } })(), lg = gLogGet();
  const tm = x => x ? new Date(x).toLocaleString('zh-TW', { timeZone: 'Asia/Taipei', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false }) : '';
  const okAt = lg.okAt || gd.syncedAt, fail = lg.state === 'fail' && (!okAt || +new Date(lg.tryAt) > +new Date(okAt));
  const st = fail ? `<span class="gdot bad"></span>同步失敗${lg.tryAt ? ` · ${tm(lg.tryAt)}` : ''}${lg.err ? `<small>${escH(lg.err)}</small>` : ''}`
    : `<span class="gdot"></span>已連結${okAt ? ` · 最後同步 ${tm(okAt)}` : ''}`;
  el.innerHTML = `<h2 style="font-size:15px;margin:0 0 8px">Garmin 同步狀態</h2>
    <div class="gst1">${st}</div>
    <div class="row-btns" style="margin:10px 0 0"><button class="btn ghost" id="gOff">中斷連結</button></div>`;
  (sh.querySelector('h3') || sh.firstChild)?.after(el);
  $q('#gOff')?.addEventListener('click', async e => { if (!e.target.dataset.sure) { e.target.dataset.sure = 1; e.target.textContent = '確定中斷？'; return; } await garminDisconnect(); el.remove(); window.closeSheet?.(); window.load?.(); });
}
function hookSettings() { const o = window.openAppSettings; if (typeof o !== 'function' || o.__g) return; const w = (...a) => { const r = o(...a); setTimeout(garminBlock, 0); return r; }; w.__g = 1; window.openAppSettings = w; }


/* ---------- 課表傳到 Garmin 手錶（Training API） ---------- */
const G_SPORT = { bike: 'CYCLING', run: 'RUNNING', swim: 'LAP_SWIMMING', strength: 'STRENGTH_TRAINING', other: 'GENERIC' };
function garminWorkout(p) {
  const c = cfg(), sport = G_SPORT[p.sport] || 'GENERIC', w = p.wo; let n = 0;
  const step = (intensity, durType, durVal, tgt = {}, desc = '') => ({ type: 'WorkoutStep', stepOrder: ++n, intensity, description: desc.slice(0, 100), durationType: durType, durationValue: Math.round(durVal), targetType: 'OPEN', ...tgt });
  const target = (lo, hi) => {
    if (w?.z) { const b = hrBounds(p.date); return { targetType: 'HEART_RATE', targetValueLow: b[w.z - 1], targetValueHigh: b[w.z] }; }
    if (!lo) return {};
    hi = hi || lo;
    if (p.sport === 'bike') return { targetType: 'POWER', targetValueLow: Math.round(c.ftp * lo / 100), targetValueHigh: Math.round(c.ftp * hi / 100) };
    if (p.sport === 'run') return { targetType: 'SPEED', targetValueLow: +((1000 / c.runT) * lo / 100).toFixed(3), targetValueHigh: +((1000 / c.runT) * hi / 100).toFixed(3) };
    return {};
  };
  const steps = [];
  if (w && +w.work) {
    if (+w.wu) steps.push(step('WARMUP', 'TIME', w.wu * 60));
    const sets = Math.max(1, +w.sets || 1), work = p.sport === 'swim' ? step('INTERVAL', 'DISTANCE', +w.work, {}, `${w.work}m`) : step('INTERVAL', 'TIME', w.work * 60, target(+w.lo, +w.hi));
    if (sets > 1) {
      const rep = { type: 'WorkoutRepeatStep', stepOrder: ++n, repeatType: 'REPEAT_UNTIL_STEPS_CMPLT', repeatValue: sets, skipLastRestStep: true, steps: [] };
      work.stepOrder = ++n; rep.steps.push(work);
      if (+w.rest) rep.steps.push(step('RECOVERY', 'TIME', w.rest * 60));
      steps.push(rep);
    } else { work.stepOrder = ++n; steps.push(work); }
    if (+w.cd) steps.push(step('COOLDOWN', 'TIME', w.cd * 60));
  } else steps.push(step('ACTIVE', (+p.mins ? 'TIME' : 'OPEN'), (+p.mins || 0) * 60, {}, p.note || ''));
  let k = 0; const num = l => l.forEach(x => { x.stepOrder = ++k; if (x.steps) num(x.steps); }); num(steps);
  const o = { workoutName: String(p.title || '課表').slice(0, 50), description: String(p.note || '').slice(0, 500), sport, workoutProvider: 'TRI LOG', workoutSourceId: 'TRI LOG', steps };
  if (sport === 'LAP_SWIMMING') { o.poolLength = 25; o.poolLengthUnit = 'METER'; }
  return o;
}
const GPUSH = 'trilog.gpush', gpGet = () => { try { return JSON.parse(localStorage.getItem(GPUSH) || '{}'); } catch { return {}; } };
async function pushToGarmin(p, btn) {
  const c = cfg(), w = p.wo, need = w && +w.work ? (w.z ? 'maxHr' : p.sport === 'bike' ? 'ftp' : p.sport === 'run' ? 'runThresholdPace' : null) : null;
  if (need && c.unset?.includes(need) && !btn.dataset.sure) { btn.dataset.sure = 1; btn.textContent = `還沒填${{ maxHr: '最大心率', ftp: ' FTP', runThresholdPace: '跑步閾值配速' }[need]}，目標會用預設值，仍要傳？`; return; }
  btn.disabled = true; const old = btn.textContent; btn.textContent = '傳送中…';
  try {
    const map = gpGet(), prev = map[p.id];
    if (prev?.w) await gApi('DELETE', `/training-api/workout/${prev.w}`).catch(() => {});
    const w = await gApi('POST', '/training-api/workout', garminWorkout(p));
    const wid = w?.workoutId; if (!wid) throw new Error('Garmin 沒有回傳課表編號');
    const sc = await gApi('POST', '/training-api/schedule', { workoutId: wid, date: p.date });
    map[p.id] = { w: wid, s: typeof sc === 'number' ? sc : sc?.workoutScheduleId || null, at: Date.now() }; rawSet.call(localStorage, GPUSH, JSON.stringify(map));
    btn.textContent = '✓ 已傳到 Garmin'; say(`已傳到 Garmin Connect 的 ${p.date.slice(5).replace('-', '/')}，手錶同步後就會出現`);
  } catch (e) { btn.disabled = false; btn.textContent = old; say('傳送失敗：' + e.message); }
}
function planPushBtn(p) {
  if (!p || p.sport === 'rest' || !gOAuth?.refresh || window.ACCT_STUDENT || p.date < todayStr()) return;
  const sh = $q('#sheet'); if (!sh || $q('#gPush')) return;
  const sent = gpGet()[p.id];
  const b = document.createElement('button'); b.id = 'gPush'; b.className = 'btn'; b.style.cssText = 'width:100%;margin-top:12px';
  b.textContent = sent ? '重新傳到 Garmin 手錶' : '⌚ 傳到 Garmin 手錶';
  b.onclick = () => pushToGarmin(p, b);
  (sh.querySelector('.row-btns') || sh.lastElementChild)?.before(b);
}
function hookPlanDetail() { const o = window.openPlanDetail; if (typeof o !== 'function' || o.__g) return; const w = (p, ...a) => { const r = o(p, ...a); setTimeout(() => planPushBtn(p), 0); return r; }; w.__g = 1; window.openPlanDetail = w; }

/* ---------- 網站主人：把公開 GitHub 上的紀錄搬進自己的帳號（只做一次） ---------- */
let migBusy = false;
window.ACCT_COACH_HOME = (...a) => openCoachHome(...a);
window.ACCT_MIGRATE = async (R, c) => {
  if (!user || !ready || migBusy || window.ACCT_STUDENT || localStorage.getItem('trilog.migrated') === 'true') return;
  migBusy = true;
  try {
    const u = await getDoc(ref('users', user.uid));
    if (u.exists() && u.data().migratedAt) { rawSet.call(localStorage, 'trilog.migrated', 'true'); return; }
    say('正在把主站的紀錄搬進你的帳號…');
    const J = (k, d) => { try { return JSON.parse(getLS(k) || 'null') ?? d; } catch { return d; } };
    // 1. 能力設定、賽事（原本放在公開的 config.json）
    const set = J(K.set, {});
    for (const k of ['weightKg', 'ftp', 'cssPer100m', 'runThresholdPace', 'maxHr', 'lthr', 'races', 'athlete']) if (set[k] == null && c[k] != null && c[k] !== '') set[k] = c[k];
    rawSet.call(localStorage, K.set, JSON.stringify(set));
    if (!getLS(K.base) && R.base?.length) rawSet.call(localStorage, K.base, JSON.stringify(R.base));
    try { const r = await fetch('data/feel.json?t=' + Date.now()); if (r.ok) { const f = await r.json(); rawSet.call(localStorage, K.feel, JSON.stringify({ ...f, ...J(K.feel, {}) })); } } catch {}
    // 2. 課表（含教練排的）
    const lp = J(K.plan, []), ids = new Set(lp.map(x => x.id));
    const plan = [...lp, ...(R.plan || []).filter(x => !ids.has(x.id)).map(({ src, ...x }) => ({ ...x, src: 'manual' }))];
    rawSet.call(localStorage, K.plan, JSON.stringify(plan));
    // 3. 訓練紀錄、睡眠恢復
    const d = J(K.data, { acts: [], well: [] }), A = new Map((R.acts || []).map(a => [a.id, a])), W = new Map((R.well || []).map(w => [w.date, w]));
    for (const a of d.acts || []) A.set(a.id, { ...A.get(a.id), ...a });
    for (const w of d.well || []) W.set(w.date, { ...W.get(w.date), ...w });
    rawSet.call(localStorage, K.data, JSON.stringify({ ...d, acts: [...A.values()].sort((a, b) => b.start.localeCompare(a.start)), well: [...W.values()].sort((a, b) => b.date.localeCompare(a.date)), v: d.v || 3 }));
    await Promise.all([pushProfile(), pushPlan(), pushGarmin()]);
    // 4. 每次訓練的分析結果（功率、配速、路線…）
    const an = window.ACCT_AN || (window.ACCT_AN = {}), list = Object.entries(R.an || {}).filter(([id]) => !an[id]);
    for (let i = 0; i < list.length; i += 400) {
      const b = writeBatch(db);
      for (const [id, v] of list.slice(i, i + 400)) { b.set(ref('users', user.uid, 'an', id), { j: JSON.stringify(v), at: serverTimestamp() }); an[id] = v; }
      await b.commit();
    }
    await saveAnCache();
    await setDoc(ref('users', user.uid), { migratedAt: serverTimestamp() }, { merge: true });
    rawSet.call(localStorage, 'trilog.migrated', 'true');
    say(`搬家完成 ✓ ${A.size} 筆訓練、${plan.length} 筆課表、${list.length} 筆分析已存進你的帳號`);
    window.renderAll?.();
  } catch (e) { console.warn('搬家失敗', e); say('搬家沒完成，下次開網站會再試：' + (e.code || e.message)); }
  finally { migBusy = false; }
};

/* ---------- 在手機上分析手錶檔案（和網站主人用的同一套程式） ---------- */
const kv = (mode, fn) => new Promise(res => { setTimeout(() => res(null), 3000); try { const r = indexedDB.open('trilog-an', 1); r.onupgradeneeded = () => r.result.createObjectStore('an'); r.onsuccess = () => { const tx = r.result.transaction('an', mode), st = tx.objectStore('an'), q = fn(st); tx.oncomplete = () => res(q?.result); tx.onerror = () => res(null); }; r.onerror = () => res(null); } catch { res(null); } });
async function loadAnCache() { window.ACCT_UID = user.uid; window.ACCT_AN = await kv('readonly', st => st.get(user.uid)) || {}; }
// 照片與 PDF：另外存一份在自己的帳號（每個檔案 700KB 以內），換手機或教練也看得到
const b64 = blob => new Promise(r => { const fr = new FileReader(); fr.onload = () => r(String(fr.result).split(',')[1]); fr.readAsDataURL(blob); });
window.ACCT_PUT_FILE = async rec => { if (!user || rec.blob.size > 700000) { if (rec.blob.size > 700000) say('檔案超過 700KB，只存在這支手機'); return; } await setDoc(ref('users', user.uid, 'files', rec.id), { ref: rec.ref, name: rec.name, type: rec.type, data: await b64(rec.blob), at: serverTimestamp() }).catch(e => console.warn('附件上傳失敗', e)); };
window.ACCT_DEL_FILE = id => user && deleteDoc(ref('users', user.uid, 'files', id)).catch(() => {});
window.ACCT_FILES = async r => {
  const uid = window.ACCT_STUDENT?.uid || user?.uid; if (!uid) return [];
  const q = await getDocs(query(collection(db, 'users', uid, 'files'), where('ref', '==', r))).catch(() => null);
  return q ? q.docs.map(d => { const v = d.data(), bin = atob(v.data || ''); return { id: d.id, ref: v.ref, name: v.name, type: v.type, blob: new Blob([Uint8Array.from(bin, c => c.charCodeAt(0))], { type: v.type }) }; }) : [];
};
window.ACCT_PUT_AN = (id, res) => { if (user) setDoc(ref('users', user.uid, 'an', id), { j: JSON.stringify(res), at: serverTimestamp() }).catch(() => {}); };
const saveAnCache = () => kv('readwrite', st => st.put(window.ACCT_AN, user.uid));
let fitBusy = false, analyzeMod = null;
// 下載一筆活動的手錶檔案：舊的 Garmin 同步方式走轉送站下載；官方連結走 Garmin 推過來的檔案。一條路失敗就試另一條
async function fitFetch(id) {
  const tries = [], key = typeof gKey === 'function' && gKey(), link = !!gOAuth?.refresh;
  if (key) tries.push(async () => fetch(proxyUrl() + '/download-service/files/activity/' + id, { headers: { Authorization: 'Bearer ' + await gToken(), Accept: '*/*' } }));
  if (link) tries.push(async () => fetch(GW() + '/garmin/file/' + id, { headers: { Authorization: 'Bearer ' + await gAccess() } }));
  let why = '沒有連結 Garmin';
  for (const t of tries) {
    try {
      const r = await t();
      if (r.ok) return { buf: await r.arrayBuffer() };
      if (r.status === 429) return { busy: true, why: 'Garmin 暫時太忙（429）' };
      why = `Garmin 回應 ${r.status}${r.status === 404 ? '（找不到這筆的手錶檔案）' : r.status === 401 || r.status === 403 ? '（沒有下載檔案的權限）' : ''}`;
    } catch (e) { why = e.message || '連線失敗'; }
  }
  return { why };
}
const FIT_RETRY = 6 * 3600e3; // 失敗過的，6 小時後再試一次
async function fitOne(a, V, an) {
  const got = await fitFetch(a.id.slice(1));
  if (got.busy) return 'busy';
  // 已經有分析結果、只是要補新欄位時，下載或解析失敗不要把原本的結果蓋掉，只記下這次失敗（6 小時內不再重試）
  const keep = an[a.id]?.v === V ? an[a.id] : null, fail = why => { an[a.id] = keep ? { ...keep, re: { why, at: Date.now() } } : { v: 0, err: (an[a.id]?.err || 0) + 1, why, at: Date.now() }; return why; };
  if (!got.buf) return fail(got.why);
  try {
    const res = analyzeMod.analyze(got.buf, a); an[a.id] = res;
    if (!deleting) setDoc(ref('users', user.uid, 'an', a.id), { j: JSON.stringify(res), at: serverTimestamp() }).catch(() => {});
    return 'ok';
  } catch (e) { return fail('檔案讀不懂：' + (e.message || e)); }
}
async function runFitQueue() { if (deleting) return;
  const key = typeof gKey === 'function' && gKey(), link = !!gOAuth?.refresh;
  if (fitBusy || !user || window.ACCT_STUDENT || !window.S || S.meta?.ownerLinked || !(key || link) || !proxyUrl()) return;
  fitBusy = true;
  try {
    analyzeMod ||= await import('./scripts/analyze-fit.mjs?v=7');
    const V = analyzeMod.ANALYSIS_V, an = window.ACCT_AN || (window.ACCT_AN = {}), now = Date.now();
    const have = link && !key ? new Set(JSON.parse(getLS(LS_GFILES) || '[]')) : null;
    const recent = typeof addDays === 'function' ? addDays(todayStr(), -14) : '';
    const stale = (x, a) => (x?.v === V && x.re && now - x.re.at < FIT_RETRY) ? false : !x || (x.v !== V && !(x.err >= 2 && x.at && now - x.at < FIT_RETRY)) || (x.v === V && a.sport === 'bike' && x.hasPower && x.hs && !x.hv && a.date >= recent) || (x.v === V && ['bike', 'run'].includes(a.sport) && !x.et && (x.ps || x.vs) && a.date >= addDays(todayStr(), -45)) || (x.v === V && a.sport === 'swim' && !x.sw2 && analyzeMod.SWIM2 && a.date >= addDays(todayStr(), -60)); // 最近 60 天的游泳：補上划水數、最佳配速、訓練效果、每一趟和心率曲線 // 最近 45 天的騎跑：補上經過時間（含暫停），間歇每組的開始時間才對得上手錶 // 最近兩週的騎車：心率改成跟功率同一條時間軸，重新分析一次
    const todo = (S.acts || []).filter(a => ['bike', 'run', 'swim'].includes(a.sport) && /^g\d+$/.test(a.id) && (!have || have.has(a.id)) && stale(an[a.id], a)).slice(0, 25);
    let n = 0;
    for (const a of todo) {
      const r = await fitOne(a, V, an);
      if (r === 'busy') break;
      if (r === 'ok') n++;
      await new Promise(ok => setTimeout(ok, 400));
    }
    await saveAnCache();
    if (todo.length) { S.an = { ...S.an, ...an }; window.renderAll?.(); }
    if (todo.length === 25 && n) setTimeout(runFitQueue, 5000);
  } catch (e) { console.warn('分析手錶檔案失敗', e); }
  finally { fitBusy = false; }
}
// 訓練詳細頁的「重新分析」：只分析這一筆，回傳結果讓畫面告訴使用者原因
window.ACCT_FIT_ONE = async id => {
  const a = (S.acts || []).find(x => x.id === id); if (!a || !/^g\d+$/.test(id)) return '這筆不是 Garmin 的紀錄';
  if (!user) return '還沒登入';
  if (!(typeof gKey === 'function' && gKey()) && !gOAuth?.refresh) return '還沒連結 Garmin';
  try { analyzeMod ||= await import('./scripts/analyze-fit.mjs?v=7'); } catch (e) { return '分析工具載入失敗：' + (e.message || e); }
  const an = window.ACCT_AN || (window.ACCT_AN = {}); delete an[id];
  const r = await fitOne(a, analyzeMod.ANALYSIS_V, an);
  await saveAnCache(); S.an = { ...S.an, [id]: an[id] }; window.renderAll?.();
  return r;
};


/* ---------- 教練：邀請碼、我的學生、看學生的數據 ---------- */
const CODE_CH = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const newCode = () => [...crypto.getRandomValues(new Uint8Array(8))].map(x => CODE_CH[x % 32]).join('');
async function makeInvite() {
  window.TL_MEMBER?.use('coach_invite');
  const code = newCode();
  await setDoc(ref('invites', code), { student: user.uid, name: user.displayName || '', exp: Timestamp.fromMillis(Date.now() + 7 * 864e5), at: serverTimestamp() });
  return code;
}
async function joinByCode(code) {
  code = code.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (code.length !== 8) throw new Error('邀請碼是 8 個英文或數字');
  const inv = await getDoc(ref('invites', code));
  if (!inv.exists()) throw new Error('找不到這個邀請碼');
  const v = inv.data();
  if (v.exp.toMillis() < Date.now()) throw new Error('邀請碼已過期，請學生再產生一次');
  if (v.student === user.uid) throw new Error('這是你自己的邀請碼');
  // 會員方案的學生上限：只在額度限制開啟時、而且是「新增」學生才檢查；已經有的學生、既有教練永遠不受影響
  try {
    const M = window.TL_MEMBER;
    if (M && !M.state().loaded) await Promise.race([memberP || loadMembership(), new Promise(r => setTimeout(r, 4000))]); // 剛打開網站就按邀請連結：先等會員設定讀完（最多 4 秒，讀不到就照原本流程）
    // 額度限制關閉（正式環境現在的狀態）時，完全不多讀任何文件
    const already = M?.quotaOn() ? await getDoc(ref('links', `${v.student}_${user.uid}`)).then(d => d.exists(), () => false) : true; // 還不是教練時，規則會拒絕讀這份文件＝不存在
    if (M?.quotaOn() && !already) {
      const n = (await myLinks('coach').catch(() => null))?.length;
      const r = n == null ? { ok: true } : M.canAddStudent(n);
      if (!r.ok) throw Object.assign(new Error(`你的教練方案最多管理 ${r.cap} 位學生，已經有 ${n} 位`), { code: 'student_cap' });
    }
  } catch (e) { if (e.code === 'student_cap') throw e; console.warn('membership cap check', e); }
  await setDoc(ref('links', `${v.student}_${user.uid}`), { student: v.student, coach: user.uid, studentName: v.name || '', coachName: user.displayName || '教練', code, at: serverTimestamp() });
  return v.name || '學生';
}
const myLinks = async field => (await getDocs(query(collection(db, 'links'), where(field, '==', user.uid)))).docs.map(d => ({ id: d.id, ...d.data() }));

async function viewStudent(l) {
  window.TL_MEMBER?.use('coach_view_student');
  say('讀取學生數據中…');
  const s = l.student;
  const [u, g, pl, ans] = await Promise.all([getDoc(ref('users', s)), getDoc(ref('users', s, 'shared', 'garmin')), getDoc(ref('users', s, 'shared', 'plan')).catch(() => null), getDocs(collection(db, 'users', s, 'an')).catch(() => null)]);
  const data = u.exists() ? u.data().data || {} : {}, P = x => { try { return JSON.parse(x || 'null'); } catch { return null; } };
  const an = {}; ans?.forEach(d => { const v = P(d.data().j); if (v) an[d.id] = v; });
  const gd = g.exists() ? g.data() : {};
  window.ACCT_STUDENT = { uid: s, name: l.studentName || '學生' };
  document.body.classList.add('coach-view'); coachWording();
  window.ACCT_SET = P(data.settings) || {};
  window.ACCT_FEEL = P(data.feel) || {};
  const plan = (P(pl?.exists() ? pl.data().items : '[]') || []).map(x => ({ ...x, src: 'coach' }));
  const pub = { siteTitle: S.cfg?.siteTitle, proxyUrl: S.cfg?.proxyUrl, races: [] };
  applyData(pub, P(gd.acts) || [], plan, { garminSyncedAt: gd.syncedAt, browser: true }, P(gd.well) || [], { an, base: P(data.baseHist) || [] });
  S.statusText = `教練模式 · 正在看 ${window.ACCT_STUDENT.name} 的數據`; $q('#syncInfo').textContent = S.statusText;
  $q('#stuBar')?.remove(); ensureStudentsTab(); syncNav();
  window.closeSheet?.();
  if (!(P(gd.acts) || []).length) say(`${window.ACCT_STUDENT.name} 的帳號裡還沒有訓練紀錄。請他打開 TRI LOG，讓 Garmin 同步一次就會出現。`);
}
/* 教練看學生：畫面上的「你」改成「他」（那是學生的數字，不是教練的） */
let wordObs = null;
function coachWording() {
  if (wordObs) return;
  const skip = 'input,textarea,script,style,.t,[data-keep]';
  const fix = root => {
    const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, { acceptNode: n => n.data.includes('你') && !n.parentElement?.closest(skip) ? 1 : 2 });
    const list = []; while (w.nextNode()) list.push(w.currentNode);
    for (const n of list) n.data = n.data.replace(/你自己/g, '他自己').replace(/你/g, '他');
  };
  const main = document.querySelector('main'); if (!main) return;
  fix(main);
  wordObs = new MutationObserver(ms => { if (!window.ACCT_STUDENT) return; for (const m of ms) for (const n of m.addedNodes) { if (n.nodeType === 1) fix(n); else if (n.nodeType === 3 && n.parentElement) fix(n.parentElement); } });
  wordObs.observe(main, { childList: true, subtree: true });
}
function studentBar() {
  let b = $q('#stuBar'); if (!b) { b = document.createElement('div'); b.id = 'stuBar'; document.body.appendChild(b); }
  b.innerHTML = `<span>教練模式 · 正在看 <b>${escH(window.ACCT_STUDENT.name)}</b></span><span style="display:flex;gap:6px"><button id="stuSwitch">學生清單</button><button id="stuBack">回到我自己</button></span>`;
  $q('#stuSwitch').onclick = () => openCoachHome();
  $q('#stuBack').onclick = () => { sessionStorage.removeItem('trilog.chSeen'); location.reload(); };
}
async function studentPlanWrite(mutate) {
  const r = ref('users', window.ACCT_STUDENT.uid, 'shared', 'plan');
  const next = await runTransaction(db, async tx => {
    const cur = await tx.get(r); let list = []; try { list = JSON.parse(cur.exists() ? cur.data().items : '[]') || []; } catch {}
    const out = mutate(list); tx.set(r, { items: JSON.stringify(out), by: user.uid, updatedAt: serverTimestamp() }); return out;
  });
  S.plan = next.map(x => ({ ...x, src: 'coach' })); window.renderAll?.();
}
function hookCoachWrites() {
  const up = window.upsertPlan, rm = window.removePlan, sync = window.syncNow;
  window.upsertPlan = async p => { if (!window.ACCT_STUDENT) return up(p); await studentPlanWrite(l => [...l.filter(x => x.id !== p.id), { ...p, src: 'manual' }]); say(`已存進 ${window.ACCT_STUDENT.name} 的課表，他馬上看得到`); };
  window.removePlan = async p => { if (!window.ACCT_STUDENT) return rm(p); await studentPlanWrite(l => l.filter(x => x.id !== p.id)); say('已刪除'); };
  window.syncNow = (...a) => window.ACCT_STUDENT ? viewStudent({ student: window.ACCT_STUDENT.uid, studentName: window.ACCT_STUDENT.name }) : sync(...a);
  const rb = $q('#refreshBtn'), old = rb?.onclick; if (rb) rb.onclick = e => window.ACCT_STUDENT ? window.syncNow() : old?.(e);
  document.addEventListener('click', e => { if (e.target.id === 'wlCoachAcct') openAccount(); });
}


/* ---------- 教練：學生總覽（一個學生一張卡） ---------- */
function stuSummary(l, u, g, pl) {
  const P = x => { try { return JSON.parse(x || 'null'); } catch { return null; } };
  const data = u?.exists() ? u.data().data || {} : {}, gd = g?.exists() ? g.data() : {};
  const acts = (P(gd.acts) || []).map(fixTime).sort((a, b) => b.start.localeCompare(a.start)), plan = (P(pl?.exists() ? pl.data().items : '[]') || []);
  const t = todayStr(), ws = weekStart(t), we = addDays(ws, 6);
  // 用學生自己的能力設定算 TSS
  const keep = [window.ACCT_STUDENT, window.ACCT_SET, S.base]; window.ACCT_STUDENT = { uid: l.student }; window.ACCT_SET = P(data.settings) || {}; S.base = P(data.baseHist) || [];
  let o;
  try {
    const used = new Set(), match = p => { const ok = [p.sport, ...(p.alt || [])]; const a = acts.find(x => x.date === p.date && !used.has(x.id) && ok.includes(x.sport)); if (a) used.add(a.id); return a; };
    const wk = plan.filter(p => p.sport !== 'rest' && p.date >= ws && p.date <= we).sort((a, b) => (a.date + (a.time || '')).localeCompare(b.date + (b.time || '')));
    let g2 = 0, y = 0, r = 0;
    const doneIds = new Set();
    for (const p of wk) { const a = match(p); if (a) { doneIds.add(p.id); const m = +p.mins, q = m ? a.moving / 60 / m : 1; if (q >= .8 && q <= 1.2) g2++; else if (q >= .5 && q <= 1.5) y++; else r++; } else if (p.date < t) r++; }
    const next = plan.filter(p => p.sport !== 'rest' && (p.date > t || (p.date === t && !doneIds.has(p.id)))).sort((a, b) => (a.date + (a.time || '')).localeCompare(b.date + (b.time || '')))[0];
    const daily = {}; for (const a of acts) daily[a.date] = (daily[a.date] || 0) + tss(a);
    const first = acts.map(a => a.date).sort()[0] || t, pm = pmcRun(daily, first, t).at(-1) || { ctl: 0, atl: 0 }, { ctl, atl } = pm; // 和學生總覽同一套算法、同一個起點
    const due = wk.filter(p => p.date < t || doneIds.has(p.id)); // 已到期：今天以前，或今天已經練了
    o = { n: wk.length, done: doneIds.size, due: due.length, dueDone: due.filter(p => doneIds.has(p.id)).length, g: g2, y, r, last: acts[0], next, ctl, atl, tsb: ctl - atl, synced: gd.syncedAt, photo: u?.exists() ? u.data().photo : '' };
  } finally { [window.ACCT_STUDENT, window.ACCT_SET, S.base] = keep; }
  return o;
}
/* ---------- 教練：下方「學生」分頁（學生清單） ---------- */
const STU_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="9" cy="8" r="3"/><path d="M3 19c.6-3 2.9-4.6 6-4.6s5.4 1.6 6 4.6"/><circle cx="17" cy="9" r="2.4"/><path d="M16.5 14.6c2.4.2 4 1.6 4.5 4.4"/></svg>';
function ensureStudentsTab() {
  ensureSettingsTab();
  if (!$q('#tab-students')) $q('main')?.insertAdjacentHTML('beforeend', '<section id="tab-students" class="tab"></section>');
  if (!$q('nav.bottom [data-tab="students"]')) $q('nav.bottom')?.insertAdjacentHTML('beforeend', `<button data-tab="students">${STU_ICON}學生</button><button data-tab="self">${ME_ICON}自己</button>`);
}
/* ---------- 下方分頁：一般選手「總覽 課表 紀錄 分析 目標 設定」；有學生的教練「學生 自己 設定」，自己／學生的頁面用上方小分頁切換 ---------- */
const SET_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/></svg>';
const ME_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="8" r="3.5"/><path d="M5 20c.8-3.6 3.6-5.5 7-5.5s6.2 1.9 7 5.5"/></svg>';
const SUBS = [['home', '總覽'], ['plan', '課表'], ['log', '紀錄'], ['stats', '分析'], ['goal', '目標']];
function ensureSettingsTab() {
  if (!$q('#tab-settings')) $q('main')?.insertAdjacentHTML('beforeend', '<section id="tab-settings" class="tab"></section>');
  if (!$q('nav.bottom [data-tab="settings"]')) $q('nav.bottom')?.insertAdjacentHTML('beforeend', `<button data-tab="settings">${SET_ICON}設定</button>`);
  if (!$q('#subnav')) $q('header.top')?.insertAdjacentHTML('afterend', '<div id="subnav" role="tablist"></div>');
}
function curSection() { return document.querySelector('main .tab.active')?.id?.slice(4) || 'home'; }
function syncNav() {
  const coach = !!window.ACCT_COACH, sec = curSection(), sub = SUBS.some(([k]) => k === sec);
  document.body.classList.toggle('coach-nav', coach);
  document.body.classList.toggle('sub-on', coach && sub);
  if (!coach) return;
  document.body.style.setProperty('--subtop', ($q('header.top')?.offsetHeight || 64) + 'px');
  const key = sub ? (window.ACCT_STUDENT ? 'students' : 'self') : sec;
  document.querySelectorAll('nav.bottom button').forEach(b => b.classList.toggle('active', b.dataset.tab === key));
  const list = window.ACCT_STUDENT ? [SUBS[1], SUBS[0], ...SUBS.slice(2)] : SUBS; // 看學生時課表排第一
  $q('#subnav').innerHTML = list.map(([k, n]) => `<button data-sub="${k}" class="${k === sec ? 'on' : ''}">${n}</button>`).join('');
}
let lastOwnSub = 'home';
window.goSection = function goSection(name) {
  if (!window.ACCT_COACH) { document.querySelector(`nav.bottom [data-tab="${name}"]`)?.click(); return; }
  document.querySelectorAll('main .tab').forEach(s => s.classList.toggle('active', s.id === 'tab-' + name));
  if (!window.ACCT_STUDENT && SUBS.some(([k]) => k === name)) lastOwnSub = name;
  syncNav();
  if (name === 'stats') window.renderStats?.();
  if (name === 'students') renderStudentsTab();
  if (name === 'settings') renderSettingsTab();
  window.scrollTo(0, 0);
};
window.ACCT_BACK_SELF = () => backToSelf().then(() => goSection('home'));
async function backToSelf() { // 不用重新整理：把畫面換回自己的資料
  window.ACCT_STUDENT = null; window.ACCT_SET = null; window.ACCT_FEEL = null;
  document.body.classList.remove('coach-view');
  await window.load?.();
}
document.addEventListener('click', e => {
  const s = e.target.closest('#subnav [data-sub]'); if (s) return goSection(s.dataset.sub);
  const b = e.target.closest('nav.bottom button'); if (!b) return;
  const t = b.dataset.tab;
  if (t === 'settings') { if (window.ACCT_COACH) goSection('settings'); else renderSettingsTab(); }
  else if (t === 'students') goSection('students');
  else if (t === 'self') { if (window.ACCT_STUDENT) backToSelf().then(() => goSection('home')); else goSection(lastOwnSub); }
});
async function openCoachHome(auto) {
  const studs = await myLinks('coach').catch(() => null);
  if (!studs?.length) { if (!auto) say(studs ? '還沒有學生。請學生在他的 TRI LOG 產生邀請連結傳給你。' : '學生名單讀取失敗，請稍後再試'); return; }
  ensureStudentsTab(); window.closeSheet?.(); goSection('students');
}
/* 設定分頁：外觀、資料同步、行事曆、能力基準、我的帳號（教練、學生、登出） */
function renderSettingsTab() {
  ensureSettingsTab();
  const el = $q('#tab-settings'); el.innerHTML = '<div class="card set-card" id="setA"></div><div class="card set-card" id="setB"></div><div class="ver-info small muted" id="verInfo">版本 ' + (window.APP_VERSION || '') + '</div>';
  showVersion();
  const real = window.openSheet;
  try {
    window.openSheet = h => { $q('#setA').innerHTML = h; }; window.openAppSettings?.();
    garminBlock($q('#setA'));
    window.openSheet = h => { $q('#setB').innerHTML = h; }; openAccount();
  } finally { window.openSheet = real; }
  const acHome = $q('#acHome'); if (acHome) acHome.onclick = () => openCoachHome();
}
/* 設定頁最下方：版本號、部署時間、Git Commit 短碼（version.json 由 Vercel 部署時產生） */
let verCache = null;
async function showVersion() {
  const box = $q('#verInfo'); if (!box) return;
  try { verCache = verCache || await fetch('version.json?t=' + Date.now(), { cache: 'no-store' }).then(r => r.ok ? r.json() : null); } catch { verCache = null; }
  const v = verCache, t = v?.builtAt ? new Date(v.builtAt).toLocaleString('zh-TW', { timeZone: 'Asia/Taipei', year: 'numeric', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false }) : '';
  box.innerHTML = `版本 <b>${escH(window.APP_VERSION || '')}</b>${v?.commit ? ` · Commit <code>${escH(v.commit)}</code>` : ''}${t ? ` · 部署 ${escH(t)}（台灣時間）` : ''}${v ? '' : ' · 部署資訊讀不到'}`;
}
let stuRendering = 0;
async function renderStudentsTab() {
  ensureStudentsTab();
  const el = $q('#tab-students'), my = ++stuRendering;
  if (!el.innerHTML) el.innerHTML = '<div class="card"><div class="empty">讀取學生中…</div></div>';
  const studs = await myLinks('coach').catch(() => null);
  if (my !== stuRendering) return;
  if (!studs) { el.innerHTML = '<div class="card"><div class="empty">學生名單讀取失敗。<button class="btn ghost" id="stRetry" style="margin-left:8px">重試</button></div></div>'; $q('#stRetry').onclick = renderStudentsTab; return; }
  const cur = window.ACCT_STUDENT?.uid;
  el.innerHTML = `<div class="st-top"><h1>我的學生 <small>${studs.length} 位</small></h1></div>
    <div class="ch-list">${studs.map(l => `<div class="ch-card${l.student === cur ? ' on' : ''}" data-chs="${escH(l.id)}"><div class="ch-body"><div class="ch-h"><span class="ch-av">${escH((l.studentName || '學')[0])}</span><b>${escH(l.studentName || '學生')}</b><small class="muted">讀取中…</small></div></div>
      <div class="ch-act"><button class="btn" data-chp="${escH(l.id)}">${l.student === cur ? '正在看 · ' : ''}看課表、排課</button><button class="btn ghost" data-chv="${escH(l.id)}">總覽</button></div></div>`).join('')}</div>
    <p class="small muted" style="margin-top:14px;line-height:1.6">長條顏色：綠＝時間在課表的 80–120%、黃＝差一點、紅＝沒練或差很多。「完成」算的是有練到的堂數；「到今天」只算今天以前到期的課。<br>要新增學生：請學生在他自己的 TRI LOG 產生邀請連結傳給你，你點連結就加進來了。</p>`;
  const open = (id, tab) => { const l = studs.find(x => x.id === id); if (!l) return; if (l.student === cur) return goSection(tab);
    viewStudent(l).then(() => goSection(tab)).catch(e => say('讀取失敗：' + (e.code || e.message))); };
  el.querySelectorAll('[data-chv]').forEach(b => b.onclick = () => open(b.dataset.chv, 'home'));
  el.querySelectorAll('[data-chp]').forEach(b => b.onclick = () => open(b.dataset.chp, 'plan'));
  el.querySelectorAll('.ch-body').forEach(b => b.onclick = () => open(b.parentElement.dataset.chs, 'plan'));
  const SP2 = typeof SPORTS !== 'undefined' ? SPORTS : {};
  await Promise.all(studs.map(async l => {
    const card = el.querySelector(`[data-chs="${CSS.escape(l.id)}"] .ch-body`);
    try {
      const s = l.student, [u, g, pl] = await Promise.all([getDoc(ref('users', s)), getDoc(ref('users', s, 'shared', 'garmin')), getDoc(ref('users', s, 'shared', 'plan'))]);
      const o = stuSummary(l, u, g, pl), w = x => o.n ? x / o.n * 100 : 0;
      const st = o.tsb < -30 ? ['很累，留意恢復', 'bad'] : o.ctl > 5 && o.atl / o.ctl > 1.5 ? ['負荷上升太快', 'warn'] : o.tsb > 25 ? ['休息偏多', 'muted'] : ['狀態正常', 'good'];
      const sp = a => (SP2[a.sport] || {}).name || a.sport, hm = m => { m = Math.round(m); return m >= 60 ? `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}` : `${m} 分`; };
      const ago = o.last ? Math.round((Date.parse(todayStr()) - Date.parse(o.last.date)) / 864e5) : null;
      card.innerHTML = `<div class="ch-h">${o.photo ? `<span class="ch-av" style="background-image:url('${encodeURI(o.photo)}')"></span>` : `<span class="ch-av">${escH((l.studentName || '學')[0])}</span>`}<b>${escH(l.studentName || '學生')}</b><span class="ch-st ${st[1]}">${st[0]}</span></div>
        <div class="ch-row"><span class="k">本週課表</span><span class="ch-bar"><i class="g" style="width:${w(o.g)}%"></i><i class="y" style="width:${w(o.y)}%"></i><i class="r" style="width:${w(o.r)}%"></i></span><b>${o.n ? `完成 ${o.done}/${o.n} 堂` : '未排課'}</b></div>
        ${o.n ? `<div class="ch-sub muted">到今天 ${o.due ? `${o.dueDone}/${o.due} 堂` : '還沒有到期的課'}</div>` : ''}
        <div class="ch-g"><div><span class="k">最近訓練</span>${o.last ? `<b>${md(o.last.date)} ${escH(sp(o.last))} ${hm(o.last.moving / 60)}</b><small class="${ago > 3 ? 'warn' : 'muted'}">${ago === 0 ? '今天' : ago + ' 天前'}</small>` : '<b>–</b>'}</div>
          <div><span class="k">下一堂</span>${o.next ? `<b>${md(o.next.date)} ${escH(o.next.title)}</b><small class="muted">${escH([o.next.time, o.next.mins ? hm(o.next.mins) : ''].filter(Boolean).join(' · '))}</small>` : '<b class="warn">還沒排</b>'}</div>
          ${(F => `<div><span class="k">體能 CTL</span><b>${F.ctl}</b></div><div><span class="k">狀態 TSB</span><b>${F.op === '≈' ? '≈ ' : ''}${F.tsb}</b><small class="muted">疲勞 ${F.atl}</small></div>`)(pmcFmt(o, 1))}</div>`;
    } catch (e) { card.querySelector('small').textContent = '讀取失敗：' + (e.code || e.message); }
  }));
}

async function openAccount() {
  window.openSheet(`<h3>我的帳號</h3><p class="small muted" style="line-height:1.7">${escH(user.displayName || '')}<br>${escH(user.email || '')}</p>
    <p class="small muted" style="line-height:1.7">Garmin 連動、訓練和恢復數據、課表、能力基準、RPE 感覺會自動存到這個帳號，換手機登入就會回來。照片和 PDF 附件存在這支手機，700 KB 以內的另外備份到帳號。外觀（深淺色）只套用在這支手機。Garmin 連動的授權只有你自己讀得到，教練也看不到。</p>
    <h2 style="font-size:15px;margin:16px 0 6px">我是選手：我的教練</h2><div id="acCoaches" class="small muted">讀取中…</div>
    <p class="small muted" style="line-height:1.7;margin:6px 0 0">要讓教練看你的資料：你產生邀請連結傳給教練，教練點連結就加入了。</p>
    <div class="row-btns"><button class="btn" id="acInvite">產生邀請連結給我的教練</button></div>
    <h2 style="font-size:15px;margin:18px 0 6px">我是教練：我的學生 <button class="btn ghost" id="acHome" style="float:right;margin-top:-6px;padding:4px 10px;font-size:13px">學生總覽</button></h2><div id="acStudents" class="small muted">讀取中…</div>
    <p class="small muted" style="line-height:1.7;margin:6px 0 0">要看學生的資料：請<b>學生</b>在他自己的 TRI LOG 產生邀請連結傳給你，你點連結就好（不要自己產生邀請碼）。</p>
    <form class="form" id="acJoinF" style="grid-template-columns:1fr auto;margin-top:8px"><label>或輸入學生給你的邀請碼<input id="acCode" autocomplete="off" autocapitalize="characters" placeholder="8 個英文或數字"></label><button class="btn" id="acJoin" style="align-self:end">加入</button></form>
    <div class="row-btns" style="margin-top:18px"><button class="btn danger" id="acOut">登出</button><button class="btn ghost" data-close>關閉</button></div>
    <p class="small" style="margin-top:22px"><button class="link" id="acDel" style="color:var(--bad)">刪除帳號和所有資料</button></p>`);
  const renderLinks = async () => {
    const [coaches, studs] = await Promise.all([myLinks('student'), myLinks('coach')]);
    setCoaches(coaches); setStudents(studs);
    $q('#acCoaches').innerHTML = coaches.length ? coaches.map(l => `<div class="ac-row"><span>${escH(l.coachName)}</span><button class="btn ghost" data-unlink="${escH(l.id)}">移除</button></div>`).join('') : '目前尚未有教練。';
    $q('#acStudents').innerHTML = studs.length ? studs.map(l => `<div class="ac-row"><button class="ac-stu" data-stu="${escH(l.id)}">🏃 ${escH(l.studentName || '學生')}</button><button class="btn ghost" data-unlink="${escH(l.id)}">移除</button></div>`).join('') : '還沒有學生。';
    document.querySelectorAll('[data-unlink]').forEach(b => b.onclick = async () => {
      if (!b.dataset.sure) { b.dataset.sure = 1; b.textContent = '確定移除？'; return; }
      try { await deleteDoc(ref('links', b.dataset.unlink)); say('已移除'); renderLinks(); } catch (e) { say('移除失敗：' + (e.code || e.message)); }
    });
    document.querySelectorAll('[data-stu]').forEach(b => b.onclick = () => viewStudent(studs.find(l => l.id === b.dataset.stu)).catch(e => say('讀取失敗：' + (e.code || e.message))));
  };
  $q('#acHome').onclick = () => { window.closeSheet?.(); openCoachHome(); };
  renderLinks().catch(e => { $q('#acCoaches').textContent = '讀取失敗：' + (e.code || e.message); $q('#acStudents').textContent = ''; });
  $q('#acInvite').onclick = async () => {
    const b = $q('#acInvite'); b.disabled = true;
    try {
      const code = await makeInvite(), url = `https://tri.kangyuzt.com/beta/?invite=${code}`;
      const msg = window.LANG === 'en' ? `I'm inviting you to be my coach on TRI LOG. Open the link below and sign in with Google to see my training data and plan my sessions:\n\n${url}\n\n(valid for 7 days)` : `我在 TRI LOG 邀請你當我的教練。點下面的連結、用 Google 登入，就能看我的訓練數據、幫我排課表：\n\n${url}\n\n（7 天內有效）`;
      window.openSheet(`<h3>邀請我的教練</h3><p class="small muted" style="line-height:1.7;margin:0 0 8px">這是讓教練看<b>你</b>的資料用的。如果你是教練，這個不用按，要請學生產生後傳給你。</p><div class="ac-code">${code}</div><p class="small muted" style="line-height:1.7">7 天內有效。把下面這段傳給你的教練：</p><div class="note" style="white-space:pre-wrap;word-break:break-all">${escH(msg)}</div>
        <div class="row-btns"><button class="btn" id="acCopy">複製訊息</button><button class="btn ghost" id="acShare">分享</button><button class="btn ghost" data-close>關閉</button></div>`);
      $q('#acCopy').onclick = () => navigator.clipboard.writeText(msg).then(() => say('已複製'), () => say('複製失敗，請長按選取'));
      $q('#acShare').onclick = () => navigator.share ? navigator.share({ text: msg }).catch(() => {}) : say('這個瀏覽器不能直接分享，請用複製');
    } catch (e) { b.disabled = false; say('產生失敗：' + (e.code || e.message)); }
  };
  $q('#acJoinF').onsubmit = async e => {
    e.preventDefault(); const b = $q('#acJoin'); b.disabled = true;
    try { const n = await joinByCode($q('#acCode').value); loadLinks(); window.closeSheet?.(); await openCoachHome(); say(`已成為 ${n} 的教練 ✓ 點他就能看數據`); }
    catch (err) { say(err.code === 'permission-denied' ? '邀請碼不對或已過期' : err.message); }
    b.disabled = false;
  };
  $q('#acDel').onclick = () => openDeleteAccount();
  $q('#acOut').onclick = async () => {
    ready = false;
    gOAuth = null;
    for (const k of [...Object.values(K), 'trilog.garminToken', 'trilog.migrated', 'trilog.gpush', 'trilog.gLink', 'trilog.gCursor', 'trilog.gFiles']) rawDel.call(localStorage, k);
    try { indexedDB.deleteDatabase('trilog'); indexedDB.deleteDatabase('trilog-an'); } catch {}
    await signOut(auth); location.reload();
  };
}

/* ---------- 刪除帳號（Google Play 規定 App 裡要能刪帳號）：雲端資料、教練連結、Garmin 連結、登入帳號全部刪掉 ---------- */
function openDeleteAccount() {
  window.openSheet(`<h3>刪除帳號</h3>
    <p class="small" style="line-height:1.7">這會<b>永久刪除</b> ${escH(user.email || '')} 在 TRI LOG 的所有資料，刪了就救不回來：</p>
    <ul class="small" style="line-height:1.8;padding-left:18px;margin:6px 0 10px">
      <li>訓練紀錄、睡眠恢復數據、手錶檔案分析</li><li>課表、能力設定、賽事目標、照片與 PDF</li>
      <li>和教練、學生的連結（對方也會看不到你）</li><li>Garmin 連結（TRI LOG 這邊會中斷，Garmin 帳號本身不受影響）</li><li>你的 TRI LOG 登入帳號</li></ul>
    <p class="small muted" style="line-height:1.7">還沒用掉的教練邀請碼會在 7 天內自動失效。Garmin Connect 裡的原始紀錄不會被刪。</p>
    <div class="row-btns"><button class="btn danger" id="delGo">永久刪除</button><button class="btn ghost" data-close>取消</button></div>`);
  $q('#delGo').onclick = async e => {
    const b = e.target;
    if (!b.dataset.sure) { b.dataset.sure = 1; b.textContent = '確定永久刪除？再按一次'; return; }
    b.disabled = true; b.textContent = '刪除中…';
    try { await deleteAccountNow(); }
    catch (err) { deleting = false; ready = true; b.disabled = false; b.textContent = '永久刪除'; delete b.dataset.sure; say('刪除沒完成：' + (err.code === 'auth/popup-closed-by-user' ? '需要重新登入確認身分才能刪除，請再試一次' : (err.code || err.message))); }
  };
}
async function deleteAccountNow() {
  const uid = user.uid;
  deleting = true; ready = false; Object.values(timers).forEach(clearTimeout); // 停掉背景同步，免得刪到一半又被寫回去
  // 1. 先確認身分（Google 規定登入太久要重新確認才能刪帳號）
  try { await user.getIdToken(true); } catch {}
  // 2. Garmin：請轉送站刪掉暫存的資料，並跟 Garmin 解除連結
  try { const tok = await gAccess(); if (tok) await fetch(GW() + '/garmin/forget', { method: 'POST', headers: { Authorization: 'Bearer ' + tok } }); } catch {}
  try { if (gOAuth?.refresh) await gApi('DELETE', '/wellness-api/rest/user/registration'); } catch {}
  // 3. 教練、學生連結
  for (const f of ['student', 'coach']) { const q = await getDocs(query(collection(db, 'links'), where(f, '==', uid))).catch(() => null); for (const d of q?.docs || []) await deleteDoc(d.ref).catch(() => {}); }
  // 4. 自己的所有雲端資料
  for (const c of ['an', 'files', 'private', 'shared']) {
    const q = await getDocs(collection(db, 'users', uid, c)).catch(() => null), docs = q?.docs || [];
    for (let i = 0; i < docs.length; i += 400) { const b = writeBatch(db); docs.slice(i, i + 400).forEach(d => b.delete(d.ref)); await b.commit(); }
  }
  await deleteDoc(ref('users', uid));
  // 5. 登入帳號（太久沒登入時先跳 Google 視窗確認一次）
  try { await deleteUser(user); }
  catch (e) { if (e.code !== 'auth/requires-recent-login') throw e; await reauthenticateWithPopup(user, new GoogleAuthProvider()); await deleteUser(user); }
  // 6. 清掉這支手機上的資料
  ready = false; gOAuth = null;
  try { localStorage.clear(); sessionStorage.clear(); indexedDB.deleteDatabase('trilog'); indexedDB.deleteDatabase('trilog-an'); } catch {}
  location.replace('/delete-account.html?done=1');
}
window.ACCT_DELETE = () => user && openDeleteAccount();

/* ---------- 登入畫面 ---------- */
const css = `
#coachHome { position: fixed; inset: 0; z-index: 15; background: var(--bg); overflow-y: auto; padding: calc(16px + env(safe-area-inset-top)) 14px 40px; }
body.ch-open { overflow: hidden; }
.ch-in { max-width: 980px; margin: 0 auto; }
.ch-logo img { width: 115px; height: auto; margin-bottom: 18px; }
.ch-top { display: flex; align-items: center; justify-content: space-between; margin-bottom: 14px; }
.ch-top h1 { font-size: 22px; margin: 0; } .ch-top h1 small { font-size: 14px; color: var(--text-secondary); font-weight: 500; }
.ch-list { display: grid; grid-template-columns: repeat(auto-fill, minmax(300px, 1fr)); gap: 12px; }
.ch-card { text-align: left; background: var(--surface-1); border: 1px solid var(--line); border-radius: 16px; padding: 14px; cursor: pointer; display: flex; flex-direction: column; gap: 12px; color: inherit; font: inherit; }
.ch-card:hover { border-color: var(--accent); }
.ch-h { display: flex; align-items: center; gap: 10px; } .ch-h b { font-size: 17px; }
.ch-av { width: 38px; height: 38px; border-radius: 50%; background: var(--surface-2) center/cover; display: grid; place-items: center; font-weight: 800; flex: none; }
.ch-st { margin-left: auto; font-size: 12px; font-weight: 700; padding: 3px 9px; border-radius: 999px; background: var(--surface-2); }
.ch-st.good { color: var(--good); } .ch-st.warn { color: var(--warn); } .ch-st.bad { color: var(--bad); } .ch-st.muted { color: var(--text-secondary); }
.ch-row { display: flex; align-items: center; gap: 10px; font-size: 13px; }
.ch-row .k, .ch-g .k { font-size: 12px; color: var(--text-secondary); }
.ch-sub { font-size: 12px; margin: -4px 0 2px; text-align: right; }
.ch-bar { flex: 1; height: 8px; border-radius: 4px; background: var(--surface-2); display: flex; overflow: hidden; }
.ch-bar i { display: block; height: 100%; } .ch-bar .g { background: var(--good); } .ch-bar .y { background: #e0b400; } .ch-bar .r { background: var(--bad); }
.ch-g { display: grid; grid-template-columns: 1fr 1fr; gap: 10px 12px; }
.ch-g > div { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
.ch-g b { font-size: 14px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.ch-g small { font-size: 11px; } .ch-g .warn { color: var(--warn); }

#acct{position:fixed;inset:0;z-index:90;background:var(--bg);display:flex;align-items:center;justify-content:center;padding:24px 22px calc(32px + env(safe-area-inset-bottom));overflow:auto}
#acct .box{width:100%;max-width:360px;text-align:center}
#acct h1{margin:0 0 18px;display:flex;justify-content:center}#acct h1 img{width:150px;height:auto}
#acct p{color:var(--text-secondary);line-height:1.7;font-size:14px}
#acct .sso{display:flex;align-items:center;justify-content:center;gap:10px;width:100%;border:0;border-radius:12px;padding:14px;font-size:16px;font-weight:600;margin-top:12px;cursor:pointer;background:#fff;color:#1f1f1f}
#acct .err{color:#f08a8b;font-size:13px;min-height:18px;margin-top:12px}
#acct .priv{font-size:12px;line-height:1.8;color:var(--text-secondary);text-align:left;background:var(--surface-1);border:1px solid var(--line);border-radius:12px;padding:10px 12px;margin-top:14px}
#acct .priv b{color:var(--text-primary)}
#acctBtn{width:34px;height:34px;border-radius:50%;border:1px solid var(--surface-2);background:var(--surface-2) center/cover;color:var(--text-primary);font-weight:700;margin-left:8px;flex:none}
.top{gap:4px}.top>div:first-child{flex:1}
.ac-row{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:6px 0;border-top:1px solid var(--line)}.ac-row:first-child{border-top:0}
.ac-row span{color:var(--text-primary);font-size:14px}.ac-row .btn{padding:6px 10px;font-size:12px}
.ac-stu{background:none;border:0;color:var(--text-primary);font-size:15px;font-weight:700;padding:6px 0;text-align:left;flex:1}
.ac-code{font-family:'Barlow Condensed',monospace;font-size:44px;letter-spacing:6px;text-align:center;font-weight:700;background:var(--surface-2);border-radius:14px;padding:12px;margin:10px 0;user-select:all}
.coach-line{display:flex;align-items:center;gap:10px;width:100%;text-align:left;background:var(--surface-1);border:1px solid var(--line);border-radius:12px;padding:10px 12px;margin:0 0 12px;color:var(--text-primary);font-size:14px;cursor:pointer}
.coach-line .cl-ic{display:grid;place-items:center;width:20px;height:20px;flex:none}.coach-line .cl-ic svg{width:20px;height:20px;fill:none;stroke:currentColor;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round}.coach-line .cl-t{flex:1}.coach-line .cl-t b{font-weight:700}
.coach-line .cl-go{font-size:12px;color:var(--accent);font-weight:700;white-space:nowrap}
.coach-line.none .cl-t{color:var(--text-secondary)}.coach-line.none .cl-ic{color:var(--text-secondary)}
/* 下方分頁的順序；教練：學生、自己、設定 */
nav.bottom [data-tab="students"]{order:20}nav.bottom [data-tab="self"]{order:21}nav.bottom [data-tab="settings"]{order:22}
body.coach-nav nav.bottom [data-tab="home"],body.coach-nav nav.bottom [data-tab="plan"],body.coach-nav nav.bottom [data-tab="log"],body.coach-nav nav.bottom [data-tab="stats"],body.coach-nav nav.bottom [data-tab="goal"]{display:none}
#subnav{display:none}
body.sub-on #subnav{display:flex;gap:6px;position:sticky;top:var(--subtop,64px);z-index:5;padding:8px 12px;background:var(--bg);border-bottom:1px solid var(--line);overflow-x:auto}
#subnav button{flex:1;min-width:58px;border:0;border-radius:999px;padding:7px 10px;font-size:13px;font-weight:700;background:var(--surface-2);color:var(--text-secondary);white-space:nowrap}
#subnav button.on{background:var(--brand-lime);color:var(--on-lime)}
#tab-settings .set-card{padding-top:6px}#tab-settings .grab,#tab-settings [data-close]{display:none}
#tab-settings h3{font-size:20px;margin:10px 0 12px}
#tab-students .st-top h1{font-size:22px;margin:6px 2px 12px}#tab-students .st-top small{font-size:13px;color:var(--text-secondary);font-weight:600}
.st-me{display:flex;align-items:center;gap:12px;width:100%;text-align:left;background:var(--surface-1);border:1px solid var(--line);border-radius:14px;padding:12px 14px;margin:0 0 12px;color:var(--text-primary)}
.st-me .st-me-t{flex:1;display:flex;flex-direction:column;line-height:1.35}.st-me small{color:var(--text-secondary);font-size:12px}
.st-me .cl-go{font-size:12px;font-weight:700;color:var(--text-secondary);white-space:nowrap}.ch-av.me{background:var(--surface-2)}
#tab-students .ch-card{display:block;cursor:default}#tab-students .ch-card.on{border-color:#5B6CFF;box-shadow:inset 0 3px 0 #5B6CFF}
#tab-students .ch-body{cursor:pointer}#tab-students .ch-act{display:flex;gap:8px;margin-top:12px}#tab-students .ch-act .btn{flex:1}
#stuBar{position:fixed;left:12px;right:12px;bottom:calc(78px + env(safe-area-inset-bottom));z-index:40;background:var(--ink);color:var(--on-ink);border-radius:10px;padding:10px 12px;font-size:13px;display:flex;align-items:center;gap:8px;justify-content:space-between;}
#stuBar>span:first-child::before{content:'';display:inline-block;width:8px;height:8px;border-radius:50%;background:#C5F800;margin-right:8px;vertical-align:1px}
body:has(#sheet.open) #stuBar{display:none}
#stuBar button{background:transparent;color:inherit;border:1px solid currentColor;border-radius:8px;padding:6px 10px;font-weight:700;white-space:nowrap}
/* 教練看學生：整頁換成藍色，一眼就知道不是自己的資料 */
body.coach-view{--brand-lime:#5B6CFF;--signal:#5B6CFF;--on-lime:#fff;--accent:#5B6CFF}
body.coach-view .top{box-shadow:inset 0 -3px 0 #5B6CFF}
body.coach-view #syncInfo{color:#8f9bff;font-weight:700}
body.coach-view #gearBtn{display:none}
body.coach-view main{padding-bottom:64px}
body.coach-view #stuBar{background:#5B6CFF;color:#fff}
body.coach-view #stuBar>span:first-child::before{background:#fff}
.coach-focus{border-color:#5B6CFF;box-shadow:inset 0 3px 0 #5B6CFF}
.coach-focus .cf-h{display:flex;align-items:center;gap:12px;margin-bottom:12px}
.coach-focus .cf-av{width:42px;height:42px;border-radius:50%;display:grid;place-items:center;background:#5B6CFF;color:#fff;font-weight:800;flex:none}
.coach-focus .cf-who{flex:1;display:flex;flex-direction:column;line-height:1.3}.coach-focus .cf-who b{font-size:18px}.coach-focus .cf-who small{color:#8f9bff;font-weight:700;font-size:12px}
.coach-focus .cf-row{display:flex;align-items:center;gap:10px;font-size:14px;margin:4px 0 8px}.coach-focus .cf-row .k{color:var(--text-secondary);font-size:13px}
.coach-focus .cf-sub2{font-size:12px;margin:-6px 0 8px;text-align:right}
.coach-focus .cf-line{font-size:14px;line-height:1.7}
.coach-focus .cf-sub{font-size:12px;color:var(--text-secondary);margin:10px 0 2px}
.coach-focus .cf-feel{font-size:14px;line-height:1.9}.coach-focus .cf-feel .muted{margin-left:4px}
.coach-focus .cf-st{font-size:12px;font-weight:700;padding:3px 9px;border-radius:999px;background:var(--surface-2)}
.coach-focus .cf-st.good{color:var(--good)}.coach-focus .cf-st.warn{color:var(--warn)}.coach-focus .cf-st.bad{color:var(--bad)}.coach-focus .cf-st.muted{color:var(--text-secondary)}`;
document.head.insertAdjacentHTML('beforeend', `<style>${css}</style>`);
const G_ICON = '<svg width="20" height="20" viewBox="0 0 48 48"><path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z"/><path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"/><path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z"/><path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z"/></svg>';
function showLogin(msg = '') {
  // IG、FB、LINE 裡的瀏覽器：Google 不允許在裡面登入
  const ua = navigator.userAgent;
  if (!msg && /FBAN|FBAV|Instagram|Messenger| Line\//i.test(ua)) msg = `你現在是在 ${/Instagram/i.test(ua) ? 'IG' : / Line\//i.test(ua) ? 'LINE' : 'FB'} 裡打開，Google 不允許在這裡登入。請點右上角「⋯」，選「用瀏覽器開啟」（iPhone 是 Safari，Android 是 Chrome）。`;
  let el = $q('#acct'); if (!el) { el = document.createElement('div'); el.id = 'acct'; document.body.appendChild(el); }
  el.innerHTML = `<div class="box">
    <h1 class="acct-logo"><img class="logo-on-dark" src="brand/trilog-logo-white.svg" width="150" height="39" alt="trilog"><img class="logo-on-light" src="brand/trilog-logo.svg" width="150" height="39" alt="trilog"></h1>
    <p>耐力運動訓練管理<br>登入後就能看到你的課表、訓練紀錄和恢復數據。</p>
    <button class="sso" id="inG">${G_ICON}用 Google 登入</button>
    <div class="err" id="inErr">${msg}</div>
    <div class="priv"><b>你的資料怎麼保存</b><br>
      · Garmin 連動、訓練數據、課表存在你自己的帳號，別人看不到。<br>
      · 你產生邀請碼給教練，教練才看得到你的訓練數據和課表；Garmin 連動的授權連教練都看不到。<br>
      · 可以隨時移除教練，或登出清掉這支手機上的資料。</div></div>`;
  el.hidden = false; document.body.classList.add('booted');
  $q('#inG').onclick = () => go(new GoogleAuthProvider());
}
async function go(provider) {
  const err = $q('#inErr'); err.textContent = '';
  try { await signInWithPopup(auth, provider); }
  catch (e) {
    if (/popup-blocked|operation-not-supported|web-storage/.test(e.code || '')) return signInWithRedirect(auth, provider);
    if (/popup-closed|cancelled-popup/.test(e.code || '')) return;
    err.textContent = e.code === 'auth/unauthorized-domain' ? '這個網址還沒開放登入' : '登入失敗，請再試一次（' + (e.code || e.message) + '）';
  }
}
function accountButton() {
  const top = $q('.top'); if (!top || $q('#acctBtn')) return;
  const b = document.createElement('button'); b.id = 'acctBtn'; b.setAttribute('aria-label', '帳號');
  if (user.photoURL) b.style.backgroundImage = `url("${encodeURI(user.photoURL)}")`; else b.textContent = (user.displayName || user.email || '?')[0];
  b.onclick = () => openAccount();
  top.appendChild(b);
}

/* ---------- 首頁上方顯示「我的教練」 ---------- */
let myCoaches = null, myStudents = [], linkErr = false;
const LS_LINKS = () => 'trilog.links.' + user.uid;
function saveLinksCache() { try { rawSet.call(localStorage, LS_LINKS(), JSON.stringify({ c: myCoaches || [], s: myStudents })); } catch {} }
function setCoaches(list) { myCoaches = list.map(l => l.coachName || '教練'); linkErr = false; saveLinksCache(); coachLine(); }
function setStudents(list) { myStudents = list.map(l => l.studentName || '學生'); saveLinksCache(); coachMode(); coachLine(); }
function coachMode() {
  const on = myStudents.length > 0, was = !!window.ACCT_COACH; window.ACCT_COACH = on; window.ACCT_STUDENT_COUNT = myStudents.length;
  if (on) ensureStudentsTab(); else { $q('nav.bottom [data-tab="students"]')?.remove(); $q('nav.bottom [data-tab="self"]')?.remove(); }
  if (on !== was) { window.renderAll?.(); if (on && !['students', 'settings'].includes(curSection()) && !window.ACCT_STUDENT) goSection(curSection()); }
  syncNav();
}
async function loadLinks(tries = 0) {
  try {
    const [cs, ss] = await Promise.all([myLinks('student'), myLinks('coach')]);
    setStudents(ss); setCoaches(cs);
  } catch (e) {
    console.warn('讀取教練／學生失敗', e);
    if (tries < 3) setTimeout(() => loadLinks(tries + 1), 4000 * (tries + 1));
    else { linkErr = true; if (myCoaches === null) myCoaches = []; coachLine(); }
  }
}
function coachLine() {
  const home = $q('#tab-home'); if (!home || myCoaches === null) return;
  $q('#coachLine')?.remove(); $q('#stuLine')?.remove();
  if (window.ACCT_STUDENT) return; // 教練正在看學生時不顯示
  if (!myCoaches.length && !linkErr) return; // 還沒有教練：邀請教練在「設定」
  if (linkErr && !myCoaches.length && !myStudents.length) {
    home.insertAdjacentHTML('afterbegin', `<button id="coachLine" class="coach-line none"><span class="cl-t">教練和學生名單讀取失敗</span><span class="cl-go">重試</span></button>`);
    $q('#coachLine').onclick = () => { linkErr = false; $q('#coachLine').querySelector('.cl-t').textContent = '讀取中…'; loadLinks(2); };
    return;
  }
  const has = myCoaches.length;
  home.insertAdjacentHTML('afterbegin', `<button id="coachLine" class="coach-line${has ? '' : ' none'}"><span class="cl-ic" aria-hidden="true">${has ? '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="8" r="3.5"/><path d="M5 20c.8-3.6 3.6-5.5 7-5.5s6.2 1.9 7 5.5"/></svg>' : '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>'}</span><span class="cl-t">${has ? `我的教練：<b>${myCoaches.map(escH).join('、')}</b>` : '目前尚未有教練'}</span><span class="cl-go">${has ? '管理' : '邀請教練'}</span></button>`);
  $q('#coachLine').onclick = () => goSection('settings');
  if (false && myStudents.length) { // 學生入口改在下方「學生」
    $q('#coachLine').insertAdjacentHTML('afterend', `<button id="stuLine" class="coach-line"><span class="cl-ic" aria-hidden="true"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="9" cy="8" r="3"/><path d="M3 19c.6-3 2.9-4.6 6-4.6s5.4 1.6 6 4.6"/><circle cx="17" cy="9" r="2.4"/><path d="M16.5 14.6c2.4.2 4 1.6 4.5 4.4"/></svg></span><span class="cl-t">我的學生：<b>${myStudents.slice(0, 3).map(escH).join('、')}${myStudents.length > 3 ? ` 等 ${myStudents.length} 位` : ''}</b></span><span class="cl-go">看學生</span></button>`);
    $q('#stuLine').onclick = () => openCoachHome();
  }
}
function hookHomeCoach() {
  const o = window.renderHome; if (typeof o !== 'function' || o.__c) return;
  const w = function (...a) { const r = o.apply(this, a); coachLine(); return r; }; w.__c = 1; window.renderHome = w;
  try { const c = JSON.parse(localStorage.getItem(LS_LINKS()) || 'null'); if (c) { myCoaches = c.c || []; myStudents = c.s || []; coachMode(); coachLine(); } } catch {}
  loadLinks();
}
/* 學生傳來的邀請連結（?invite=邀請碼）：登入後直接加入，跳到「我的學生」清單，點學生才看他的數據 */
async function acceptInvite(raw) {
  // 只取前 8 個邀請碼字元：聊天軟體有時會把連結後面的字一起算進網址
  const code = (String(raw || '').toUpperCase().match(/[A-Z0-9]{8}/) || [''])[0];
  if (!code) return say('邀請連結不完整，請學生再傳一次');
  let v = null; try { const d = await getDoc(ref('invites', code)); v = d.exists() ? d.data() : null; } catch (e) { console.warn(e); }
  if (!v) return say('找不到這個邀請碼，請學生再產生一次');
  if (v.student === user.uid) return say('這是你自己的邀請碼，要傳給教練才有用');
  const name = v.name || '學生';
  let linked = false; try { linked = (await getDoc(ref('links', `${v.student}_${user.uid}`))).exists(); } catch {}
  if (!linked) {
    if (v.exp.toMillis() < Date.now()) return say('邀請碼已過期，請學生再產生一次');
    try { await joinByCode(code); } catch (e) { return say(e.code === 'permission-denied' ? '邀請碼不對或已過期，請學生再產生一次' : '加入失敗：' + (e.code || e.message)); }
    loadLinks();
  }
  await window.APP_LOADED?.catch(() => {}); // 等網站自己的畫面載完，再打開學生清單
  window.closeSheet?.();
  await openCoachHome();
  say(linked ? `你已經是 ${name} 的教練，點他就能看數據` : `已成為 ${name} 的教練 ✓ 點他就能看數據`);
}

/* ---------- 會員方案（membership.js）：只讀新的集合，不改任何既有資料；讀不到、沒權限、逾時 → 照原本流程 ---------- */
function memberAdapter() {
  const uid = () => user.uid, D = async (...p) => { const s = await getDoc(ref(...p)); return s.exists() ? s.data() : null; };
  return {
    flags: () => D('meta', 'flags'),
    isAdmin: async () => !!(await D('admins', uid())),
    plans: async () => (await D('meta', 'plans'))?.plans || null,
    entitlements: () => D('entitlements', uid()),
    subscriptions: () => D('subscriptions', uid()),
    // 我的教練裡有沒有付費教練（只讀教練公開的「是否 PRO」，不讀教練的任何其他資料）
    coachPro: async () => { const ls = await getDocs(query(collection(db, 'links'), where('student', '==', uid()))); for (const l of ls.docs) { const p = await D('memberPub', l.data().coach).catch(() => null); if (p?.coachPro) return true; } return false; },
    usage: async () => { const d = await D('usage', uid()), m = window.TL_MEMBER.ym(); return d?.m?.[m] ? { month: m, counts: d.m[m] } : null; },
    // 只記功能代碼、日期、次數；不記任何訓練內容、健康數據、備註或金鑰
    track: async (f, o) => {
      const m = window.TL_MEMBER.ym();
      if (o.count) await setDoc(ref('usage', uid()), { m: { [m]: { [f]: increment(1) } }, at: serverTimestamp() }, { merge: true });
      if (o.event) await setDoc(ref('events', `${uid()}_${Date.now().toString(36)}`), { u: uid(), f, d: new Date(Date.now() + 8 * 3600e3).toISOString().slice(0, 10), t: serverTimestamp() });
    },
  };
}
let memberP = null;
function loadMembership() { return (memberP = loadMembership0()); }
async function loadMembership0() {
  const M = window.TL_MEMBER; if (!M || !user) return;
  const before = JSON.stringify([M.enforcing(), M.quotaOn(), M.visible()]);
  try { await M.load(memberAdapter(), user, { sandbox: !!window.TL_SANDBOX }); } catch (e) { console.warn('membership load', e); return; }
  // 會員總開關開啟後才記「最近使用時間、身份、是否連 Garmin」給後台統計（只放基本資料，不放訓練數據）；現在正式環境是關閉的，不會寫
  if (!M.off()) {
    try {
      const r = ref('members', user.uid), had = (await getDoc(r)).exists();
      await setDoc(r, { name: user.displayName || '', email: user.email || '', lastSeenAt: serverTimestamp(), roles: { athlete: true, coach: !!window.ACCT_COACH }, garminLinked: !!gOAuth?.refresh, ...(had ? {} : { firstSeenAt: serverTimestamp(), createdAt: user.metadata?.creationTime || null, source: new URLSearchParams(location.search).get('ref') || (sessionStorage.getItem('trilog.chSeen') ? 'invite' : 'direct') }) }, { merge: true });
    } catch (e) { console.info('membership member', e?.code || e); }
  }
  // 狀態有變（例如管理員打開了限制）才重畫；開關都關著時不重畫，正在操作的畫面不受影響
  if (JSON.stringify([M.enforcing(), M.quotaOn(), M.visible()]) !== before) window.renderAll?.();
}
window.ACCT_MEMBER_RELOAD = loadMembership;
// 會員方案頁用：查優惠碼（只讀這一張）、測試環境存模擬訂閱。正式網站不能寫訂閱（安全規則也只准管理員／金流後端寫）
window.ACCT_PROMO_GET = async code => { const c = String(code || '').trim().toUpperCase().replace(/[^A-Z0-9_-]/g, ''); if (!c) return null; try { const d = await getDoc(ref('promos', c)); return d.exists() ? { code: c, ...d.data() } : null; } catch { return null; } };
window.ACCT_MEMBER_SAVE_SUB = async (side, sub, note) => {
  if (!window.TL_SANDBOX) throw new Error('只有測試環境可以存模擬訂閱');
  window.__SB_BACKEND = true; // 測試環境：模擬金流後端寫入（正式環境的訂閱只由金流後端或管理員寫）
  try {
    await setDoc(ref('subscriptions', user.uid), { [side]: sub, updatedAt: serverTimestamp() }, { merge: true });
    await setDoc(ref('subscriptions', user.uid, 'history', Date.now().toString(36)), { side, plan: sub.plan, status: sub.status, cycle: sub.cycle || null, amount: sub.amount ?? null, provider: sub.provider, test: true, note: note || '', at: serverTimestamp() });
    if (side === 'coach') await setDoc(ref('memberPub', user.uid), { coachPro: window.TL_MEMBER.subActive(sub) && /pro|team|club|enterprise/.test(sub.plan) }, { merge: true });
  } finally { window.__SB_BACKEND = false; }
  await loadMembership(); window.renderAll?.();
};

/* ---------- 啟動：登入完成並取回雲端資料後，網站才開始載入 ---------- */
let started = false;
getRedirectResult(auth).catch(e => showLogin('登入失敗（' + (e.code || e.message) + '）'));
onAuthStateChanged(auth, async u => {
  user = u;
  if (!u) { ready = false; return showLogin(/[?&]code=/.test(location.search) ? 'Garmin 已同意 ✓ 請用剛才的 Google 帳號登入，登入後會自動完成連結' : /[?&]invite=/.test(location.search) ? '請用 Google 登入，登入後就會加入成為教練' : ''); }
  if (started) return;
  started = true;
  // 先等雲端資料；網路很慢時最多等 6 秒就先打開畫面（用這支手機上的資料），雲端讀完再更新
  let pulled = false;
  const pullP = pull().then(() => { window.ACCT_PULLED = true; }).catch(e => { console.warn('讀取雲端資料失敗', e); ready = true; }).finally(() => { pulled = true; }); // ACCT_PULLED：雲端設定確定讀到了，才問新使用者練哪些運動（讀失敗不問，免得舊使用者被問）
  await Promise.race([pullP, new Promise(r => setTimeout(r, 6000))]);
  $q('#acct')?.remove();
  ensureSettingsTab();
  hookCoachWrites();
  if (!pulled) window.setSync?.('正在讀取雲端資料…');
  window.__acctResolve();
  hookSettings(); hookPlanDetail(); hookHomeCoach();
  pullP.then(() => loadMembership()).catch(() => {}); // 不等它：會員資料讀不到也不影響網站
  if (!pulled) {
    await pullP;
    window.setSync?.(null);
    await window.ACCOUNT_READY; await window.load?.();
  }
  garminCallback().catch(e => console.warn(e));
  const invite = new URLSearchParams(location.search).get('invite');
  if (invite) { history.replaceState(null, '', location.pathname); sessionStorage.setItem('trilog.chSeen', '1'); say('正在加入教練…'); acceptInvite(invite).catch(e => say('加入失敗：' + (e.code || e.message))); }
  if (gOAuth?.refresh && !location.search.includes('code=')) setTimeout(() => garminSync({ quiet: true }), 1500);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState !== 'visible') return; if (gOAuth?.refresh) { if (Date.now() - gSyncAt > 10 * 60e3) garminSync({ quiet: true }); } else garminRecheck(); });
  window.addEventListener('pageshow', e => { if (e.persisted) garminRecheck(); });
  setTimeout(() => { if (!sessionStorage.getItem('trilog.chSeen') && window.ACCT_COACH && typeof mode === 'function' && mode() === 'visitor') { sessionStorage.setItem('trilog.chSeen', '1'); openCoachHome(true); } }, 1200);
  setTimeout(() => { runFitQueue(); if (getLS(K.data)) pushGarmin().catch(() => {}); }, 6000);
  if (new URLSearchParams(location.search).get('delete') === '1') { history.replaceState(null, '', location.pathname); sessionStorage.setItem('trilog.chSeen', '1'); setTimeout(openDeleteAccount, 1500); }
});
