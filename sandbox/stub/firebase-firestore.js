// 測試環境：假的 Firestore。資料是示範種子＋這個瀏覽器裡的修改（localStorage「sb.overlay」），只存在這台裝置
const DB = () => window.__SB_DB;
const SENT = Symbol('sentinel');
export const getFirestore = () => ({});
export const doc = (db, ...p) => ({ path: p.join('/'), id: p[p.length - 1] });
export const collection = (db, ...p) => ({ path: p.join('/') });
export const query = (c, ...w) => ({ path: c.path, w });
export const where = (f, op, v) => ({ f, op, v });
const offline = path => window.__SB_OFFLINE && /^(meta|admins|entitlements|subscriptions|memberPub|usage|members|promos|events|audit)\//.test(path);
const err = (code, msg) => Object.assign(new Error(msg || code), { code });
const D = () => new Promise(r => setTimeout(r, 5));
/* 測試環境的權限檢查：照 firestore.rules（含本次新增的草案）的意思簡化寫成，讓「看別人的資料」「非管理員寫設定」在測試環境也會被拒絕。
   注意：這是模擬，正式上線前仍要用 Firebase 規則模擬器或主控台的 Rules Playground 驗證真的規則。 */
const me = () => window.__SB_USER?.uid || null;
const has = p => DB().get(p) !== undefined;
const admin = () => !!me() && has('admins/' + me());
const coachOf = u => !!me() && has(`links/${u}_${me()}`);
const studentOf = c => !!me() && has(`links/${me()}_${c}`);
function allow(op, path, data) {
  const u = me(), seg = path.split('/'), [c0, id] = seg, read = op === 'get' || op === 'list';
  if (window.__SB_BACKEND && ['subscriptions', 'memberPub', 'promos', 'promoRedemptions'].includes(c0)) return true; // 模擬金流後端（只有測試付款會用到）
  if (!u) return false;
  switch (c0) {
    case 'users': if (seg[2] === 'private') return id === u; if (read) return id === u || coachOf(id); return id === u || (seg[2] === 'shared' && seg[3] === 'plan' && coachOf(id));
    case 'links': { const d = data || DB().get(path); if (read) return op === 'list' ? true : !!d && (d.student === u || d.coach === u); if (op === 'delete') return !!d && (d.student === u || d.coach === u); return !!d && d.coach === u && d.student !== u; }
    case 'invites': return op === 'get' || op === 'create' || op === 'delete';
    case 'meta': return read ? true : admin();
    case 'admins': return op === 'get' ? id === u || admin() : op === 'list' ? admin() : false;
    case 'members': if (read) return op === 'get' ? id === u || admin() : admin(); return admin() || (id === u && !['legacy', 'plan', 'roles_admin'].some(k => data && k in data));
    case 'subscriptions': case 'entitlements': return read ? (op === 'get' ? id === u || admin() : admin()) : admin();
    case 'memberPub': return read ? id === u || studentOf(id) || admin() : admin();
    case 'usage': return read ? (op === 'get' ? id === u || admin() : admin()) : id === u;
    case 'events': return op === 'create' ? !!data && data.u === u : read ? admin() : false;
    case 'promos': return op === 'get' ? true : admin();
    case 'audit': return op === 'create' ? admin() : read ? admin() : false;
    default: return false;
  }
}
const deny = path => { const e = err('permission-denied', 'Missing or insufficient permissions（測試環境：' + path + '）'); window.__SB_DENIED = (window.__SB_DENIED || []).concat(path); return e; };
// 時間欄位和真的 Firestore 一樣回傳有 toMillis() 的物件（存的時候記成 {__ts: 毫秒}）
const TS = ms => ({ __ts: ms, toMillis() { return this.__ts; }, get seconds() { return this.__ts / 1000; }, toDate() { return new Date(this.__ts); } });
const revive = v => Array.isArray(v) ? v.map(revive) : v && typeof v === 'object' ? (typeof v.__ts === 'number' ? TS(v.__ts) : Object.fromEntries(Object.entries(v).map(([k, x]) => [k, revive(x)]))) : v;
const clone = v => v == null ? v : revive(JSON.parse(JSON.stringify(v)));
const snap = path => { const d = DB().get(path); return { id: path.split('/').pop(), ref: { path }, exists: () => d !== undefined, data: () => clone(d) }; };
export const getDoc = async r => { await D(); if (offline(r.path)) throw err('unavailable', '會員服務連不上（測試情境）'); if (!allow('get', r.path)) throw deny(r.path); return snap(r.path); };
export const getDocs = async q => {
  await D(); if (offline(q.path + '/')) throw err('unavailable', '會員服務連不上（測試情境）');
  const pre = q.path + '/'; let ks = DB().keys().filter(k => k.startsWith(pre) && !k.slice(pre.length).includes('/'));
  if (q.w) ks = ks.filter(k => q.w.every(c => { const v = DB().get(k)?.[c.f]; return c.op === 'in' ? c.v.includes(v) : v === c.v; }));
  if (!allow('list', q.path + '/x')) throw deny(q.path);
  if (ks.some(k => !allow('get', k))) throw deny(q.path); // 和 Firestore 一樣：查詢結果有一筆沒權限，整個查詢失敗
  const docs = ks.map(snap); return { docs, size: docs.length, empty: !docs.length, forEach: f => docs.forEach(f) };
};
function apply(base, v, merge) {
  const out = merge && base && typeof base === 'object' ? { ...base } : {};
  for (const [k, x] of Object.entries(v || {})) {
    if (x && x[SENT] === 'del') { delete out[k]; continue; }
    if (x && x[SENT] === 'ts') { out[k] = { __ts: Date.now() }; continue; }
    if (x && typeof x.toMillis === 'function') { out[k] = { __ts: x.toMillis() }; continue; }
    if (x && x[SENT] === 'inc') { out[k] = (+out[k] || 0) + x.n; continue; }
    if (merge && x && typeof x === 'object' && !Array.isArray(x) && !x[SENT]) { out[k] = apply(out[k], x, true); continue; }
    out[k] = x && typeof x === 'object' ? apply(undefined, x, false) : x;
    if (Array.isArray(x)) out[k] = clone(x);
  }
  return out;
}
export const setDoc = async (r, v, o) => { await D(); if (offline(r.path)) throw err('unavailable'); const ex = has(r.path), nx = apply(DB().get(r.path), v, !!o?.merge); if (!allow(ex ? 'update' : 'create', r.path, nx)) throw deny(r.path); DB().set(r.path, nx); };
export const updateDoc = async (r, v) => { await D(); if (DB().get(r.path) === undefined) throw err('not-found'); const nx = apply(DB().get(r.path), v, true); if (!allow('update', r.path, nx)) throw deny(r.path); DB().set(r.path, nx); };
export const deleteDoc = async r => { await D(); if (!allow('delete', r.path)) throw deny(r.path); DB().del(r.path); };
export const deleteField = () => ({ [SENT]: 'del' });
export const serverTimestamp = () => ({ [SENT]: 'ts' });
export const increment = n => ({ [SENT]: 'inc', n });
export const Timestamp = { fromMillis: m => TS(m), now: () => TS(Date.now()) };
export const onSnapshot = () => () => {};
export const runTransaction = async (db, fn) => fn({ get: getDoc, set: (r, v, o) => setDoc(r, v, o), update: updateDoc, delete: deleteDoc });
export const writeBatch = () => { const ops = []; return { set: (r, v, o) => ops.push(() => setDoc(r, v, o)), update: (r, v) => ops.push(() => updateDoc(r, v)), delete: r => ops.push(() => deleteDoc(r)), commit: async () => { for (const f of ops) await f(); } }; };
