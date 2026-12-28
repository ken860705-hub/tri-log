// TRI LOG 帳號版：Google 登入，資料存在自己的雲端帳號；可以邀請教練看自己的數據、排課表
// 只在 beta/ 頁面載入；原本的網站完全不受影響。
//
// 雲端資料（Firestore）怎麼放、誰看得到：
//   users/{uid}                 名字、能力設定、天氣地點          → 本人讀寫；本人邀請的教練只能讀
//   users/{uid}/private/keys    Garmin 金鑰                      → 只有本人（教練也看不到）
//   users/{uid}/shared/plan     課表                             → 本人和教練都能讀寫
//   users/{uid}/shared/garmin   訓練、睡眠、HRV（從手錶同步）      → 本人寫；教練只能讀
//   users/{uid}/an/{活動}        手錶檔案分析結果                  → 本人寫；教練只能讀
//   invites/{邀請碼}             學生產生，7 天內有效
//   links/{學生}_{教練}          教練用邀請碼加入後建立；學生或教練都可以刪掉（解除）
import { initializeApp } from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js';
import { getAuth, onAuthStateChanged, GoogleAuthProvider, signInWithPopup, signInWithRedirect, getRedirectResult, signOut } from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js';
import { getFirestore, doc, getDoc, setDoc, deleteDoc, updateDoc, deleteField, collection, getDocs, query, where, onSnapshot, runTransaction, serverTimestamp, Timestamp } from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js';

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
let user = null, ready = false, timers = {}, lastPlanJson = null;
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

async function pushProfile() {
  const data = {}; for (const k of PROFILE_KEYS) data[k.replace('trilog.', '')] = getLS(k);
  await setDoc(ref('users', user.uid), { name: user.displayName || '', photo: user.photoURL || '', data, updatedAt: serverTimestamp() }, { merge: true });
}
async function pushKey() { const v = getLS(K.key); await setDoc(ref('users', user.uid, 'private', 'keys'), { garminKey: v || null, updatedAt: serverTimestamp() }); }
async function pushPlan() {
  const j = getLS(K.plan) || '[]'; if (j === lastPlanJson) return;
  lastPlanJson = j; await setDoc(ref('users', user.uid, 'shared', 'plan'), { items: j, by: user.uid, updatedAt: serverTimestamp() });
}
async function pushGarmin() {
  let d; try { d = JSON.parse(getLS(K.data) || 'null'); } catch { return; } if (!d) return;
  const cut = new Date(Date.now() - 400 * 864e5).toISOString().slice(0, 10);
  let acts = (d.acts || []).filter(a => a.date >= cut), well = (d.well || []).filter(w => w.date >= cut);
  let s = JSON.stringify(acts), w = JSON.stringify(well);
  while (s.length + w.length > 900000 && acts.length > 50) { acts = acts.slice(0, Math.floor(acts.length * .8)); s = JSON.stringify(acts); } // 一份文件上限 1MB
  await setDoc(ref('users', user.uid, 'shared', 'garmin'), { acts: s, well: w, syncedAt: d.syncedAt || null, updatedAt: serverTimestamp() });
}

/* ---------- 登入後：取回雲端資料 ---------- */
async function pull() {
  const [u, k, pl] = await Promise.all([getDoc(ref('users', user.uid)), getDoc(ref('users', user.uid, 'private', 'keys')), getDoc(ref('users', user.uid, 'shared', 'plan'))]);
  const data = u.exists() ? u.data().data || {} : {};
  let needProfile = !u.exists(), needKey = false;
  for (const key of PROFILE_KEYS) { const c = data[key.replace('trilog.', '')]; if (c != null) rawSet.call(localStorage, key, c); else if (getLS(key) != null) needProfile = true; }
  // 舊版把金鑰和課表放在 users/{uid} 裡：搬到新的位置（金鑰只有本人讀得到），並從原處刪掉
  const oldKey = data.garminKey, cloudKey = k.exists() ? k.data().garminKey : null;
  if (cloudKey) rawSet.call(localStorage, K.key, cloudKey);
  else if (oldKey) { rawSet.call(localStorage, K.key, oldKey); needKey = true; }
  else if (getLS(K.key)) needKey = true;
  const cloudPlan = pl.exists() ? pl.data().items : null, oldPlan = data.manualPlan;
  if (cloudPlan != null) { rawSet.call(localStorage, K.plan, cloudPlan); lastPlanJson = cloudPlan; }
  else if (oldPlan) rawSet.call(localStorage, K.plan, oldPlan);
  ready = true;
  if (needProfile) await pushProfile();
  if (needKey) await pushKey();
  if (cloudPlan == null && getLS(K.plan)) await pushPlan();
  if ('garminKey' in data || 'manualPlan' in data) await updateDoc(ref('users', user.uid), { 'data.garminKey': deleteField(), 'data.manualPlan': deleteField() }).catch(() => {});
  // 教練在別的地方改了課表 → 這裡馬上更新
  onSnapshot(ref('users', user.uid, 'shared', 'plan'), s => {
    if (!s.exists() || window.ACCT_STUDENT) return; const j = s.data().items;
    if (j != null && j !== getLS(K.plan)) { lastPlanJson = j; rawSet.call(localStorage, K.plan, j); window.renderAll?.(); }
  }, () => {});
  await loadAnCache();
  // 換新手機：從雲端取回訓練紀錄和分析結果（上傳手錶檔案的人沒有 Garmin 可以重新同步）
  if (!getLS(K.data)) {
    const g = await getDoc(ref('users', user.uid, 'shared', 'garmin')).catch(() => null);
    if (g?.exists()) { const d = g.data(); rawSet.call(localStorage, K.data, JSON.stringify({ acts: JSON.parse(d.acts || '[]'), well: JSON.parse(d.well || '[]'), syncedAt: d.syncedAt, v: 3 })); }
  }
  if (!Object.keys(window.ACCT_AN).length) {
    const ans = await getDocs(collection(db, 'users', user.uid, 'an')).catch(() => null);
    ans?.forEach(d => { try { window.ACCT_AN[d.id] = JSON.parse(d.data().j); } catch {} });
    if (ans?.size) await saveAnCache();
  }
}

/* ---------- 在手機上分析手錶檔案（和網站主人用的同一套程式） ---------- */
const kv = (mode, fn) => new Promise(res => { try { const r = indexedDB.open('trilog-an', 1); r.onupgradeneeded = () => r.result.createObjectStore('an'); r.onsuccess = () => { const tx = r.result.transaction('an', mode), st = tx.objectStore('an'), q = fn(st); tx.oncomplete = () => res(q?.result); tx.onerror = () => res(null); }; r.onerror = () => res(null); } catch { res(null); } });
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
async function runFitQueue() {
  if (fitBusy || !user || window.ACCT_STUDENT || !window.S || S.meta?.ownerLinked || typeof gKey !== 'function' || !gKey() || !proxyUrl()) return;
  fitBusy = true;
  try {
    analyzeMod ||= await import('./scripts/analyze-fit.mjs');
    const V = analyzeMod.ANALYSIS_V, an = window.ACCT_AN || (window.ACCT_AN = {});
    const todo = (S.acts || []).filter(a => ['bike', 'run', 'swim'].includes(a.sport) && /^g\d+$/.test(a.id) && !(an[a.id]?.v === V || an[a.id]?.err >= 2)).slice(0, 25);
    let n = 0;
    for (const a of todo) {
      try {
        const r = await fetch(proxyUrl() + '/download-service/files/activity/' + a.id.slice(1), { headers: { Authorization: 'Bearer ' + await gToken(), Accept: 'application/octet-stream' } });
        if (r.status === 429) break;
        if (r.status === 404 && /不允許/.test(await r.clone().text())) break; // 轉送站還沒開放下載，先不算失敗
        if (!r.ok) throw new Error(r.status);
        const res = analyzeMod.analyze(await r.arrayBuffer(), a);
        an[a.id] = res; n++;
        setDoc(ref('users', user.uid, 'an', a.id), { j: JSON.stringify(res), at: serverTimestamp() }).catch(() => {});
      } catch (e) { an[a.id] = { v: 0, err: (an[a.id]?.err || 0) + 1 }; }
      await new Promise(r => setTimeout(r, 400));
    }
    await saveAnCache();
    if (n) { S.an = { ...S.an, ...an }; window.renderAll?.(); }
    if (todo.length === 25 && n) setTimeout(runFitQueue, 5000);
  } catch (e) { console.warn('分析手錶檔案失敗', e); }
  finally { fitBusy = false; }
}

/* ---------- 教練：邀請碼、我的學生、看學生的數據 ---------- */
const CODE_CH = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const newCode = () => [...crypto.getRandomValues(new Uint8Array(8))].map(x => CODE_CH[x % 32]).join('');
async function makeInvite() {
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
  await setDoc(ref('links', `${v.student}_${user.uid}`), { student: v.student, coach: user.uid, studentName: v.name || '', coachName: user.displayName || '教練', code, at: serverTimestamp() });
  return v.name || '學生';
}
const myLinks = async field => (await getDocs(query(collection(db, 'links'), where(field, '==', user.uid)))).docs.map(d => ({ id: d.id, ...d.data() }));

async function viewStudent(l) {
  say('讀取學生數據中…');
  const s = l.student;
  const [u, g, pl, ans] = await Promise.all([getDoc(ref('users', s)), getDoc(ref('users', s, 'shared', 'garmin')), getDoc(ref('users', s, 'shared', 'plan')), getDocs(collection(db, 'users', s, 'an'))]);
  const data = u.exists() ? u.data().data || {} : {}, P = x => { try { return JSON.parse(x || 'null'); } catch { return null; } };
  const an = {}; ans.forEach(d => { const v = P(d.data().j); if (v) an[d.id] = v; });
  const gd = g.exists() ? g.data() : {};
  window.ACCT_STUDENT = { uid: s, name: l.studentName || '學生' };
  window.ACCT_SET = P(data.settings) || {};
  window.ACCT_FEEL = P(data.feel) || {};
  const plan = (P(pl.exists() ? pl.data().items : '[]') || []).map(x => ({ ...x, src: 'coach' }));
  const pub = { siteTitle: S.cfg?.siteTitle, proxyUrl: S.cfg?.proxyUrl, races: [] };
  applyData(pub, P(gd.acts) || [], plan, { garminSyncedAt: gd.syncedAt, browser: true }, P(gd.well) || [], { an, base: P(data.baseHist) || [] });
  S.statusText = `教練模式 · 正在看 ${window.ACCT_STUDENT.name} 的數據`; $q('#syncInfo').textContent = S.statusText;
  studentBar();
  window.closeSheet?.();
}
function studentBar() {
  let b = $q('#stuBar'); if (!b) { b = document.createElement('div'); b.id = 'stuBar'; document.body.appendChild(b); }
  b.innerHTML = `<span>正在看 <b>${escH(window.ACCT_STUDENT.name)}</b> 的數據，可以幫他排課表</span><button id="stuBack">回到我自己</button>`;
  $q('#stuBack').onclick = () => location.reload();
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

async function openAccount() {
  window.openSheet(`<h3>我的帳號</h3><p class="small muted" style="line-height:1.7">${escH(user.displayName || '')}<br>${escH(user.email || '')}</p>
    <p class="small muted" style="line-height:1.7">Garmin 金鑰、課表、能力設定會自動存到這個帳號，換手機登入就會回來。金鑰只有你自己讀得到，教練也看不到。</p>
    <h2 style="font-size:15px;margin:16px 0 6px">我的教練</h2><div id="acCoaches" class="small muted">讀取中…</div>
    <div class="row-btns"><button class="btn" id="acInvite">產生邀請碼給教練</button></div>
    <h2 style="font-size:15px;margin:18px 0 6px">我是教練</h2><div id="acStudents" class="small muted">讀取中…</div>
    <form class="form" id="acJoinF" style="grid-template-columns:1fr auto;margin-top:8px"><label>學生給你的邀請碼<input id="acCode" autocomplete="off" autocapitalize="characters" placeholder="8 個英文或數字"></label><button class="btn" id="acJoin" style="align-self:end">加入</button></form>
    <div class="row-btns" style="margin-top:18px"><button class="btn danger" id="acOut">登出</button><button class="btn ghost" data-close>關閉</button></div>`);
  const renderLinks = async () => {
    const [coaches, studs] = await Promise.all([myLinks('student'), myLinks('coach')]);
    $q('#acCoaches').innerHTML = coaches.length ? coaches.map(l => `<div class="ac-row"><span>${escH(l.coachName)}</span><button class="btn ghost" data-unlink="${escH(l.id)}">移除</button></div>`).join('') : '還沒有教練。產生邀請碼傳給教練，他用自己的 Google 帳號登入後輸入，就能看你的數據、幫你排課表。';
    $q('#acStudents').innerHTML = studs.length ? studs.map(l => `<div class="ac-row"><button class="ac-stu" data-stu="${escH(l.id)}">🏃 ${escH(l.studentName || '學生')}</button><button class="btn ghost" data-unlink="${escH(l.id)}">移除</button></div>`).join('') : '還沒有學生。';
    document.querySelectorAll('[data-unlink]').forEach(b => b.onclick = async () => {
      if (!b.dataset.sure) { b.dataset.sure = 1; b.textContent = '確定移除？'; return; }
      try { await deleteDoc(ref('links', b.dataset.unlink)); say('已移除'); renderLinks(); } catch (e) { say('移除失敗：' + (e.code || e.message)); }
    });
    document.querySelectorAll('[data-stu]').forEach(b => b.onclick = () => viewStudent(studs.find(l => l.id === b.dataset.stu)).catch(e => say('讀取失敗：' + (e.code || e.message))));
  };
  renderLinks().catch(e => { $q('#acCoaches').textContent = '讀取失敗：' + (e.code || e.message); $q('#acStudents').textContent = ''; });
  $q('#acInvite').onclick = async () => {
    const b = $q('#acInvite'); b.disabled = true;
    try {
      const code = await makeInvite(), url = location.origin + location.pathname;
      const msg = `我在 TRI LOG 邀請你當我的教練。用 Google 登入 ${url} ，點右上角大頭貼 →「我是教練」輸入邀請碼：${code}（7 天內有效）`;
      window.openSheet(`<h3>邀請碼</h3><div class="ac-code">${code}</div><p class="small muted" style="line-height:1.7">7 天內有效。把下面這段傳給教練：</p><div class="note">${escH(msg)}</div>
        <div class="row-btns"><button class="btn" id="acCopy">複製訊息</button><button class="btn ghost" id="acShare">分享</button><button class="btn ghost" data-close>關閉</button></div>`);
      $q('#acCopy').onclick = () => navigator.clipboard.writeText(msg).then(() => say('已複製'), () => say('複製失敗，請長按選取'));
      $q('#acShare').onclick = () => navigator.share ? navigator.share({ text: msg }).catch(() => {}) : say('這個瀏覽器不能直接分享，請用複製');
    } catch (e) { b.disabled = false; say('產生失敗：' + (e.code || e.message)); }
  };
  $q('#acJoinF').onsubmit = async e => {
    e.preventDefault(); const b = $q('#acJoin'); b.disabled = true;
    try { const n = await joinByCode($q('#acCode').value); say(`已加入，現在可以看 ${n} 的數據`); $q('#acCode').value = ''; renderLinks(); }
    catch (err) { say(err.code === 'permission-denied' ? '邀請碼不對或已過期' : err.message); }
    b.disabled = false;
  };
  $q('#acOut').onclick = async () => {
    ready = false;
    for (const k of [...Object.values(K), 'trilog.garminToken']) rawDel.call(localStorage, k);
    try { indexedDB.deleteDatabase('trilog'); indexedDB.deleteDatabase('trilog-an'); } catch {}
    await signOut(auth); location.reload();
  };
}

/* ---------- 登入畫面 ---------- */
const css = `
#acct{position:fixed;inset:0;z-index:90;background:var(--bg);display:flex;align-items:center;justify-content:center;padding:24px 22px calc(32px + env(safe-area-inset-bottom));overflow:auto}
#acct .box{width:100%;max-width:360px;text-align:center}
#acct h1{font-family:'Barlow Condensed',sans-serif;font-size:44px;letter-spacing:1px;margin:10px 0 2px}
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
#stuBar{position:fixed;left:12px;right:12px;bottom:calc(78px + env(safe-area-inset-bottom));z-index:40;background:#0a8f1e;color:#fff;border-radius:12px;padding:10px 12px;font-size:13px;display:flex;align-items:center;gap:8px;justify-content:space-between;box-shadow:0 6px 20px rgba(0,0,0,.4)}
#stuBar button{background:rgba(0,0,0,.25);color:#fff;border:0;border-radius:8px;padding:6px 10px;font-weight:700;white-space:nowrap}`;
document.head.insertAdjacentHTML('beforeend', `<style>${css}</style>`);
const G_ICON = '<svg width="20" height="20" viewBox="0 0 48 48"><path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z"/><path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"/><path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z"/><path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z"/></svg>';
function showLogin(msg = '') {
  let el = $q('#acct'); if (!el) { el = document.createElement('div'); el.id = 'acct'; document.body.appendChild(el); }
  el.innerHTML = `<div class="box">
    <span class="logo" aria-hidden="true" style="transform:scale(1.6);display:inline-flex"><i></i><i></i><i></i></span>
    <h1>TRI LOG</h1><p>三鐵備賽紀錄<br>戴著 Garmin 練完，數據、分析、課表自動整理好。</p>
    <button class="sso" id="inG">${G_ICON}用 Google 登入</button>
    <div class="err" id="inErr">${msg}</div>
    <div class="priv"><b>你的資料怎麼保存</b><br>
      · Garmin 金鑰、訓練數據、課表存在你自己的帳號，別人看不到。<br>
      · 你產生邀請碼給教練，教練才看得到你的訓練數據和課表；金鑰連教練都看不到。<br>
      · 可以隨時移除教練，或登出清掉這支手機上的資料。</div></div>`;
  el.hidden = false;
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

/* ---------- 啟動：登入完成並取回雲端資料後，網站才開始載入 ---------- */
let started = false;
getRedirectResult(auth).catch(e => showLogin('登入失敗（' + (e.code || e.message) + '）'));
onAuthStateChanged(auth, async u => {
  user = u;
  if (!u) { ready = false; return showLogin(); }
  if (started) return;
  started = true;
  try { await pull(); } catch (e) { console.warn('讀取雲端資料失敗', e); ready = true; }
  $q('#acct')?.remove();
  accountButton();
  hookCoachWrites();
  window.__acctResolve();
  setTimeout(() => { runFitQueue(); if (getLS(K.data)) pushGarmin().catch(() => {}); }, 6000);
});
