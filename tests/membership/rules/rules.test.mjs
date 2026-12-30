// 安全規則測試（真正的 Firestore 規則引擎＝官方模擬器；完全不連正式資料庫）
// 1. 既有規則的行為：分別用「現在正式的 firestore.rules」和「會員系統草案」跑同一組情境，結果必須一模一樣。
// 2. 新增的會員集合：照需求的權限逐項檢查（包含：管理員也不能讀會員的私人訓練資料）。
// 用法：cd tests/membership/rules && npm install && npm test
//   （npm test ＝ firebase emulators:exec --only firestore … node rules.test.mjs；第一次會下載模擬器）
import fs from 'fs';
import { initializeTestEnvironment, assertSucceeds, assertFails } from '@firebase/rules-unit-testing';
import { doc, getDoc, setDoc, getDocs, collection, deleteDoc, updateDoc, Timestamp, serverTimestamp, query, where } from 'firebase/firestore';

const here = f => new URL(f, import.meta.url).pathname;
const RULES = { prod: fs.readFileSync(here('../../../firestore.rules'), 'utf8'), draft: fs.readFileSync(here('../../../docs/membership/firestore.rules.draft'), 'utf8') };
const [host, port] = (process.env.FIRESTORE_EMULATOR_HOST || '127.0.0.1:8080').split(':');
let n = 0, fail = 0; const out = [];
const ok = (name, c, x = '') => { n++; if (!c) fail++; out.push([name, !!c]); console.log((c ? '✅ ' : '❌ ') + name + (x ? `  [${x}]` : '')); };
const allow = async p => { try { await assertSucceeds(p); return true; } catch { return false; } };
const later = d => Timestamp.fromMillis(Date.now() + d * 864e5);

async function env(rules) {
  const t = await initializeTestEnvironment({ projectId: 'demo-trilog-rules', firestore: { rules, host, port: +port } });
  await t.clearFirestore();
  await t.withSecurityRulesDisabled(async c => { // 測試資料（和正式資料同樣的形狀）
    const d = c.firestore(), put = (p, v) => setDoc(doc(d, p), v);
    for (const u of ['stu', 'coach', 'other', 'admin']) { await put(`users/${u}`, { name: u, data: { settings: '{}' } }); await put(`users/${u}/private/keys`, { garminOAuth: { access: 'x' } }); await put(`users/${u}/shared/garmin`, { acts: '[]' }); await put(`users/${u}/shared/plan`, { items: '[]' }); await put(`users/${u}/an/a1`, { x: 1 }); await put(`users/${u}/files/f1`, { b64: '' }); }
    await put('links/stu_coach', { student: 'stu', coach: 'coach', studentName: 'stu', coachName: 'coach', code: 'AAAAAAAA' });
    await put('invites/AAAAAAAA', { student: 'stu', name: 'stu', exp: later(7) });
    await put('invites/BBBBBBBB', { student: 'other', name: '小王', exp: later(7) });
    await put('invites/OLDOLDOL', { student: 'other', name: '小王', exp: later(-1) });
    // 會員集合
    await put('admins/admin', { at: 1 }); await put('meta/flags', { membership_enabled: false }); await put('meta/plans', { plans: {} });
    await put('subscriptions/stu', { athlete: { plan: 'athlete_pro', status: 'active' } }); await put('subscriptions/stu/history/h1', { a: 1 });
    await put('entitlements/stu', { legacy: true }); await put('memberPub/coach', { coachPro: true }); await put('members/stu', { name: 'stu', email: 's@x' });
    await put('usage/stu', { m: { '2026-12': { line_import: 1 } } }); await put('promos/TRI2027', { kind: 'percent', value: 20 }); await put('audit/a1', { by: 'admin' }); await put('events/stu_1', { u: 'stu', f: 'view_run', d: '2026-12-30', t: 1 });
  });
  const as = u => (u ? t.authenticatedContext(u) : t.unauthenticatedContext()).firestore();
  return { t, as };
}

/* ---------- 1. 既有規則：正式版和草案逐項比對 ---------- */
const EXIST = [
  ['本人讀自己的帳號', d => getDoc(doc(d('stu'), 'users/stu'))],
  ['本人讀自己的 Garmin 金鑰', d => getDoc(doc(d('stu'), 'users/stu/private/keys'))],
  ['本人寫自己的訓練資料', d => setDoc(doc(d('stu'), 'users/stu/shared/garmin'), { acts: '[1]' })],
  ['本人寫自己的分析', d => setDoc(doc(d('stu'), 'users/stu/an/a2'), { x: 2 })],
  ['教練讀學生帳號', d => getDoc(doc(d('coach'), 'users/stu'))],
  ['教練讀學生訓練資料', d => getDoc(doc(d('coach'), 'users/stu/shared/garmin'))],
  ['教練讀學生分析', d => getDocs(collection(d('coach'), 'users/stu/an'))],
  ['教練讀學生附件', d => getDoc(doc(d('coach'), 'users/stu/files/f1'))],
  ['教練改學生課表', d => setDoc(doc(d('coach'), 'users/stu/shared/plan'), { items: '[1]' })],
  ['教練讀學生 Garmin 金鑰', d => getDoc(doc(d('coach'), 'users/stu/private/keys'))],
  ['教練改學生訓練資料', d => setDoc(doc(d('coach'), 'users/stu/shared/garmin'), { acts: '[]' })],
  ['教練改學生帳號', d => setDoc(doc(d('coach'), 'users/stu'), { name: 'x' })],
  ['學生讀教練的訓練資料', d => getDoc(doc(d('stu'), 'users/coach/shared/garmin'))],
  ['陌生人讀別人帳號', d => getDoc(doc(d('other'), 'users/stu'))],
  ['陌生人讀別人訓練資料', d => getDoc(doc(d('other'), 'users/stu/shared/garmin'))],
  ['陌生人讀別人金鑰', d => getDoc(doc(d('other'), 'users/stu/private/keys'))],
  ['沒登入讀帳號', d => getDoc(doc(d(null), 'users/stu'))],
  ['建立自己的邀請碼', d => setDoc(doc(d('stu'), 'invites/CCCCCCCC'), { student: 'stu', name: 'stu', exp: later(7) })],
  ['用別人的名義建立邀請碼', d => setDoc(doc(d('stu'), 'invites/DDDDDDDD'), { student: 'other', name: 'x', exp: later(7) })],
  ['邀請碼期限超過 8 天', d => setDoc(doc(d('stu'), 'invites/EEEEEEEE'), { student: 'stu', name: 'stu', exp: later(30) })],
  ['登入後查一張邀請碼', d => getDoc(doc(d('coach'), 'invites/AAAAAAAA'))],
  ['列出所有邀請碼', d => getDocs(collection(d('coach'), 'invites'))],
  ['教練用有效邀請碼加入', d => setDoc(doc(d('coach'), 'links/other_coach'), { student: 'other', coach: 'coach', studentName: '小王', coachName: 'coach', code: 'BBBBBBBB' })],
  ['用過期邀請碼加入', d => setDoc(doc(d('admin'), 'links/other_admin'), { student: 'other', coach: 'admin', studentName: '小王', coachName: 'a', code: 'OLDOLDOL' })],
  ['加入時名字對不上', d => setDoc(doc(d('admin'), 'links/other_admin'), { student: 'other', coach: 'admin', studentName: '別人', coachName: 'a', code: 'BBBBBBBB' })],
  ['學生讀自己的教練關聯', d => getDocs(query(collection(d('stu'), 'links'), where('student', '==', 'stu')))],
  ['教練讀自己的學生關聯', d => getDocs(query(collection(d('coach'), 'links'), where('coach', '==', 'coach')))],
  ['陌生人讀別人的關聯', d => getDoc(doc(d('other'), 'links/stu_coach'))],
  ['學生解除教練關聯', d => deleteDoc(doc(d('stu'), 'links/stu_coach'))],
  ['學生刪自己的邀請碼', d => deleteDoc(doc(d('other'), 'invites/OLDOLDOL'))],
  ['寫任意其他集合', d => setDoc(doc(d('stu'), 'random/x'), { a: 1 })],
];
const res = {};
for (const k of ['prod', 'draft']) {
  const { t, as } = await env(RULES[k]); res[k] = [];
  for (const [name, f] of EXIST) { res[k].push(await allow(f(as))); }
  await t.cleanup();
}
EXIST.forEach(([name], i) => ok(`既有規則不變：${name}（${res.prod[i] ? '允許' : '拒絕'}）`, res.prod[i] === res.draft[i], res.prod[i] === res.draft[i] ? '' : `正式 ${res.prod[i]}、草案 ${res.draft[i]}`));

/* ---------- 2. 新增的會員集合（只用草案） ---------- */
const { t, as } = await env(RULES.draft);
const A = async (name, want, p) => ok(`${want ? '允許' : '拒絕'}：${name}`, (await allow(p)) === want);
await A('登入的人讀功能開關', true, getDoc(doc(as('stu'), 'meta/flags')));
await A('沒登入讀功能開關', false, getDoc(doc(as(null), 'meta/flags')));
await A('一般使用者改功能開關', false, setDoc(doc(as('stu'), 'meta/flags'), { paywall_enabled: true }));
await A('一般使用者改方案價格', false, setDoc(doc(as('stu'), 'meta/plans'), { plans: { x: 1 } }));
await A('管理員改功能開關', true, setDoc(doc(as('admin'), 'meta/flags'), { membership_enabled: false, emergency_off: true }));
await A('確認自己是不是管理員', true, getDoc(doc(as('stu'), 'admins/stu')));
await A('查別人是不是管理員', false, getDoc(doc(as('stu'), 'admins/admin')));
await A('一般使用者列出管理員', false, getDocs(collection(as('stu'), 'admins')));
await A('把自己加成管理員', false, setDoc(doc(as('stu'), 'admins/stu'), { at: 1 }));
await A('管理員在網站上新增管理員', false, setDoc(doc(as('admin'), 'admins/other'), { at: 1 }));
await A('寫自己的會員基本資料（允許的欄位）', true, setDoc(doc(as('other'), 'members/other'), { name: 'o', email: 'o@x', lastSeenAt: serverTimestamp(), roles: ['athlete'], garminLinked: false, firstSeenAt: serverTimestamp(), createdAt: 'x', source: 'web' }));
await A('自己的會員資料偷加方案欄位', false, setDoc(doc(as('other'), 'members/other'), { plan: 'athlete_pro' }, { merge: true }));
await A('讀別人的會員資料', false, getDoc(doc(as('other'), 'members/stu')));
await A('一般使用者列出會員', false, getDocs(collection(as('stu'), 'members')));
await A('管理員列出會員', true, getDocs(collection(as('admin'), 'members')));
await A('讀自己的訂閱', true, getDoc(doc(as('stu'), 'subscriptions/stu')));
await A('讀別人的訂閱', false, getDoc(doc(as('other'), 'subscriptions/stu')));
await A('自己把訂閱改成 PRO', false, setDoc(doc(as('other'), 'subscriptions/other'), { athlete: { plan: 'athlete_pro', status: 'active' } }));
await A('讀自己的訂閱歷史', true, getDocs(collection(as('stu'), 'subscriptions/stu/history')));
await A('自己寫訂閱歷史', false, setDoc(doc(as('stu'), 'subscriptions/stu/history/h2'), { a: 1 }));
await A('管理員贈送訂閱', true, setDoc(doc(as('admin'), 'subscriptions/other'), { athlete: { plan: 'athlete_pro', status: 'gifted' } }));
await A('自己設既有用戶保護', false, setDoc(doc(as('other'), 'entitlements/other'), { legacy: true }));
await A('讀自己的保護狀態', true, getDoc(doc(as('stu'), 'entitlements/stu')));
await A('管理員設既有用戶保護', true, setDoc(doc(as('admin'), 'entitlements/other'), { legacy: true }));
await A('學生讀自己教練的 PRO 狀態', true, getDoc(doc(as('stu'), 'memberPub/coach')));
await A('不是學生的人讀教練的 PRO 狀態', false, getDoc(doc(as('other'), 'memberPub/coach')));
await A('列出所有教練的 PRO 狀態', false, getDocs(collection(as('admin'), 'memberPub')));
await A('教練自己設成 PRO', false, setDoc(doc(as('coach'), 'memberPub/coach'), { coachPro: true }));
await A('記自己的使用次數', true, setDoc(doc(as('other'), 'usage/other'), { m: { '2026-12': { line_import: 1 } }, at: serverTimestamp() }, { merge: true }));
await A('使用次數偷放其他欄位', false, setDoc(doc(as('other'), 'usage/other'), { m: {}, acts: '[...]' }, { merge: true }));
await A('改別人的使用次數', false, setDoc(doc(as('other'), 'usage/stu'), { m: {} }, { merge: true }));
await A('讀別人的使用次數', false, getDoc(doc(as('other'), 'usage/stu')));
await A('新增自己的使用事件', true, setDoc(doc(as('other'), 'events/other_1'), { u: 'other', f: 'view_run', d: '2026-12-30', t: 1 }));
await A('用別人的名義新增事件', false, setDoc(doc(as('other'), 'events/other_2'), { u: 'stu', f: 'view_run', d: '2026-12-30', t: 1 }));
await A('事件偷放訓練內容', false, setDoc(doc(as('other'), 'events/other_3'), { u: 'other', f: 'view_run', d: '2026-12-30', t: 1, acts: '[]' }));
await A('一般使用者讀事件', false, getDoc(doc(as('stu'), 'events/stu_1')));
await A('改事件', false, updateDoc(doc(as('stu'), 'events/stu_1'), { t: 2 }));
await A('知道代碼查一張優惠碼', true, getDoc(doc(as('stu'), 'promos/TRI2027')));
await A('一般使用者列出優惠碼', false, getDocs(collection(as('stu'), 'promos')));
await A('一般使用者建立優惠碼', false, setDoc(doc(as('stu'), 'promos/FREE100'), { kind: 'percent', value: 100 }));
await A('管理員建立優惠碼', true, setDoc(doc(as('admin'), 'promos/NEW10'), { kind: 'percent', value: 10 }));
await A('管理員新增異動紀錄（署名自己）', true, setDoc(doc(as('admin'), 'audit/a2'), { by: 'admin', what: 'x' }));
await A('管理員用別人的名義寫異動紀錄', false, setDoc(doc(as('admin'), 'audit/a3'), { by: 'stu', what: 'x' }));
await A('管理員改異動紀錄', false, updateDoc(doc(as('admin'), 'audit/a1'), { by: 'x' }));
await A('管理員刪異動紀錄', false, deleteDoc(doc(as('admin'), 'audit/a1')));
await A('一般使用者讀異動紀錄', false, getDoc(doc(as('stu'), 'audit/a1')));
// 管理員不會因為是管理員就看到會員的私人資料
await A('管理員讀會員的訓練資料', false, getDoc(doc(as('admin'), 'users/stu/shared/garmin')));
await A('管理員讀會員的 Garmin 金鑰', false, getDoc(doc(as('admin'), 'users/stu/private/keys')));
await A('管理員讀會員帳號', false, getDoc(doc(as('admin'), 'users/stu')));
await A('管理員讀教練學生關聯', false, getDoc(doc(as('admin'), 'links/stu_coach')));
await t.cleanup();
fs.writeFileSync(here('./result.json'), JSON.stringify({ at: new Date().toISOString(), pass: n - fail, total: n, items: out }, null, 1));
console.log(`\n${n - fail}/${n} 通過`); process.exit(fail ? 1 : 0);
