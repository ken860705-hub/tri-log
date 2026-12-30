// 會員系統的資料庫初始化（Migration）——本次「不執行」，等確認後才由管理員在自己的電腦跑。
//
// 做的事（全部是新增，可以重複執行，跑第二次不會改任何東西）：
//   1. meta/flags：如果不存在，建立「全部關閉」的功能開關（membership_enabled=false…、legacy_user_protection=true）
//   2. admins/{UID}：如果有加 --admin=UID，建立這位管理員（已經存在就跳過）
// 不做的事：
//   不讀、不改、不刪 users/、links/、invites/ 或任何既有資料；不重產使用者 ID；不批次修改正式資料；
//   既有用戶不用寫任何標記——是否為既有用戶由「註冊時間早於 legacy_cutoff」判斷，cutoff 沒設＝所有人都是既有用戶。
//
// 用法：
//   預演（預設，只印出會做什麼）：  node scripts/membership/migrate.mjs --project=tri-log-app
//   真的執行（要先備份）：            node scripts/membership/migrate.mjs --project=tri-log-app --apply --backup-done [--admin=你的UID]
// 需要：npm i firebase-admin，並用 gcloud auth application-default login 或服務帳號金鑰（金鑰不要放進專案）。
//
// 備份（執行前一定要做）：tri-log-app 是 Spark 方案，不能用 gcloud firestore export，改用 scripts/backup/firestore-backup.mjs：
//   node scripts/backup/firestore-backup.mjs backup --project=tri-log-app --with-auth --out=~/trilog-backups
//   node scripts/backup/firestore-backup.mjs check  --file=備份檔.json
//   node scripts/backup/firestore-backup.mjs verify --file=備份檔.json --project=tri-log-app
// 撤掉這次新增的：刪掉 meta/flags 和 admins/{UID} 這兩份文件即可（或 restore --only=meta,admins --delete-extra），其他既有資料本來就沒被動到

const args = Object.fromEntries(process.argv.slice(2).map(a => { const [k, v] = a.replace(/^--/, '').split('='); return [k, v ?? true]; }));
const APPLY = !!args.apply, PROJECT = args.project;
const FLAGS = { membership_enabled: false, billing_enabled: false, paywall_enabled: false, quota_enforcement_enabled: false, upgrade_prompt_enabled: false, trial_countdown_enabled: false, legacy_user_protection: true, maintenance_mode: false, usage_tracking_enabled: false, emergency_off: false, legacy_cutoff: null };

if (!PROJECT) { console.error('請加 --project=Firebase 專案 ID'); process.exit(1); }
if (APPLY && !args['backup-done']) { console.error('要真的執行，請先用 scripts/backup/firestore-backup.mjs 備份並 verify，再加上 --backup-done'); process.exit(1); }

const { initializeApp, applicationDefault } = await import('firebase-admin/app');
const { getFirestore, FieldValue } = await import('firebase-admin/firestore');
initializeApp({ credential: applicationDefault(), projectId: PROJECT });
const db = getFirestore();
const plan = [];

async function createIfMissing(path, data, why) {
  const ref = db.doc(path), snap = await ref.get();
  if (snap.exists) { plan.push(['跳過（已經存在）', path]); return; }
  plan.push([APPLY ? '建立' : '會建立', path, why]);
  if (APPLY) await ref.create({ ...data, createdAt: FieldValue.serverTimestamp(), createdBy: 'migrate.mjs' }); // create()：文件已存在就失敗，不會覆寫
}

await createIfMissing('meta/flags', FLAGS, '功能開關，全部關閉');
if (typeof args.admin === 'string' && /^[A-Za-z0-9]{10,}$/.test(args.admin)) await createIfMissing(`admins/${args.admin}`, { note: '最高管理員' }, '管理員');

console.log(`\n${APPLY ? '已執行' : '預演（沒有寫入任何資料）'}：專案 ${PROJECT}`);
for (const [a, p, w] of plan) console.log(`  ${a}  ${p}${w ? '  —  ' + w : ''}`);
console.log(APPLY ? '\n完成。所有開關都是關閉的，網站行為和執行前一樣。' : '\n確認沒問題後，備份，再加 --apply --backup-done 執行。');
