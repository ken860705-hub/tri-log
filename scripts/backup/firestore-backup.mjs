// Firestore 備份工具（在你自己的電腦執行；金鑰和備份檔都不要放進專案、不要傳到聊天）
//
// 準備（只要做一次）：
//   cd scripts/backup && npm install
//   Firebase 主控台 → 專案設定 → 服務帳戶 → 產生新的私密金鑰，存到專案外面，例如 ~/trilog-keys/sa.json
//   export GOOGLE_APPLICATION_CREDENTIALS=~/trilog-keys/sa.json
//
// 1. 備份（只讀，不改任何資料）：
//      node firestore-backup.mjs backup --project=tri-log-app --out=~/trilog-backups
//    產生 trilog-backup-日期.json 和 .sha256。要連登入名單（uid、Email、註冊時間，沒有密碼）一起留：加 --with-auth
// 2. 檢查備份檔沒壞：
//      node firestore-backup.mjs check --file=備份檔.json
// 3. 驗證備份和正式資料庫完全一致（只讀）：
//      node firestore-backup.mjs verify --file=備份檔.json --project=tri-log-app
// 4. 驗證「真的能還原」：還原到空的模擬器或另一個測試專案，再比對
//      FIRESTORE_EMULATOR_HOST=127.0.0.1:8080 node firestore-backup.mjs restore --file=備份檔.json --project=demo-restore --apply
//      FIRESTORE_EMULATOR_HOST=127.0.0.1:8080 node firestore-backup.mjs verify  --file=備份檔.json --project=demo-restore
// 5. 緊急時還原正式資料庫（預設只預演；寫回正式之前會先自動再備份一次現況）：
//      node firestore-backup.mjs restore --file=備份檔.json --project=tri-log-app [--only=users/某人] --production --confirm=tri-log-app --apply
//
// 還原只會把備份裡的文件寫回當時的內容，不會刪除任何文件；
// 只有加 --delete-extra 而且有 --only 範圍時，才會刪掉範圍內「備份裡沒有」的文件（例如撤掉某個新增的集合）。

import fs from 'fs';
import os from 'os';
import path from 'path';
import { backupAll, checkFile, compare, restore } from './lib.mjs';

const [cmd, ...rest] = process.argv.slice(2);
const A = Object.fromEntries(rest.map(a => { const [k, ...v] = a.replace(/^--/, '').split('='); return [k, v.length ? v.join('=') : true]; }));
const home = p => p && p.replace(/^~(?=$|\/)/, os.homedir());
const die = m => { console.error('✗ ' + m); process.exit(1); };
const PROD = 'tri-log-app';

async function open(project) {
  if (!project) die('請加 --project=專案 ID');
  const { initializeApp, applicationDefault } = await import('firebase-admin/app');
  const F = await import('firebase-admin/firestore');
  const emu = process.env.FIRESTORE_EMULATOR_HOST;
  const app = initializeApp(emu ? { projectId: project } : { credential: applicationDefault(), projectId: project }, 'b' + Date.now());
  const db = F.getFirestore(app);
  return { db, T: { Timestamp: F.Timestamp, GeoPoint: F.GeoPoint, DocumentReference: F.DocumentReference }, app, emu };
}
const load = f => { const file = home(f); if (!file || !fs.existsSync(file)) die('找不到備份檔：' + f); return JSON.parse(fs.readFileSync(file, 'utf8')); };

async function doBackup(project, outDir, withAuth) {
  const { db, T, app, emu } = await open(project);
  console.log(`讀取 ${project}${emu ? '（模擬器 ' + emu + '）' : ''} 的所有文件，只讀……`);
  const b = await backupAll(db, T, { project });
  if (withAuth) {
    const { getAuth } = await import('firebase-admin/auth'); const users = []; let tok;
    do { const r = await getAuth(app).listUsers(1000, tok); for (const u of r.users) users.push({ uid: u.uid, email: u.email || null, created: u.metadata.creationTime, lastSignIn: u.metadata.lastSignInTime, providers: u.providerData.map(p => p.providerId) }); tok = r.pageToken; } while (tok);
    b.auth = users; b.meta.authUsers = users.length;
  }
  const dir = home(outDir || '.'); fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `trilog-backup-${project}-${b.meta.startedAt.replace(/[:.]/g, '-')}.json`);
  fs.writeFileSync(file, JSON.stringify(b)); fs.chmodSync(file, 0o600);
  const { createHash } = await import('crypto'); const h = createHash('sha256').update(fs.readFileSync(file)).digest('hex');
  fs.writeFileSync(file + '.sha256', `${h}  ${path.basename(file)}\n`);
  console.log(`✓ ${b.meta.count} 份文件`, b.meta.collections, withAuth ? `、${b.meta.authUsers} 位登入使用者` : '');
  console.log('  ' + file);
  return file;
}

if (cmd === 'backup') await doBackup(A.project, A.out, !!A['with-auth']);
else if (cmd === 'check') {
  const b = load(A.file), r = checkFile(b);
  console.log(r.ok ? `✓ 備份檔完整：${b.meta.count} 份文件（${b.meta.project}，${b.meta.startedAt}）` : '✗ 備份檔有問題：' + r.bad.slice(0, 10).join('、'));
  process.exit(r.ok ? 0 : 1);
} else if (cmd === 'verify') {
  const b = load(A.file); if (!checkFile(b).ok) die('備份檔本身有問題，先跑 check');
  const { db, T } = await open(A.project);
  const r = await compare(db, T, b, { ignorePrefixes: (A.ignore || '').split(',').filter(Boolean) });
  console.log(`相同 ${r.same}、不同 ${r.changed.length}、資料庫裡少了 ${r.missing.length}、備份後新增 ${r.extra.length}`);
  for (const [k, l] of [['不同', r.changed], ['少了', r.missing], ['新增', r.extra]]) if (l.length) console.log(`  ${k}：` + l.slice(0, 15).join('、') + (l.length > 15 ? ' …' : ''));
  console.log(r.ok ? '✓ 備份裡的每一份文件，資料庫裡都有、內容完全一樣' : '✗ 不一致');
  process.exit(r.ok ? 0 : 1);
} else if (cmd === 'restore') {
  const b = load(A.file); if (!checkFile(b).ok) die('備份檔本身有問題，不能拿來還原');
  const only = A.only ? String(A.only).split(',') : null, apply = !!A.apply;
  const toProd = A.project === PROD && !process.env.FIRESTORE_EMULATOR_HOST;
  if (toProd && apply && !(A.production && A.confirm === PROD)) die(`要寫回正式資料庫，請加 --production --confirm=${PROD}（預設只預演）`);
  if (A['delete-extra'] && !only) die('--delete-extra 一定要搭配 --only 範圍');
  if (toProd && apply) { console.log('寫回正式資料庫前，先把現況再備份一次……'); await doBackup(PROD, A.out || path.dirname(home(A.file)), false); }
  const { db, T } = await open(A.project);
  const r = await restore(db, T, b, { only, apply, deleteExtra: !!A['delete-extra'] });
  console.log(`${apply ? '已' : '預演：會'}寫回 ${r.write} 份文件${r.delete ? `、刪除 ${r.delete} 份範圍內備份沒有的文件` : ''}${apply ? '' : '（加 --apply 才會真的寫）'}`);
} else {
  console.log('用法：node firestore-backup.mjs backup|check|verify|restore …（說明在檔案最上面）');
}
