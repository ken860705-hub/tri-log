// TRI LOG 的 Garmin 轉送站（Cloudflare Worker）
// 用途：Garmin 不允許網頁直接連線，所以由這裡幫網站轉送請求到 Garmin 官方個人 API。
// 安全設計：
//   - 只接受下面 ALLOWED_ORIGINS 裡的網站來的請求
//   - 只轉送網站需要的幾個「讀取」網址，其他一律拒絕
//   - 不記錄、不儲存任何金鑰或數據，收到什麼就原樣轉給 Garmin、再原樣傳回
//
// 部署：Cloudflare 後台 → Workers & Pages → 建立 Worker → 編輯程式碼 → 整份貼上 → Deploy

const GARMIN = 'https://personal.connectapi.garmin.com';

// 允許使用這個轉送站的網站（換網址時改這裡）
const ALLOWED_ORIGINS = [
  'https://ken860705-hub.github.io',
  'https://tri.kangyuzt.com',
];

// 只允許這些 Garmin 網址（全部都是讀取，不能修改 Garmin 帳號）
const ALLOWED_PATHS = [
  /^\/personalapitoken-service\/personal-api\/personal-api-key\/token$/,
  /^\/activitylist-service\/activities\/search\/activities$/,
  /^\/sleep-service\/sleep\/dailySleepSummariesByDate$/,
  /^\/hrv-service\/hrv\/daily\/\d{4}-\d{2}-\d{2}\/\d{4}-\d{2}-\d{2}$/,
  /^\/wellness-service\/wellness\/bodyBattery\/reports\/daily$/,
  /^\/usersummary-service\/v2\/dailysummaries$/,
  /^\/download-service\/files\/activity\/\d+$/, // 下載單筆活動的手錶檔案（帳號版在手機上分析用，只能讀）
];

export default {
  async fetch(request, env, ctx) {
    if (new URL(request.url).pathname.startsWith('/garmin/push/')) return garminPush(request, env, ctx); // Garmin 主動送資料（不是從網頁來的，沒有 Origin）
    const origin = request.headers.get('Origin') || '';
    const allowed = ALLOWED_ORIGINS.includes(origin);
    const cors = {
      'Access-Control-Allow-Origin': allowed ? origin : 'null',
      'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
      'Access-Control-Allow-Headers': 'Authorization, Accept, Content-Type',
      'Access-Control-Max-Age': '86400',
      'Vary': 'Origin',
    };
    if (request.method === 'OPTIONS') return new Response(null, { status: allowed ? 204 : 403, headers: cors });
    if (!allowed) return new Response('這個網站不能使用此轉送站', { status: 403, headers: cors });

    const url = new URL(request.url);
    if (url.pathname === '/' || url.pathname === '') return new Response('ok', { headers: cors });
    if (url.pathname === '/coach') return coach(request, env, cors);
    if (url.pathname.startsWith('/oauth/garmin/')) return garminOAuth(request, env, cors, url);
    if (url.pathname.startsWith('/gapi/')) return garminApi(request, cors, url);
    if (url.pathname.startsWith('/garmin/')) return garminData(request, env, cors, url);
    if (!ALLOWED_PATHS.some(re => re.test(url.pathname))) return new Response('不允許的網址', { status: 404, headers: cors });
    const isToken = url.pathname.endsWith('/personal-api-key/token');
    if ((isToken && request.method !== 'POST') || (!isToken && request.method !== 'GET')) {
      return new Response('不允許的方法', { status: 405, headers: cors });
    }
    const auth = request.headers.get('Authorization');
    if (!auth || !/^(ApiKey|Bearer) [\w.\-~+/=]+$/.test(auth)) return new Response('缺少金鑰', { status: 401, headers: cors });

    const upstream = await fetch(GARMIN + url.pathname + url.search, {
      method: request.method,
      headers: { Authorization: auth, Accept: request.headers.get('Accept') || 'application/json' },
      redirect: url.pathname.startsWith('/download-service/') ? 'follow' : 'manual', // 手錶檔案下載可能轉到 Garmin 的檔案主機
    });
    const headers = new Headers(cors);
    headers.set('Content-Type', upstream.headers.get('Content-Type') || 'text/plain; charset=utf-8');
    headers.set('Cache-Control', 'no-store');
    const ra = upstream.headers.get('Retry-After');
    if (ra) { headers.set('Retry-After', ra); headers.set('Access-Control-Expose-Headers', 'Retry-After'); }
    return new Response(upstream.body, { status: upstream.status, headers });
  },
};

// 教練模式：教練密碼（Secret「COACH_CODE」）或網站主人的 Garmin 登入驗證後，把課表寫進 GitHub（Secret「GITHUB_TOKEN」）
const REPO = 'ken860705-hub/tri-log';
async function isOwner(tok, env) {
  try {
    const gh = await fetch(`https://api.github.com/repos/${REPO}/contents/data/activities.json?ref=main`, { headers: { Authorization: `Bearer ${env.GITHUB_TOKEN}`, Accept: 'application/vnd.github.raw+json', 'User-Agent': 'tri-log' } });
    if (!gh.ok) return false;
    const mine = new Set((await gh.json()).map(a => String(a.id).replace(/^g/, '')));
    const g = await fetch(GARMIN + '/activitylist-service/activities/search/activities?start=0&limit=30', { headers: { Authorization: 'Bearer ' + tok, Accept: 'application/json' } });
    if (!g.ok) return false;
    const b = await g.json(), list = Array.isArray(b) ? b : (b.activityList || []);
    return list.filter(a => mine.has(String(a.activityId))).length >= 3;
  } catch { return false; }
}
function same(a, b) { a = String(a || ''); b = String(b || ''); let d = a.length ^ b.length; for (let i = 0; i < Math.max(a.length, b.length); i++) d |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0); return d === 0; }
async function coach(request, env, cors) {
  const json = (obj, status = 200) => new Response(JSON.stringify(obj), { status, headers: { ...cors, 'Content-Type': 'application/json; charset=utf-8' } });
  if (request.method !== 'POST') return json({ error: '不允許的方法' }, 405);
  if (!env || !env.GITHUB_TOKEN) return json({ error: '學生還沒開啟教練模式' }, 503);
  let body;
  try { body = await request.json(); } catch { return json({ error: '格式錯誤' }, 400); }
  // 兩種身分：教練（教練密碼），或網站主人本人（用手機上的 Garmin 登入，確認最近的訓練和 GitHub 上的一樣）
  let who = null;
  if (body.code && env.COACH_CODE && same(body.code, env.COACH_CODE)) who = 'coach';
  else if (body.garminToken && await isOwner(String(body.garminToken), env)) who = 'owner';
  if (!who) { await new Promise(r => setTimeout(r, 800)); return json({ error: body.garminToken ? '無法確認是網站主人' : '教練密碼不對' }, 401); }
  if (body.action === 'check') return json({ ok: true, who });
  const api = `https://api.github.com/repos/${REPO}/contents/data/plan.json`;
  const gh = { Authorization: `Bearer ${env.GITHUB_TOKEN}`, Accept: 'application/vnd.github+json', 'User-Agent': 'tri-log-coach' };
  const src = who === 'coach' ? 'coach' : 'manual';
  const items = body.action === 'bulk' ? (Array.isArray(body.items) ? body.items : []).slice(0, 200) : [body.item || {}];
  if (body.action === 'upsert' || body.action === 'bulk') {
    if (!items.length || items.some(it => !/^\d{4}-\d{2}-\d{2}$/.test(it.date || '') || !String(it.title || '').trim())) return json({ error: '請填日期和標題' }, 400);
  } else if (body.action !== 'delete' || !items[0].id) return json({ error: '不支援的動作' }, 400);
  const cleanOf = it => ({
    id: String(it.id || ('c' + Date.now().toString(36))).slice(0, 40), date: it.date, time: /^\d{2}:\d{2}$/.test(it.time || '') ? it.time : null,
    end: /^\d{2}:\d{2}$/.test(it.end || '') ? it.end : null, mins: Number.isFinite(+it.mins) && +it.mins > 0 ? Math.round(+it.mins) : null,
    sport: ['swim', 'bike', 'run', 'strength', 'rest', 'other'].includes(it.sport) ? it.sport : 'other',
    alt: (Array.isArray(it.alt) ? it.alt : []).filter(x => ['swim', 'bike', 'run', 'strength'].includes(x)).slice(0, 4),
    title: String(it.title || '').slice(0, 80), note: String(it.note || '').slice(0, 2000), src,
  });
  const clean = items.map(cleanOf), ids = new Set(clean.map(x => x.id));
  for (let i = 0; i < 3; i++) {
    const cur = await fetch(api + '?ref=main', { headers: gh });
    if (!cur.ok) return json({ error: `讀取課表失敗（${cur.status}）` }, 502);
    const j = await cur.json();
    const bin = atob(j.content.replace(/\n/g, ''));
    let list = JSON.parse(new TextDecoder().decode(Uint8Array.from(bin, c => c.charCodeAt(0))) || '[]');
    list = list.filter(x => !ids.has(x.id));
    if (body.action !== 'delete') list.push(...clean);
    list.sort((a, b) => (a.date + (a.time || '')).localeCompare(b.date + (b.time || '')));
    const bytes = new TextEncoder().encode(JSON.stringify(list, null, 1));
    let s = ''; bytes.forEach(b => { s += String.fromCharCode(b); });
    const put = await fetch(api, { method: 'PUT', headers: { ...gh, 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: `${who === 'coach' ? '教練' : '網站主人'}${body.action === 'delete' ? '刪除' : '更新'}課表`, content: btoa(s), sha: j.sha, branch: 'main' }) });
    if (put.ok) return json({ ok: true, plan: list });
    if (put.status !== 409) return json({ error: `儲存失敗（${put.status}）` }, 502);
  }
  return json({ error: '儲存衝突，請再試一次' }, 409);
}

// ---------- Garmin 官方連接（Garmin Connect Developer Program，OAuth 2.0 + PKCE） ----------
// Client Secret 只存在這裡（Secret「GARMIN_CLIENT_SECRET」），網站拿不到。使用者的權杖存在他自己的帳號（Firestore 只有本人讀得到）。
const G_TOKEN = 'https://connectapi.garmin.com/di-oauth2-service/oauth/token';
const G_REDIRECTS = ['https://tri.kangyuzt.com/beta/'];
async function garminOAuth(request, env, cors, url) {
  const json = (obj, status = 200) => new Response(JSON.stringify(obj), { status, headers: { ...cors, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' } });
  if (!env.GARMIN_CLIENT_ID || !env.GARMIN_CLIENT_SECRET) return json({ error: 'Garmin 官方連接還沒設定好' }, 503);
  const op = url.pathname.slice('/oauth/garmin/'.length);
  if (op === 'client' && request.method === 'GET') return json({ client_id: env.GARMIN_CLIENT_ID, redirect_uris: G_REDIRECTS });
  if (request.method !== 'POST') return json({ error: '不允許的方法' }, 405);
  let b; try { b = await request.json(); } catch { return json({ error: '格式錯誤' }, 400); }
  const form = new URLSearchParams({ client_id: env.GARMIN_CLIENT_ID, client_secret: env.GARMIN_CLIENT_SECRET });
  if (op === 'token') {
    if (!/^[\w.\-~]{8,512}$/.test(b.code || '') || !/^[\w.\-~]{43,128}$/.test(b.verifier || '') || !G_REDIRECTS.includes(b.redirect_uri)) return json({ error: '參數不對' }, 400);
    form.set('grant_type', 'authorization_code'); form.set('code', b.code); form.set('code_verifier', b.verifier); form.set('redirect_uri', b.redirect_uri);
  } else if (op === 'refresh') {
    if (!/^[\w.\-~+/=]{8,4096}$/.test(b.refresh_token || '')) return json({ error: '參數不對' }, 400);
    form.set('grant_type', 'refresh_token'); form.set('refresh_token', b.refresh_token);
  } else return json({ error: '不支援的動作' }, 404);
  const r = await fetch(G_TOKEN, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' }, body: form });
  let j = {}; try { j = await r.json(); } catch {}
  if (!r.ok || !j.access_token) return json({ error: `Garmin 拒絕（${r.status}）`, detail: j.error_description || j.error || null }, r.status === 400 || r.status === 401 ? 401 : 502);
  if (env.DB) { try { const uid = await garminUid('Bearer ' + j.access_token); if (uid) await (await gdb(env)).prepare('INSERT OR IGNORE INTO gu (uid, at) VALUES (?, ?)').bind(uid, Date.now()).run(); } catch {} } // 記下這位使用者，Garmin 送來的資料才收
  return json({ access_token: j.access_token, refresh_token: j.refresh_token, expires_in: j.expires_in, refresh_token_expires_in: j.refresh_token_expires_in, scope: j.scope });
}
// 用使用者自己的權杖呼叫 Garmin 官方 API（只開放這幾個網址）
const G_API = 'https://apis.garmin.com';
const G_API_PATHS = [
  ['GET', /^\/wellness-api\/rest\/user\/id$/],
  ['GET', /^\/wellness-api\/rest\/user\/permissions$/],
  ['DELETE', /^\/wellness-api\/rest\/user\/registration$/],
  ['POST', /^\/training-api\/workout\/?$/], ['PUT', /^\/training-api\/workout\/\d+$/], ['DELETE', /^\/training-api\/workout\/\d+$/],
  ['POST', /^\/training-api\/workout\/v2\/?$/], ['GET', /^\/training-api\/workout\/v2\/\d+$/], ['PUT', /^\/training-api\/workout\/v2\/\d+$/], ['DELETE', /^\/training-api\/workout\/v2\/\d+$/],
  ['GET', /^\/training-api\/schedule\/?$/], ['PUT', /^\/training-api\/schedule\/\d+$/],
  ['POST', /^\/training-api\/schedule\/?$/], ['DELETE', /^\/training-api\/schedule\/\d+$/],
];
async function garminApi(request, cors, url) {
  const path = url.pathname.slice(5);
  if (!G_API_PATHS.some(([m, re]) => m === request.method && re.test(path))) return new Response('不允許的網址', { status: 404, headers: cors });
  const auth = request.headers.get('Authorization');
  if (!auth || !/^Bearer [\w.\-~+/=]+$/.test(auth)) return new Response('缺少權杖', { status: 401, headers: cors });
  const init = { method: request.method, headers: { Authorization: auth, Accept: 'application/json' } };
  if (request.method === 'POST' || request.method === 'PUT') { init.headers['Content-Type'] = 'application/json'; init.body = await request.text(); if (init.body.length > 200000) return new Response('太大', { status: 413, headers: cors }); }
  const up = await fetch(G_API + path + url.search, init);
  const headers = new Headers(cors); headers.set('Content-Type', up.headers.get('Content-Type') || 'application/json'); headers.set('Cache-Control', 'no-store');
  return new Response(up.body, { status: up.status, headers });
}

// ---------- Garmin 主動送資料（Health API／Activity API 推送）→ 存進 D1 資料庫（綁定名稱「DB」） ----------
// 只收「在這個網站按過連結」的 Garmin 使用者的資料；網站用使用者自己的 Garmin 權杖來讀，Garmin 確認是本人才給。
const G_KINDS = { activities: 'act', manuallyUpdatedActivities: 'act', dailies: 'day', sleeps: 'sleep', hrv: 'hrv', stressDetails: 'stress', userMetrics: 'um', activityFiles: 'file', deregistrations: 'dereg', userPermissionsChange: 'perm' };
let gdbReady = null;
function gdb(env) {
  if (!env.DB) return Promise.reject(new Error('還沒綁定資料庫'));
  gdbReady ||= env.DB.batch([
    env.DB.prepare('CREATE TABLE IF NOT EXISTS gu (uid TEXT PRIMARY KEY, at INTEGER, perms TEXT)'),
    env.DB.prepare('CREATE TABLE IF NOT EXISTS gs (uid TEXT, kind TEXT, sid TEXT, day TEXT, data TEXT, upd INTEGER, PRIMARY KEY (uid, kind, sid))'),
    env.DB.prepare('CREATE INDEX IF NOT EXISTS gs_upd ON gs (uid, upd)'),
    env.DB.prepare('CREATE TABLE IF NOT EXISTS gf (uid TEXT, aid TEXT, url TEXT, data BLOB, upd INTEGER, PRIMARY KEY (uid, aid))'),
  ]).catch(e => { gdbReady = null; throw e; });
  return gdbReady.then(() => env.DB);
}
const gDayOf = x => x.calendarDate || (x.startTimeInSeconds ? new Date((x.startTimeInSeconds + (x.startTimeOffsetInSeconds || 0)) * 1000).toISOString().slice(0, 10) : '');
function gSlim(kind, x) { // 只留需要的數字，丟掉逐秒、逐分鐘的大陣列
  const o = {};
  for (const [k, v] of Object.entries(x)) if (v == null || typeof v !== 'object') o[k] = v;
  if (kind === 'sleep') o.score = x.overallSleepScore?.value ?? null;
  if (kind === 'stress') { const v = Object.values(x.timeOffsetBodyBatteryValues || {}).filter(n => typeof n === 'number'); if (v.length) { o.bbHigh = Math.max(...v); o.bbLow = Math.min(...v); } }
  return o;
}
const gHost = u => { try { const x = new URL(u); return x.protocol === 'https:' && x.hostname === 'apis.garmin.com' ? x : null; } catch { return null; } };
async function garminPush(request, env, ctx) {
  if (request.method !== 'POST') return new Response('method', { status: 405 });
  let body; try { body = await request.json(); } catch { return new Response('bad json', { status: 400 }); }
  const work = [];
  for (const [key, list] of Object.entries(body || {})) { const kind = G_KINDS[key]; if (kind && Array.isArray(list)) for (const it of list.slice(0, 5000)) if (it && typeof it.userId === 'string') work.push([kind, it]); }
  if (!work.length) return new Response('ok');
  const D = await gdb(env), known = new Set();
  for (const u of [...new Set(work.map(([, it]) => it.userId))].slice(0, 50)) if (await D.prepare('SELECT uid FROM gu WHERE uid = ?').bind(u).first()) known.add(u);
  ctx.waitUntil(gStore(D, work.filter(([, it]) => known.has(it.userId))).catch(e => console.log('garmin push', e)));
  return new Response('ok');
}
async function gStore(D, work) {
  const now = Date.now(), st = []; let n = 0;
  for (const [kind, it] of work) {
    const uid = it.userId;
    if (kind === 'dereg') { st.push(D.prepare('DELETE FROM gs WHERE uid = ?').bind(uid), D.prepare('DELETE FROM gf WHERE uid = ?').bind(uid), D.prepare('DELETE FROM gu WHERE uid = ?').bind(uid)); continue; }
    if (kind === 'perm') { st.push(D.prepare('UPDATE gu SET perms = ? WHERE uid = ?').bind(JSON.stringify(it.permissions || []), uid)); continue; }
    if (kind === 'file') { await gSaveFile(D, it, now + n++); continue; }
    let items = [it];
    if (it.callbackURL && !it.summaryId) { const u = gHost(it.callbackURL); items = []; if (u) { const r = await fetch(u); if (r.ok) items = await r.json().catch(() => []); } } // ping 模式：自己去拿
    for (const x of Array.isArray(items) ? items : []) {
      if (!x || x.userId !== uid) continue;
      const day = gDayOf(x), sid = String(x.summaryId || x.activityId || day);
      st.push(D.prepare('INSERT OR REPLACE INTO gs (uid, kind, sid, day, data, upd) VALUES (?, ?, ?, ?, ?, ?)').bind(uid, kind, sid, day, JSON.stringify(gSlim(kind, x)), now + n++));
    }
  }
  for (let i = 0; i < st.length; i += 50) await D.batch(st.slice(i, i + 50));
}
async function gSaveFile(D, it, upd) { // 手錶原始檔（FIT）：Garmin 只用「通知」給下載網址，趁新鮮先存下來
  const aid = String(it.activityId || ''), u = gHost(it.callbackURL);
  if (!/^\d+$/.test(aid) || !u || (it.fileType && it.fileType !== 'FIT')) return;
  let data = null;
  try { const r = await fetch(u); if (r.ok) { const b = await r.arrayBuffer(); if (b.byteLength && b.byteLength < 1900000) data = b; } } catch {}
  await D.prepare('INSERT OR REPLACE INTO gf (uid, aid, url, data, upd) VALUES (?, ?, ?, ?, ?)').bind(it.userId, aid, u.href, data, upd).run();
}
async function garminUid(auth) {
  const r = await fetch(G_API + '/wellness-api/rest/user/id', { headers: { Authorization: auth, Accept: 'application/json' } });
  if (!r.ok) return null;
  const j = await r.json().catch(() => ({})); return typeof j.userId === 'string' ? j.userId : null;
}
const G_BACKFILL = ['activities', 'dailies', 'sleeps', 'hrv', 'stressDetails'];
async function garminData(request, env, cors, url) {
  const json = (obj, status = 200) => new Response(JSON.stringify(obj), { status, headers: { ...cors, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' } });
  const auth = request.headers.get('Authorization');
  if (!auth || !/^Bearer [\w.\-~+/=]+$/.test(auth)) return json({ error: '缺少權杖' }, 401);
  const op = url.pathname.slice('/garmin/'.length);
  const uid = await garminUid(auth); if (!uid) return json({ error: 'Garmin 授權失效，請重新連結' }, 401);
  let D; try { D = await gdb(env); } catch { return json({ error: '資料庫還沒準備好' }, 503); }
  await D.prepare('INSERT OR IGNORE INTO gu (uid, at) VALUES (?, ?)').bind(uid, Date.now()).run();
  if (op === 'data' && request.method === 'GET') {
    const since = Math.max(0, +url.searchParams.get('since') || 0);
    const rows = (await D.prepare('SELECT kind, sid, day, data, upd FROM gs WHERE uid = ? AND upd > ? ORDER BY upd LIMIT 1000').bind(uid, since).all()).results;
    const files = (await D.prepare('SELECT aid FROM gf WHERE uid = ? AND upd > ?').bind(uid, since).all()).results.map(r => r.aid);
    const u = await D.prepare('SELECT perms FROM gu WHERE uid = ?').bind(uid).first();
    return json({ rows: rows.map(r => [r.kind, r.sid, r.day, r.data, r.upd]), files, more: rows.length === 1000, perms: u?.perms ? JSON.parse(u.perms) : null });
  }
  const fm = op.match(/^file\/(\d+)$/);
  if (fm && request.method === 'GET') {
    const f = await D.prepare('SELECT url, data FROM gf WHERE uid = ? AND aid = ?').bind(uid, fm[1]).first();
    if (!f) return new Response('沒有這個檔案', { status: 404, headers: cors });
    let body = f.data;
    if (!body && gHost(f.url)) { const r = await fetch(gHost(f.url)); if (!r.ok) return new Response('Garmin 下載網址已過期', { status: 410, headers: cors }); body = await r.arrayBuffer(); }
    return new Response(body instanceof ArrayBuffer ? body : new Uint8Array(body), { headers: { ...cors, 'Content-Type': 'application/octet-stream', 'Cache-Control': 'no-store' } });
  }
  if (op === 'backfill' && request.method === 'POST') { // 跟 Garmin 要過去的紀錄（每次最多 90 天，Garmin 會陸續送過來）
    let b = {}; try { b = await request.json(); } catch {}
    const days = Math.min(365, Math.max(7, +b.days || 180)), end = Math.floor(Date.now() / 1000), out = {};
    for (const k of G_BACKFILL) for (let e = end; e > end - days * 86400; e -= 90 * 86400) {
      const s = Math.max(end - days * 86400, e - 90 * 86400);
      const r = await fetch(`${G_API}/wellness-api/rest/backfill/${k}?summaryStartTimeInSeconds=${s}&summaryEndTimeInSeconds=${e}`, { headers: { Authorization: auth } });
      out[k] = (out[k] || []).concat(r.status);
    }
    return json({ ok: true, status: out });
  }
  if (op === 'forget' && request.method === 'POST') {
    await D.batch([D.prepare('DELETE FROM gs WHERE uid = ?').bind(uid), D.prepare('DELETE FROM gf WHERE uid = ?').bind(uid), D.prepare('DELETE FROM gu WHERE uid = ?').bind(uid)]);
    return json({ ok: true });
  }
  return json({ error: '不支援的動作' }, 404);
}
