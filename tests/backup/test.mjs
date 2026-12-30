// 備份／還原工具的測試：在測試環境實際備份 → 還原到空的資料庫 → 逐筆比對。
// 這裡下載不到 Firestore 模擬器，所以資料庫用「照 Admin SDK 介面做的記憶體資料庫」代替；
// 值的型別（Timestamp、GeoPoint、文件參照）用真正的 firebase-admin 類別。
import { createRequire } from 'module';
import { execFileSync } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { backupAll, checkFile, compare, restore, encode, decode, hashOf } from '../../scripts/backup/lib.mjs';
const req = createRequire(new URL('../../scripts/backup/package.json', import.meta.url));
const { initializeApp } = req('firebase-admin/app'); const F = req('firebase-admin/firestore');
const { Timestamp, GeoPoint } = F;

let n = 0, fail = 0; const ok = (name, c, x = '') => { n++; if (!c) fail++; console.log((c ? '✅ ' : '❌ ') + name + (x !== '' ? `  [${typeof x === 'string' ? x : JSON.stringify(x)}]` : '')); };

/* ---- 照 Admin SDK 介面做的記憶體資料庫 ---- */
const cloneV = v => Array.isArray(v) ? v.map(cloneV) : v && typeof v === 'object' && Object.getPrototypeOf(v) === Object.prototype ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, cloneV(x)])) : v instanceof Uint8Array ? Buffer.from(v) : v;
class FRef { constructor(db, p) { this.db = db; this.path = p; this.id = p.split('/').at(-1); }
  async get() { return this.db._snap(this.path); } async set(d) { this.db._w++; this.db.m.set(this.path, cloneV(d)); } async delete() { this.db._w++; this.db.m.delete(this.path); }
  async listCollections() { return this.db._cols(this.path + '/'); } collection(id) { return new FCol(this.db, this.path + '/' + id); } }
class FCol { constructor(db, p) { this.db = db; this.path = p; this.id = p.split('/').at(-1); } doc(id) { return new FRef(this.db, this.path + '/' + id); }
  async listDocuments() { const ids = new Set(), pre = this.path + '/'; for (const k of this.db.m.keys()) if (k.startsWith(pre)) ids.add(k.slice(pre.length).split('/')[0]); return [...ids].map(i => this.doc(i)); } }
class FakeDB { constructor() { this.m = new Map(); this._w = 0; this._r = 0; }
  doc(p) { return new FRef(this, p); } collection(p) { return new FCol(this, p); }
  _snap(p) { this._r++; const has = this.m.has(p); return { exists: has, ref: this.doc(p), data: () => has ? cloneV(this.m.get(p)) : undefined }; }
  _cols(pre) { const ids = new Set(); for (const k of this.m.keys()) if (k.startsWith(pre)) { const rest = k.slice(pre.length).split('/'); if (rest.length >= 2) ids.add(rest[0]); } return [...ids].map(i => new FCol(this, pre + i)); }
  async listCollections() { return this._cols(''); } async getAll(...r) { return r.map(x => this._snap(x.path)); }
  batch() { const ops = []; return { set: (r, d) => ops.push(['s', r, d]), delete: r => ops.push(['d', r]), commit: async () => { for (const [k, r, d] of ops) k === 's' ? await r.set(d) : await r.delete(); } }; } }
const T = { Timestamp, GeoPoint, DocumentReference: FRef };

/* ---- 跟正式資料庫同樣形狀的假資料 ---- */
const demo = fs.readFileSync(new URL('../../sandbox/demo-data.js', import.meta.url), 'utf8');
const prod = new FakeDB(), put = (p, d) => prod.m.set(p, d);
const users = ['u_legacy', 'u_free', 'u_pro', 'u_cover', 's_1', 's_2', 's_3', 's_4', 's_5', 's_6'];
users.forEach((u, i) => {
  put(`users/${u}`, { data: { settings: JSON.stringify({ ftp: 184 + i, races: [{ name: 'Challenge Taiwan 226', date: '2027-04-24' }] }), lang: i % 2 ? 'en' : 'zh' }, updatedAt: new Timestamp(1767000000 + i, 123456789), name: '測試' + i });
  put(`users/${u}/private/keys`, { garmin: { token: 'fake-token-' + u, secret: 'fake-secret' }, at: new Timestamp(1766000000, 0) });
  put(`users/${u}/shared/garmin`, { acts: demo.slice(0, 20000 + i * 1000), at: new Timestamp(1767100000, 5) });
  put(`users/${u}/shared/plan`, { items: [{ id: 'p1', date: '2026-12-30', sport: 'swim', mins: 60, sets: [{ n: 4, d: 100, z: 'Z2' }] }, { id: 'p2', note: '' }], v: 3 });
  for (let k = 0; k < 6; k++) put(`users/${u}/an/a${k}`, { sw2: 1, laps: [{ d: 100, t: 95.5, hr: null }, { d: 50.25, t: -0 }], best: 1.234e-7, big: 2 ** 53 - 1, deep: { a: { b: { c: [1, [2, [3]]] } } } });
  put(`users/${u}/files/f1`, { name: '附件.png', bytes: Buffer.from([0, 1, 2, 250, 255]), size: 5 });
});
put('links/s_1_u_cover', { student: 's_1', coach: 'u_cover', at: new Timestamp(1765000000, 0), coachRef: prod.doc('users/u_cover') });
put('links/s_2_u_cover', { student: 's_2', coach: 'u_cover', at: new Timestamp(1765000001, 0) });
put('invites/ABC123', { coach: 'u_cover', exp: new Timestamp(1799999999, 999999999), where: new GeoPoint(25.033, 121.5654) });
put('odd/keys', { '__t': 'ts', '中文 欄位': '值', 'a.b': 1, empty: {}, arr: [], nan: NaN, inf: -Infinity, t: true, f: false, nul: null });
put('ghost/nofields/sub/child', { x: 1 }); // 「ghost/nofields」本身不存在、只有子集合
put('meta/other', { keep: 1 });
const TOTAL = prod.m.size;

/* 1. 備份只讀 */
const w0 = prod._w, b = await backupAll(prod, T, { project: 'tri-log-app' });
ok('備份：每一份文件都有備到（含只有子集合的路徑底下）', b.meta.count === TOTAL && b.docs.some(x => x.p === 'ghost/nofields/sub/child'), `${b.meta.count}/${TOTAL}`);
ok('備份：完全沒有寫入資料庫', prod._w === w0);
ok('備份：各集合筆數', b.meta.collections.users === users.length * 11 && b.meta.collections.links === 2, b.meta.collections);
ok('備份：Garmin 授權等私密欄位原樣備份（還原時需要）', JSON.stringify(b).includes('fake-token-u_legacy'));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'bk-')), file = path.join(tmp, 'b.json'); fs.writeFileSync(file, JSON.stringify(b));
const b2 = JSON.parse(fs.readFileSync(file, 'utf8'));
ok('備份檔寫到磁碟再讀回來：檢查通過', checkFile(b2).ok, `${(fs.statSync(file).size / 1024).toFixed(0)} KB`);

/* 2. 備份檔損壞會被發現 */
const bad = JSON.parse(JSON.stringify(b2)); bad.docs[3].d.name = '被改過';
ok('備份檔被改過：檢查會發現', !checkFile(bad).ok && checkFile(bad).bad.includes(bad.docs[3].p));
const short = JSON.parse(JSON.stringify(b2)); short.docs.pop();
ok('備份檔少一筆：檢查會發現', !checkFile(short).ok);

/* 3. 還原到空的資料庫：預演不寫 */
const empty = new FakeDB();
const dry = await restore(empty, T, b2, {});
ok('還原預演：一筆都沒寫', empty.m.size === 0 && dry.write === TOTAL && !dry.applied);

/* 4. 真的還原 → 逐筆比對 */
const target = new FakeDB();
await restore(target, T, b2, { apply: true });
const cmp = await compare(target, T, b2);
ok('還原到空的資料庫：每一份文件都在、內容雜湊完全一樣', cmp.ok && cmp.same === TOTAL && !cmp.extra.length, { same: cmp.same, changed: cmp.changed.length, missing: cmp.missing.length, extra: cmp.extra.length });
const g = target.m.get('invites/ABC123'), l = target.m.get('links/s_1_u_cover'), fz = target.m.get('users/u_pro/files/f1'), od = target.m.get('odd/keys');
ok('還原後型別正確：Timestamp（含奈秒）', g.exp instanceof Timestamp && g.exp.seconds === 1799999999 && g.exp.nanoseconds === 999999999);
ok('還原後型別正確：GeoPoint', g.where instanceof GeoPoint && g.where.latitude === 25.033 && g.where.longitude === 121.5654);
ok('還原後型別正確：文件參照', l.coachRef instanceof FRef && l.coachRef.path === 'users/u_cover');
ok('還原後型別正確：二進位附件', Buffer.isBuffer(fz.bytes) && fz.bytes.equals(Buffer.from([0, 1, 2, 250, 255])));
ok('還原後特殊欄位：__t 名稱、中文、點號、空物件、空陣列、NaN、-Infinity、null', od.__t === 'ts' && od['中文 欄位'] === '值' && od['a.b'] === 1 && JSON.stringify(od.empty) === '{}' && Array.isArray(od.arr) && Number.isNaN(od.nan) && od.inf === -Infinity && od.nul === null);
ok('還原後訓練資料（大字串）逐字相同', target.m.get('users/s_6/shared/garmin').acts === prod.m.get('users/s_6/shared/garmin').acts);
ok('還原後教練與學生關聯完整', ['links/s_1_u_cover', 'links/s_2_u_cover'].every(p => target.m.has(p)));

/* 5. 比對能抓出差異（上線後驗證用） */
put('meta/flags', { membership_enabled: false }); put('members/u_pro', { name: 'x' });
let c = await compare(prod, T, b2);
ok('備份後新增會員資料：列為「新增」，既有資料仍判定一致', c.ok && c.extra.length === 2 && c.extra.includes('meta/flags'), c.extra);
const was = prod.m.get('users/u_free'); prod.m.set('users/u_free', { ...was, name: '改了' });
c = await compare(prod, T, b2);
ok('既有資料被改：比對會抓出來', !c.ok && c.changed.includes('users/u_free'));
prod.m.set('users/u_free', was); prod.m.delete('links/s_2_u_cover');
c = await compare(prod, T, b2);
ok('既有資料被刪：比對會抓出來', !c.ok && c.missing.includes('links/s_2_u_cover'));

/* 6. 只還原一個範圍 */
const r1 = await restore(prod, T, b2, { only: ['links/s_2_u_cover'], apply: true });
c = await compare(prod, T, b2);
ok('只還原被刪的那一份：其他文件沒被動、回到一致', r1.write === 1 && c.ok);
const scoped = new FakeDB(); await restore(scoped, T, b2, { only: ['users/u_pro'], apply: true });
ok('只還原一位使用者：含他所有子集合、不含別人', scoped.m.size === 11 && [...scoped.m.keys()].every(k => k === 'users/u_pro' || k.startsWith('users/u_pro/')));

/* 7. 撤掉新增的集合（回滾用） */
let threw = false; try { await restore(prod, T, b2, { deleteExtra: true, apply: true }); } catch { threw = true; }
ok('沒指定範圍不能刪：直接拒絕', threw);
const before = prod.m.size, rr = await restore(prod, T, b2, { only: ['meta', 'members'], deleteExtra: true, apply: true });
ok('撤掉 meta、members 底下備份後新增的文件：只刪 2 份，meta/other 保留', rr.delete === 2 && prod.m.size === before - 2 && prod.m.has('meta/other') && !prod.m.has('meta/flags'));
c = await compare(prod, T, b2); ok('撤掉之後和備份完全一致', c.ok && !c.extra.length);

/* 8. 真正 firebase-admin 的類別 */
const app = initializeApp({ projectId: 'demo-unit' }, 'u'); const real = F.getFirestore(app);
const RT = { Timestamp, GeoPoint, DocumentReference: F.DocumentReference };
const src = { t: Timestamp.fromMillis(1767000000123), g: new GeoPoint(-33.5, 151.25), r: real.doc('users/u_cover/an/a1'), b: Buffer.from('hi'), arr: [Timestamp.fromMillis(0), { r: real.doc('links/x') }] };
const enc = encode(src, RT), back = decode(JSON.parse(JSON.stringify(enc)), RT, real);
ok('真正的 Admin SDK 類別：Timestamp、GeoPoint、DocumentReference、Buffer 往返不變', back.t instanceof Timestamp && back.t.isEqual(src.t) && back.g.isEqual(src.g) && back.r instanceof F.DocumentReference && back.r.path === src.r.path && back.b.equals(src.b) && back.arr[1].r.path === 'links/x' && hashOf(encode(back, RT)) === hashOf(enc));

/* 9. 指令本身的安全檢查（不連線） */
const cli = path.resolve(new URL('../../scripts/backup/firestore-backup.mjs', import.meta.url).pathname);
const run = a => { try { return { code: 0, out: execFileSync('node', [cli, ...a], { encoding: 'utf8', stdio: 'pipe', env: { ...process.env, FIRESTORE_EMULATOR_HOST: '' } }) }; } catch (e) { return { code: e.status, out: (e.stdout || '') + (e.stderr || '') }; } };
let x = run(['check', '--file=' + file]); ok('check 指令：好的備份檔通過', x.code === 0 && x.out.includes('備份檔完整'), x.out.trim());
fs.writeFileSync(file + '.bad', JSON.stringify(bad)); x = run(['check', '--file=' + file + '.bad']); ok('check 指令：壞的備份檔回報錯誤', x.code === 1);
x = run(['restore', '--file=' + file, '--project=tri-log-app', '--apply']); ok('restore 指令：寫回正式資料庫沒加確認 → 拒絕、沒有連線', x.code === 1 && x.out.includes('--production'), x.out.trim());
x = run(['restore', '--file=' + file, '--project=tri-log-app', '--production', '--confirm=tri-log-ap', '--apply']); ok('restore 指令：確認的專案名稱打錯 → 拒絕', x.code === 1);
x = run(['restore', '--file=' + file + '.bad', '--project=demo-x', '--apply']); ok('restore 指令：壞的備份檔不能拿來還原', x.code === 1 && x.out.includes('有問題'));
x = run(['restore', '--file=' + file, '--project=demo-x', '--delete-extra', '--apply']); ok('restore 指令：--delete-extra 沒有範圍 → 拒絕', x.code === 1);
fs.rmSync(tmp, { recursive: true, force: true });
console.log(`\n${n - fail}/${n} 通過`); process.exit(fail ? 1 : 0);
