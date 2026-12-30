import fs from 'fs';
const store = {}; globalThis.window = globalThis; globalThis.sessionStorage = { getItem: k => store[k] ?? null, setItem: (k, v) => store[k] = String(v), removeItem: k => delete store[k] };
globalThis.localStorage = { getItem: k => store['L' + k] ?? null, setItem: (k, v) => store['L' + k] = String(v), removeItem: k => delete store['L' + k] };
new Function(fs.readFileSync('' + new URL('../../membership.js', import.meta.url).pathname + '', 'utf8'))();
const M = window.TL_MEMBER; let fail = 0, n = 0;
const ok = (name, c) => { n++; if (!c) fail++; console.log((c ? '✅ ' : '❌ ') + name); };
const ad = (o = {}) => ({ flags: async () => o.flags ?? null, isAdmin: async () => !!o.admin, plans: async () => o.plans ?? null, entitlements: async () => o.ent ?? null, subscriptions: async () => o.subs ?? null, coachPro: async () => !!o.coachPro, usage: async () => o.usage ?? null, track: async () => {} });
const live = M.FEATURES.filter(f => f.status !== 'future'), fut = M.FEATURES.filter(f => f.status === 'future');
const NEW = { uid: 'n', metadata: { creationTime: '2027-02-01T00:00:00Z' } }, OLD = { uid: 'o', metadata: { creationTime: '2026-10-01T00:00:00Z' } };
const ON = { membership_enabled: true, paywall_enabled: true, quota_enforcement_enabled: true, legacy_cutoff: '2027-01-15T00:00:00+08:00' };
// 1 預設（正式現況）：全部放行、額度不限、未來功能不顯示
await M.load(ad(), NEW);
ok('預設：已存在的功能全部可用', live.every(f => M.can(f.id)));
ok('預設：未來功能都不顯示為可用', fut.every(f => !M.can(f.id)));
ok('預設：所有額度不限', Object.keys(M.LIMITS).every(k => M.limit(k) === null));
ok('預設：會員畫面不顯示', !M.visible());
ok('預設：教練加學生不限', M.canAddStudent(99).ok);
// 2 讀取失敗
await M.load({ ...ad(), flags: async () => { throw new Error('offline'); }, isAdmin: async () => { throw new Error('offline'); } }, NEW);
ok('會員服務連不上：已存在的功能全部可用', live.every(f => M.can(f.id)) && M.limit('line_import_month') === null);
// 3 開關打開、新用戶免費方案
await M.load(ad({ flags: ON }), NEW);
ok('啟用後新用戶：免費功能可用', M.can('line_import') && M.can('garmin_sync') && M.can('pmc_today'));
ok('啟用後新用戶：PRO 功能鎖住', !M.can('power_curve') && !M.can('brick') && !M.can('pmc_history'));
ok('啟用後新用戶：LINE 每月 5 次', M.limit('line_import_month') === 5 && M.left('line_import_month') === 5);
M.use('line_import'); M.use('line_import');
ok('用了 2 次剩 3 次', M.left('line_import_month') === 3);
ok('免費賽事 1 場', M.limit('races') === 1);
// 4 既有用戶
await M.load(ad({ flags: ON }), OLD);
ok('既有用戶：所有已存在的功能都保留', live.every(f => M.can(f.id)) && M.limit('line_import_month') === null && M.canAddStudent(30).ok);
ok('既有用戶：未來功能一樣不顯示', fut.every(f => !M.can(f.id)));
await M.load(ad({ flags: { ...ON, legacy_cutoff: null } }), NEW);
ok('沒設定判定時間：所有人都是既有用戶', M.legacy() && M.can('brick'));
await M.load(ad({ flags: ON }), { uid: 'x' });
ok('不知道註冊時間：當成既有用戶', M.legacy());
await M.load(ad({ flags: ON, ent: { legacy: true } }), NEW);
ok('管理員標記的保護權限', M.legacy());
// 5 訂閱狀態
const T = Date.now(), d = 864e5;
for (const [stt, end, exp] of [['active', T + 10 * d, true], ['trialing', T + 3 * d, true], ['gifted', T + 30 * d, true], ['canceled', T + 5 * d, true], ['canceled', T - d, false], ['past_due', T - 2 * d, true], ['past_due', T - 9 * d, false], ['expired', T + d, false], ['free', null, false]]) {
  await M.load(ad({ flags: ON, subs: { athlete: { plan: 'athlete_pro', status: stt, endsAt: end } } }), NEW);
  ok(`訂閱 ${stt}${end ? (end > T ? '（未到期）' : `（過期 ${Math.round((T - end) / d)} 天）`) : ''} → ${exp ? 'PRO' : 'FREE'}`, M.can('brick') === exp && (M.plan('athlete').id === (exp ? 'athlete_pro' : 'athlete_free')));
}
ok('到期降級：免費功能照常可用', M.can('line_import') && M.can('history_full'));
// 6 選手、教練分開
await M.load(ad({ flags: ON, subs: { coach: { plan: 'coach_pro', status: 'active' } } }), NEW);
ok('只買教練 PRO：選手仍是免費', M.plan('athlete').id === 'athlete_free' && M.plan('coach').id === 'coach_pro' && !M.can('brick'));
ok('教練 PRO 上限 25 人', M.limit('students') === 25 && M.canAddStudent(24).ok && !M.canAddStudent(25).ok);
await M.load(ad({ flags: ON }), NEW);
ok('教練免費上限 3 人，只擋新增', M.limit('students') === 3 && !M.canAddStudent(5).ok);
// 7 付費教練帶給學生
await M.load(ad({ flags: ON, coachPro: true }), NEW);
ok('免費選手＋付費教練：逐組比對、間歇不限、預估 TSS', M.can('set_compliance') && M.limit('interval_month') === null && M.can('estimated_tss'));
ok('免費選手＋付費教練：其他 PRO 不會跟著開', !M.can('brick') && !M.can('power_curve'));
await M.load(ad({ flags: ON, coachPro: false }), NEW);
ok('解除付費教練後：協作權限停止', !M.can('set_compliance'));
// 8 緊急總開關
await M.load(ad({ flags: { ...ON, emergency_off: true } }), NEW);
ok('緊急關閉：全部回到原本', live.every(f => M.can(f.id)) && M.limit('line_import_month') === null);
await M.load(ad({ flags: { ...ON, maintenance_mode: true } }), NEW);
ok('維護中：不鎖功能、不顯示會員畫面', live.every(f => M.can(f.id)) && !M.visible());
// 9 管理員預覽
await M.load(ad({ admin: true }), OLD);
ok('管理員（開關關閉）：沒預覽時一切照舊', live.every(f => M.can(f.id)));
M.setPreview({ athlete: 'athlete_free' });
ok('管理員預覽免費方案：看得到限制', !M.can('brick') && M.limit('line_import_month') === 5);
M.setPreview(null);
ok('取消預覽：恢復', M.can('brick'));
await M.load(ad({}), OLD);
ok('一般使用者不能預覽', M.setPreview({ athlete: 'athlete_free' }) === false && M.can('brick'));
// 10 後台改價格與上限
await M.load(ad({ flags: ON, plans: { athlete_free: { limits: { line_import_month: 8 } }, athlete_pro: { price: { month: 199 } } } }), NEW);
ok('後台設定覆蓋預設：上限 8、月費 199', M.limit('line_import_month') === 8 && M.state().plans.athlete_pro.price.month === 199 && M.state().plans.athlete_pro.price.year === 1490);
// 11 優惠碼
const pr = (p, plan = 'athlete_pro', cy = 'month') => M.promoPrice(p, plan, cy);
await M.load(ad({ flags: ON }), NEW);
ok('優惠 8 折：149→119', pr({ code: 'A', kind: 'percent', value: 20 }).price === 119);
ok('折抵 50 元：1490→1440', pr({ code: 'B', kind: 'fixed', value: 50 }, 'athlete_pro', 'year').price === 1440);
ok('送 30 天', pr({ code: 'C', kind: 'free_days', value: 30 }).freeDays === 30);
ok('過期的優惠碼不能用', !pr({ code: 'D', kind: 'percent', value: 10, endsAt: T - d }).ok);
ok('用完的優惠碼不能用', !pr({ code: 'E', kind: 'percent', value: 10, maxUses: 3, used: 3 }).ok);
ok('指定方案以外不能用', !pr({ code: 'F', kind: 'percent', value: 10, plans: ['coach_pro'] }).ok);
// 12 付款抽象層
let threw = false; try { await M.PAY.providers.mock.checkout({ planId: 'athlete_pro' }); } catch { threw = true; }
ok('正式環境一般使用者：模擬付款不能用', threw);
for (const k of ['tw_gateway', 'apple_iap', 'google_play']) { let e = null; try { await M.PAY.providers[k].checkout({}); } catch (x) { e = x; } ok(`${k} 尚未設定、不能扣款`, e?.code === 'not_configured'); }
await M.load(ad({}), NEW, { sandbox: true });
const sub = await M.PAY.providers.mock.checkout({ planId: 'athlete_pro', cycle: 'year' });
ok('測試環境模擬付款：產生標示 test 的訂閱', sub.test && sub.provider === 'mock' && sub.status === 'active' && sub.amount === 1490);
ok('模擬付款預設走 mock（金流未開）', M.PAY.provider() === M.PAY.providers.mock);
// 13 2026.12.30 功能分級決定：補給計畫 FREE、體能推估 PRO、既有用戶兩項永久保留
await M.load(ad(), NEW);
ok('分級／開關關閉：補給計畫和體能推估都照常可用', M.can('fueling_plan') && M.can('load_forecast'));
await M.load(ad({ flags: ON }), NEW);
ok('分級／新的免費選手：補給計畫可用', M.can('fueling_plan'));
ok('分級／新的免費選手：體能推估鎖住', !M.can('load_forecast'));
await M.load(ad({ flags: ON, subs: { athlete: { plan: 'athlete_pro', status: 'active', endsAt: Date.now() + 30 * 864e5 } } }), NEW);
ok('分級／PRO 選手：兩項都可用', M.can('fueling_plan') && M.can('load_forecast'));
await M.load(ad({ flags: ON, subs: { athlete: { plan: 'athlete_pro', status: 'expired', endsAt: Date.now() - 864e5 } } }), NEW);
ok('分級／PRO 到期：補給計畫照常、體能推估鎖住', M.can('fueling_plan') && !M.can('load_forecast'));
await M.load(ad({ flags: ON }), OLD);
ok('分級／更新前註冊的既有用戶：兩項都永久保留', M.can('fueling_plan') && M.can('load_forecast'));
await M.load(ad({ flags: { ...ON, legacy_cutoff: '2030-01-01T00:00:00+08:00' } }), OLD);
ok('分級／判定時間改晚，既有用戶仍保留', M.can('load_forecast'));
ok('分級／補給計畫在 FREE、體能推估只在 PRO', M.PLANS_DEFAULT.athlete_free.features.includes('fueling_plan') && !M.PLANS_DEFAULT.athlete_free.features.includes('load_forecast') && M.PLANS_DEFAULT.athlete_pro.features.includes('load_forecast'));
console.log(`\n${n - fail}/${n} 通過`);
process.exit(fail ? 1 : 0);
