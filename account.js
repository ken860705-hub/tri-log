// TRI LOG 帳號版（測試中）：Google / Apple 登入，金鑰、課表、設定存在自己的雲端帳號
// 只在 beta/ 頁面載入；原本的網站完全不受影響。
import { initializeApp } from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js';
import { getAuth, onAuthStateChanged, GoogleAuthProvider, OAuthProvider, signInWithPopup, signInWithRedirect, getRedirectResult, signOut } from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js';
import { getFirestore, doc, getDoc, setDoc, serverTimestamp } from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js';

const app = initializeApp({
  apiKey: 'AIzaSyDeNqigdkMaZOEEYdrpjVPpbNGPcIsw2Yc',
  authDomain: 'tri-log-app.firebaseapp.com',
  projectId: 'tri-log-app',
  storageBucket: 'tri-log-app.firebasestorage.app',
  messagingSenderId: '979190328453',
  appId: '1:979190328453:web:44536509cf478016da4dec',
});
const auth = getAuth(app), db = getFirestore(app);
const APPLE_READY = false; // 有 Apple 開發者帳號並在 Firebase 開啟 Apple 登入後改成 true

// 跟著帳號走的資料（存在 localStorage 的這幾項）
const KEYS = ['trilog.garminKey', 'trilog.manualPlan', 'trilog.settings', 'trilog.baseHist', 'trilog.wxLoc'];
let user = null, pushTimer = null, ready = false;

const S0 = Storage.prototype, rawSet = S0.setItem, rawDel = S0.removeItem;
S0.setItem = function (k, v) { rawSet.call(this, k, v); if (this === localStorage && KEYS.includes(k)) queuePush(); };
S0.removeItem = function (k) { rawDel.call(this, k); if (this === localStorage && KEYS.includes(k)) queuePush(); };

function queuePush() { if (!user || !ready) return; clearTimeout(pushTimer); pushTimer = setTimeout(push, 800); }
async function push() {
  if (!user) return;
  const data = {}; for (const k of KEYS) data[k.replace('trilog.', '')] = localStorage.getItem(k);
  try { await setDoc(doc(db, 'users', user.uid), { data, name: user.displayName || '', updatedAt: serverTimestamp() }, { merge: true }); }
  catch (e) { console.warn('雲端儲存失敗', e); }
}
async function pull() {
  const snap = await getDoc(doc(db, 'users', user.uid));
  const cloud = snap.exists() ? snap.data().data || {} : {};
  let needPush = !snap.exists();
  for (const k of KEYS) {
    const c = cloud[k.replace('trilog.', '')];
    if (c != null) rawSet.call(localStorage, k, c);
    else if (localStorage.getItem(k) != null) needPush = true; // 這台裝置原本就有的資料，第一次登入時帶上雲端
  }
  ready = true;
  if (needPush) await push();
}

/* ---------- 登入畫面 ---------- */
const css = `
#acct{position:fixed;inset:0;z-index:90;background:var(--bg);display:flex;align-items:center;justify-content:center;padding:24px 22px calc(32px + env(safe-area-inset-bottom))}
#acct .box{width:100%;max-width:360px;text-align:center}
#acct h1{font-family:'Barlow Condensed',sans-serif;font-size:44px;letter-spacing:1px;margin:10px 0 2px}
#acct p{color:var(--text-secondary);line-height:1.7;font-size:14px}
#acct .sso{display:flex;align-items:center;justify-content:center;gap:10px;width:100%;border:0;border-radius:12px;padding:14px;font-size:16px;font-weight:600;margin-top:12px;cursor:pointer}
#acct .g{background:#fff;color:#1f1f1f}#acct .a{background:#000;color:#fff;border:1px solid #333}
#acct .a[disabled]{opacity:.45}
#acct .err{color:#f08a8b;font-size:13px;min-height:18px;margin-top:12px}
#acctBtn{width:34px;height:34px;border-radius:50%;border:1px solid var(--surface-2);background:var(--surface-2) center/cover;color:var(--text-primary);font-weight:700;margin-left:8px}
.top{gap:4px}.top>div:first-child{flex:1}`;
document.head.insertAdjacentHTML('beforeend', `<style>${css}</style>`);

const G_ICON = '<svg width="20" height="20" viewBox="0 0 48 48"><path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z"/><path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"/><path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z"/><path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z"/></svg>';
const A_ICON = '<svg width="18" height="20" viewBox="0 0 17 20" fill="#fff"><path d="M14.1 10.6c0-2.6 2.1-3.8 2.2-3.9-1.2-1.8-3.1-2-3.7-2-1.6-.2-3.1.9-3.9.9-.8 0-2-.9-3.4-.9-1.7 0-3.3 1-4.2 2.6-1.8 3.1-.5 7.7 1.3 10.2.9 1.2 1.9 2.6 3.2 2.6 1.3-.1 1.8-.8 3.3-.8 1.6 0 2 .8 3.4.8 1.4 0 2.3-1.3 3.1-2.5 1-1.4 1.4-2.8 1.4-2.9 0 0-2.7-1-2.7-4.1zM11.6 3c.7-.9 1.2-2 1-3.2-1 0-2.3.7-3 1.6-.7.8-1.2 2-1.1 3.1 1.2.1 2.3-.6 3.1-1.5z"/></svg>';

function showLogin(msg = '') {
  let el = document.getElementById('acct');
  if (!el) { el = document.createElement('div'); el.id = 'acct'; document.body.appendChild(el); }
  el.innerHTML = `<div class="box">
    <span class="logo" aria-hidden="true" style="transform:scale(1.6);display:inline-flex"><i></i><i></i><i></i></span>
    <h1>TRI LOG</h1><p>三鐵備賽紀錄<br>登入後，Garmin 金鑰、課表和設定都存在你的帳號裡，<br>換手機、清掉資料也不用重新輸入。</p>
    <button class="sso g" id="inG">${G_ICON}用 Google 登入</button>
    <button class="sso a" id="inA" ${APPLE_READY ? '' : 'disabled'}>${A_ICON}用 Apple 登入${APPLE_READY ? '' : '（準備中）'}</button>
    <div class="err" id="inErr">${msg}</div></div>`;
  el.hidden = false;
  document.getElementById('inG').onclick = () => go(new GoogleAuthProvider());
  if (APPLE_READY) document.getElementById('inA').onclick = () => { const p = new OAuthProvider('apple.com'); p.addScope('email'); p.addScope('name'); go(p); };
}
async function go(provider) {
  const err = document.getElementById('inErr'); err.textContent = '';
  try { await signInWithPopup(auth, provider); }
  catch (e) {
    if (/popup-blocked|operation-not-supported|web-storage/.test(e.code || '')) return signInWithRedirect(auth, provider);
    if (/popup-closed|cancelled-popup/.test(e.code || '')) return;
    err.textContent = e.code === 'auth/unauthorized-domain' ? '這個網址還沒開放登入' : '登入失敗，請再試一次（' + (e.code || e.message) + '）';
  }
}

function accountButton() {
  const top = document.querySelector('.top'); if (!top || document.getElementById('acctBtn')) return;
  const b = document.createElement('button'); b.id = 'acctBtn'; b.setAttribute('aria-label', '帳號');
  if (user.photoURL) b.style.backgroundImage = `url("${user.photoURL}")`; else b.textContent = (user.displayName || user.email || '?')[0];
  b.onclick = () => {
    const sh = document.getElementById('sheet'), bg = document.getElementById('sheetBg');
    sh.innerHTML = `<h3>我的帳號</h3><p class="small muted" style="line-height:1.7">${user.displayName || ''}<br>${user.email || ''}</p>
      <p class="small muted" style="line-height:1.7">Garmin 金鑰、課表、能力設定會自動存到這個帳號。換手機登入同一個帳號就會回來。</p>
      <div class="row-btns"><button class="btn danger" id="acctOut">登出</button><button class="btn ghost" data-close>關閉</button></div>`;
    sh.classList.add('open'); bg.classList.add('open');
    document.getElementById('acctOut').onclick = async () => {
      await push(); ready = false;
      for (const k of [...KEYS, 'trilog.garminData', 'trilog.garminToken']) rawDel.call(localStorage, k);
      try { indexedDB.deleteDatabase('trilog'); } catch {}
      await signOut(auth); location.reload();
    };
  };
  top.appendChild(b);
}

/* ---------- 啟動：登入完成並取回雲端資料後，才讓網站開始載入 ---------- */
let started = false;
getRedirectResult(auth).catch(e => showLogin('登入失敗（' + (e.code || e.message) + '）'));
onAuthStateChanged(auth, async u => {
  user = u;
  if (!u) { ready = false; return showLogin(); }
  if (started) return;
  started = true;
  try { await pull(); } catch (e) { console.warn('讀取雲端資料失敗', e); ready = true; }
  document.getElementById('acct')?.remove();
  accountButton();
  window.__acctResolve();
});
