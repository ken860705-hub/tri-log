// Firestore 完整備份／比對／還原的共用程式。
// 為什麼不用 gcloud firestore export：tri-log-app 是 Spark（免費）方案，官方匯出、匯入只開放給 Blaze 付費方案。
// 這裡改用 Firebase Admin SDK 一份一份讀出來，存成一個 JSON 檔。
//
// 保證：
//   backupAll  只讀（list、get），不寫任何東西。
//   compare    只讀。
//   restore    只寫備份裡有的文件；不刪任何文件（除非呼叫的人明確給 deleteExtra 而且限定範圍）。
// 型別：Timestamp、GeoPoint、文件參照、二進位、巢狀物件和陣列都會原樣保留，還原後和原本一模一樣（用雜湊比對）。

import { createHash } from 'crypto';

const isPlain = v => v && typeof v === 'object' && (Object.getPrototypeOf(v) === Object.prototype || Object.getPrototypeOf(v) === null);

/* Firestore 的值 → 可以存成 JSON 的值（帶型別標記） */
export function encode(v, T) {
  if (v === null || typeof v === 'string' || typeof v === 'boolean') return v;
  if (typeof v === 'number') return Number.isFinite(v) ? v : { __t: 'num', v: String(v) }; // NaN、Infinity
  if (Array.isArray(v)) return v.map(x => encode(x, T));
  if (T?.Timestamp && v instanceof T.Timestamp) return { __t: 'ts', s: v.seconds, n: v.nanoseconds };
  if (T?.GeoPoint && v instanceof T.GeoPoint) return { __t: 'geo', lat: v.latitude, lng: v.longitude };
  if (T?.DocumentReference && v instanceof T.DocumentReference) return { __t: 'ref', p: v.path };
  if (v instanceof Uint8Array) return { __t: 'bytes', b64: Buffer.from(v).toString('base64') };
  if (v instanceof Date) return { __t: 'ts', s: Math.floor(v.getTime() / 1000), n: (v.getTime() % 1000) * 1e6 };
  if (isPlain(v)) { const o = {}; for (const k of Object.keys(v)) o[k] = encode(v[k], T); if ('__t' in v) return { __t: 'map', v: o }; return o; }
  throw new Error('不認得的資料型別：' + (v?.constructor?.name || typeof v));
}

/* 反過來：JSON → Firestore 的值 */
export function decode(v, T, db) {
  if (v === null || typeof v !== 'object') return v;
  if (Array.isArray(v)) return v.map(x => decode(x, T, db));
  switch (v.__t) {
    case 'ts': return new T.Timestamp(v.s, v.n);
    case 'geo': return new T.GeoPoint(v.lat, v.lng);
    case 'ref': return db.doc(v.p);
    case 'bytes': return Buffer.from(v.b64, 'base64');
    case 'num': return Number(v.v);
    case 'map': { const o = {}; for (const k of Object.keys(v.v)) o[k] = decode(v.v[k], T, db); return o; }
  }
  const o = {}; for (const k of Object.keys(v)) o[k] = decode(v[k], T, db); return o;
}

/* 固定順序的 JSON（物件的 key 排序），用來算雜湊 */
export function canon(v) {
  if (v === null || typeof v !== 'object') return JSON.stringify(v);
  if (Array.isArray(v)) return '[' + v.map(canon).join(',') + ']';
  return '{' + Object.keys(v).sort().map(k => JSON.stringify(k) + ':' + canon(v[k])).join(',') + '}';
}
export const hashOf = enc => createHash('sha256').update(canon(enc)).digest('hex');

/* 走過整個資料庫（含所有子集合）。onDoc(path, data) 只會拿到「真的存在」的文件 */
export async function walk(db, onDoc, { root = null, chunk = 300 } = {}) {
  const cols = root ? await db.doc(root).listCollections() : await db.listCollections();
  for (const col of cols.sort((a, b) => a.id.localeCompare(b.id))) {
    const refs = (await col.listDocuments()).sort((a, b) => a.id.localeCompare(b.id)); // listDocuments 也會列出「本身沒有欄位、只有子集合」的文件
    for (let i = 0; i < refs.length; i += chunk) {
      const part = refs.slice(i, i + chunk), snaps = part.length ? await db.getAll(...part) : [];
      for (const s of snaps) if (s.exists) await onDoc(s.ref.path, s.data());
    }
    for (const r of refs) await walk(db, onDoc, { root: r.path, chunk });
  }
}

/* 備份：回傳 { meta, docs:[{p, d, h}] } */
export async function backupAll(db, T, { project, now = () => new Date() } = {}) {
  const startedAt = now().toISOString(), docs = [], cols = {};
  await walk(db, (p, data) => { const d = encode(data, T); docs.push({ p, d, h: hashOf(d) }); const top = p.split('/')[0]; cols[top] = (cols[top] || 0) + 1; });
  return { meta: { format: 'trilog-firestore-backup/1', project, startedAt, finishedAt: now().toISOString(), count: docs.length, collections: cols, total: hashOf(docs.map(x => [x.p, x.h])) }, docs };
}

/* 備份檔本身有沒有壞：每一筆重算雜湊、總數、總雜湊 */
export function checkFile(b) {
  const bad = [];
  if (b?.meta?.format !== 'trilog-firestore-backup/1') return { ok: false, bad: ['格式不對'] };
  for (const x of b.docs) if (hashOf(x.d) !== x.h) bad.push(x.p);
  if (b.docs.length !== b.meta.count) bad.push(`筆數 ${b.docs.length}≠${b.meta.count}`);
  if (hashOf(b.docs.map(x => [x.p, x.h])) !== b.meta.total) bad.push('總雜湊不符');
  return { ok: !bad.length, bad };
}

/* 比對：備份 vs 某個資料庫現在的內容（只讀）。extra＝資料庫有、備份沒有的（例如備份後新增的） */
export async function compare(db, T, backup, { ignorePrefixes = [] } = {}) {
  const want = new Map(backup.docs.map(x => [x.p, x.h])), seen = new Set(), changed = [], extra = [];
  await walk(db, (p, data) => {
    if (ignorePrefixes.some(x => p.startsWith(x))) return;
    if (!want.has(p)) { extra.push(p); return; }
    seen.add(p); if (hashOf(encode(data, T)) !== want.get(p)) changed.push(p);
  });
  const missing = [...want.keys()].filter(p => !seen.has(p) && !ignorePrefixes.some(x => p.startsWith(x)));
  return { same: seen.size - changed.length, changed, missing, extra, ok: !changed.length && !missing.length };
}

/* 還原：把備份裡的文件寫回去（整份覆寫成備份當時的內容）。只動 only 範圍內的路徑。 */
export async function restore(db, T, backup, { only = null, apply = false, deleteExtra = false, batchSize = 400 } = {}) {
  const inScope = p => !only || only.some(x => p === x || p.startsWith(x.endsWith('/') ? x : x + '/'));
  const todo = backup.docs.filter(x => inScope(x.p));
  let del = [];
  if (deleteExtra) {
    if (!only?.length) throw new Error('deleteExtra 一定要指定範圍（only），不能整個資料庫刪');
    const keep = new Set(todo.map(x => x.p));
    await walk(db, p => { if (inScope(p) && !keep.has(p)) del.push(p); });
  }
  if (apply) {
    for (let i = 0; i < todo.length; i += batchSize) { const b = db.batch(); for (const x of todo.slice(i, i + batchSize)) b.set(db.doc(x.p), decode(x.d, T, db)); await b.commit(); }
    for (let i = 0; i < del.length; i += batchSize) { const b = db.batch(); for (const p of del.slice(i, i + batchSize)) b.delete(db.doc(p)); await b.commit(); }
  }
  return { write: todo.length, delete: del.length, applied: apply };
}
