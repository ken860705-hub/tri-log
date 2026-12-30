/* ---------- TRI LOG 會員方案、功能權限、功能開關（2026.12.30 建立，預設全部關閉） ----------
   1. 開關全部關閉時（現在的正式狀態），這個檔案對現有畫面沒有任何影響：
      已存在的功能 can() 一律回 true、額度 limit() 一律回 null（不限）、未來功能一律不顯示。
   2. 會員資料不存在、讀取失敗、這個檔案出錯 → 照原本流程（已存在的功能放行），不會因為會員系統壞掉讓原本的功能不能用。
   3. 這裡只決定「畫面上給不給用」。誰能讀誰的資料，一律由 Firestore 安全規則決定；付費不會擴大任何人的資料存取範圍。
   4. 價格、功能、次數、人數上限都是「設定資料」：預設值寫在這裡，正式啟用後由管理後台存到 meta/plans 覆蓋，頁面上不寫死。
   5. 選手和教練是兩個獨立的身份：同一個帳號可以同時有選手方案和教練方案，互不影響。 */
(function () {
  'use strict';
  const NOW = () => Date.now();
  const ym = (t = NOW()) => new Date(t + 8 * 3600e3).toISOString().slice(0, 7); // 台灣時間的年月，額度每月重算

  /* ---------- 功能開關：後端（Firestore meta/flags）統一管理，這裡是讀不到時的預設值 ---------- */
  const FLAGS_DEFAULT = {
    membership_enabled: false,        // 會員系統總開關：關閉＝和更新前完全一樣
    billing_enabled: false,           // 金流（真的扣款）：本次不啟用
    paywall_enabled: false,           // 付費牆：鎖 PRO 功能
    quota_enforcement_enabled: false, // 使用次數、人數上限
    upgrade_prompt_enabled: false,    // 升級提示
    trial_countdown_enabled: false,   // 試用倒數
    legacy_user_protection: true,     // 既有用戶保護：永遠預設開啟
    maintenance_mode: false,          // 會員服務維護中：會員相關畫面暫停，原本的功能照常
    usage_tracking_enabled: false,    // 功能使用統計（正式環境預設關閉，確認隱私說明後才開）
    emergency_off: false,             // 緊急總開關：開啟＝立刻取消所有會員限制，回到原本體驗（不用重新部署）
    legacy_cutoff: null,              // 既有用戶判定時間（ISO）：這個時間以前註冊的都是既有用戶；沒設＝所有人都是既有用戶
  };

  /* ---------- 功能清單：status＝live（現在網站已經有）／partial（有基本版）／future（還沒有，只預留識別碼，不顯示為可用） ----------
     where：現在在網站的哪裡（盤點結果），方便之後接權限 */
  const F = (id, side, zh, en, status, where = '') => ({ id, side, zh, en, status, where });
  const FEATURES = [
    // 選手：免費就有
    F('google_login', 'athlete', 'Google 登入', 'Google sign-in', 'live', 'account.js'),
    F('garmin_sync', 'athlete', 'Garmin 自動同步', 'Garmin auto sync', 'live', 'account.js garminSync'),
    F('fit_import', 'athlete', 'FIT 檔案匯入', 'FIT file import', 'live', 'import.js'),
    F('history_full', 'athlete', '完整個人歷史訓練紀錄', 'Full personal history', 'live', '紀錄頁'),
    F('multi_sport', 'athlete', '游泳、自行車、跑步及其他運動紀錄', 'Swim, bike, run and other sports', 'live', '紀錄頁'),
    F('charts_basic', 'athlete', '基礎訓練圖表', 'Basic training charts', 'live', '訓練詳情 圖表'),
    F('laps_basic', 'athlete', '基礎分圈數據', 'Basic lap data', 'live', '訓練詳情 分圈'),
    F('metrics_basic', 'athlete', '平均心率、功率、配速', 'Average HR, power, pace', 'live', '訓練詳情 摘要'),
    F('load_basic', 'athlete', 'NP、TSS、IF 基礎數值', 'NP, TSS, IF', 'live', 'core.js intensity'),
    F('swim_basic', 'athlete', '基礎 SWOLF 與划頻', 'Basic SWOLF and stroke rate', 'live', '游泳數據'),
    F('zones', 'athlete', '心率及功率區間', 'HR and power zones', 'live', '目標頁 區間'),
    F('rpe_notes', 'athlete', 'RPE 與訓練心得', 'RPE and session notes', 'live', '訓練詳情 感覺'),
    F('weekly_report', 'athlete', '基礎週報', 'Weekly report', 'live', '分析 報告 週'),
    F('calendar', 'athlete', '週課表與月課表', 'Weekly and monthly calendar', 'live', '課表頁'),
    F('plan_manual', 'athlete', '手動新增課表', 'Add sessions manually', 'live', '課表 ＋'),
    F('plan_copy', 'athlete', '複製課表', 'Copy a session', 'future'),
    F('coach_plans', 'athlete', '接受教練課表', 'Receive coach sessions', 'live', '教練排課'),
    F('plan_completion', 'athlete', '課表完成率', 'Plan completion', 'live', 'core.js weekStats'),
    F('plan_time_compare', 'athlete', '預計與實際時間比對', 'Planned vs actual time', 'live', '週曆、月曆'),
    F('line_import', 'athlete', 'LINE 文字課表匯入', 'LINE text plan import', 'live', 'plan-import.js'),
    F('custom_templates', 'athlete', '自訂課表模板', 'Custom session templates', 'future', '現在只有內建模板（WO_TPL），還不能自己存模板'),
    F('interval_analysis', 'athlete', '進階間歇分析', 'Interval analysis', 'live', '訓練詳情 課表比對（間歇辨識）'),
    F('trend_view', 'athlete', '訓練趨勢', 'Training trends', 'live', '分析 總覽'),
    F('recovery_trend', 'athlete', '恢復趨勢', 'Recovery trends', 'live', '首頁 恢復、分析 恢復'),
    F('pmc_today', 'athlete', 'CTL、ATL、TSB 當日數值', "Today's CTL, ATL, TSB", 'live', '首頁 體能狀態'),
    F('races', 'athlete', '目標賽事管理', 'Race goals', 'live', '目標頁 賽事目標'),
    F('data_export', 'athlete', '個人原始資料匯出', 'Export my raw data', 'future', '現在只有 .ics 課表、.zwo 單堂課表下載'),
    F('fueling_plan', 'athlete', '補給策略規劃', 'Fueling plan', 'live', '目標頁 補給計畫（三鐵、自行車賽）；2026.12.30 決定放 FREE'),
    // 選手：PRO
    F('history_trends', 'athlete', '完整歷史分析趨勢', 'Full history trends', 'live', '分析 總覽 近 8／12／24 週'),
    F('set_compliance', 'athlete', '逐組課表達成率', 'Per-set compliance', 'live', '課表比對 每一組'),
    F('power_curve', 'athlete', '功率持續時間曲線', 'Power duration curve', 'live', '分析 自行車 功率曲線'),
    F('hr_drift', 'athlete', '心率漂移分析', 'Heart-rate drift', 'live', '分析 心率解耦'),
    F('run_efficiency', 'athlete', '跑步效率分析', 'Running efficiency', 'live', '分析 跑步 同心率下的配速'),
    F('swim_efficiency', 'athlete', '游泳效率進階分析', 'Advanced swim efficiency', 'live', '分析 游泳 游泳效率'),
    F('brick', 'athlete', '騎跑轉換分析', 'Brick (bike-to-run) analysis', 'live', '分析 騎跑轉換'),
    F('period_compare', 'athlete', '不同時期訓練比較', 'Compare training periods', 'live', '分析 訓練趨勢比較、報告同期比較'),
    F('threshold_tracking', 'athlete', 'FTP、CSS 及閾值變化追蹤', 'FTP, CSS and threshold tracking', 'live', '分析 能力'),
    F('pmc_history', 'athlete', '完整 CTL、ATL、TSB 歷史曲線', 'Full CTL/ATL/TSB history', 'live', '分析 體能與疲勞'),
    F('recovery_baseline', 'athlete', '個人恢復基準趨勢', 'Personal recovery baseline', 'live', 'HRV 平衡範圍'),
    F('recovery_load', 'athlete', '恢復與訓練負荷交叉分析', 'Recovery vs training load', 'live', '分析 訓練負荷與恢復的關聯'),
    F('estimated_tss', 'athlete', '預估 TSS', 'Estimated TSS', 'live', '週曆、月曆 ≈ 預估'),
    F('week_copy', 'athlete', '整週課表複製', 'Copy a whole week', 'future'),
    F('periodization', 'athlete', '多週週期化訓練', 'Multi-week periodization', 'future', '現在的「備賽進程」只顯示分期，不會排多週課表'),
    F('multi_race', 'athlete', '多場目標賽事管理', 'Multiple race goals', 'live', '目標頁 可加多場'),
    F('report_monthly', 'athlete', '完整月報', 'Monthly report', 'live', '分析 報告 月'),
    F('report_annual', 'athlete', '年度報告', 'Annual report', 'future'),
    F('pdf_export', 'athlete', 'PDF 報告匯出', 'PDF report export', 'future'),
    F('attachments_plus', 'athlete', '進階附件雲端容量', 'More attachment cloud storage', 'future', '現在每個附件 700 KB 以內備份到帳號'),
    F('load_forecast', 'athlete', '體能到比賽日的推估', 'Fitness forecast to race day', 'live', '目標頁 備賽進程裡的「體能到比賽日的推估」；2026.12.30 決定放 PRO，更新前註冊的既有用戶永久保留'),
    F('race_simulation', 'athlete', '賽事成績模擬', 'Race result simulation', 'future'),
    F('ai_analysis', 'athlete', 'AI 訓練分析', 'AI training analysis', 'future'),
    // 教練：免費就有
    F('coach_students', 'coach', '管理學生', 'Manage athletes', 'live', '學生分頁'),
    F('coach_invite', 'coach', '學生邀請連結', 'Athlete invite link', 'live', '設定 邀請碼'),
    F('coach_view_records', 'coach', '查看授權的學生訓練紀錄', "View athletes' training", 'live', '教練模式'),
    F('coach_view_recovery', 'coach', '查看授權的恢復數據', "View athletes' recovery", 'live', '教練模式'),
    F('coach_plan_student', 'coach', '個別學生安排課表', 'Plan sessions per athlete', 'live', '教練模式 課表'),
    F('coach_feedback', 'coach', 'RPE 與訓練回饋', 'RPE and feedback', 'live', '教練模式 感覺'),
    F('coach_completion', 'coach', '課表完成率', 'Plan completion', 'live', '學生清單長條'),
    F('coach_templates', 'coach', '自訂課表模板', 'Custom session templates', 'future'),
    // 教練：PRO
    F('coach_week_copy', 'coach', '整週課表複製', 'Copy a whole week', 'future'),
    F('coach_batch', 'coach', '批次派發課表', 'Send sessions to many athletes', 'future'),
    F('coach_groups', 'coach', '學生分類與群組管理', 'Athlete groups', 'future'),
    F('coach_overview', 'coach', '全體學生狀態總覽', 'All-athlete overview', 'partial', '學生清單有每人本週完成度，還沒有全體儀表板'),
    F('coach_student_analysis', 'coach', '學生進階訓練分析', "Athletes' advanced analysis", 'live', '教練模式 分析頁'),
    F('coach_weekly_reports', 'coach', '自動整理學生週報', 'Automatic weekly athlete reports', 'future'),
    F('coach_alerts', 'coach', '訓練異常與疲勞提醒', 'Training anomaly and fatigue alerts', 'partial', '看單一學生時首頁有受傷風險提醒；還沒有全體提醒'),
    F('coach_ftp_power', 'coach', '依學生個人 FTP 換算功率', "Power from each athlete's FTP", 'live', '教練看學生時用學生的能力基準'),
    F('coach_css_pace', 'coach', '依 CSS 換算游泳配速', 'Swim pace from CSS', 'live', '同上'),
    F('coach_threshold_pace', 'coach', '依個人閾值換算跑步配速', 'Run pace from threshold', 'live', '同上'),
    F('coach_periodization', 'coach', '多週週期化課表', 'Multi-week periodization', 'future'),
    F('coach_pdf', 'coach', 'PDF 學生報告', 'PDF athlete reports', 'future'),
    F('coach_logo', 'coach', '自訂教練 Logo', 'Custom coach logo', 'future'),
  ];
  const FEAT = Object.fromEntries(FEATURES.map(f => [f.id, f]));
  // 只用來統計的功能代碼（後台「功能使用分析」）：不影響權限
  const EVENTS = ['view_swim', 'view_run', 'view_bike', 'view_recovery', 'view_report', 'plan_compare', 'coach_view_student'];

  /* ---------- 額度（null＝不限）：key → 對應功能 ---------- */
  const LIMITS = {
    line_import_month: { feature: 'line_import', zh: 'LINE 課表匯入（每月）', en: 'LINE imports per month', unit: '次' },
    templates: { feature: 'custom_templates', zh: '自訂課表模板', en: 'Custom templates', unit: '組' },
    interval_month: { feature: 'interval_analysis', zh: '進階間歇分析（每月）', en: 'Interval analyses per month', unit: '次' },
    trend_days: { feature: 'trend_view', zh: '訓練趨勢範圍', en: 'Training trend range', unit: '天' },
    recovery_days: { feature: 'recovery_trend', zh: '恢復趨勢範圍', en: 'Recovery trend range', unit: '天' },
    races: { feature: 'races', zh: '同時管理的目標賽事', en: 'Active race goals', unit: '場' },
    students: { feature: 'coach_students', zh: '管理學生上限', en: 'Athlete limit', unit: '人' },
  };

  // 2026.12.30 決定：補給計畫放 FREE（所有選手完整使用）；體能到比賽日的推估放 PRO。兩項都是既有功能，更新前註冊的既有用戶永久保留（isLegacy）
  const FREE_A = ['google_login', 'garmin_sync', 'fit_import', 'history_full', 'multi_sport', 'charts_basic', 'laps_basic', 'metrics_basic', 'load_basic', 'swim_basic', 'zones', 'rpe_notes', 'weekly_report', 'calendar', 'plan_manual', 'plan_copy', 'coach_plans', 'plan_completion', 'plan_time_compare', 'line_import', 'custom_templates', 'interval_analysis', 'trend_view', 'recovery_trend', 'pmc_today', 'races', 'data_export', 'fueling_plan'];
  const PRO_A = [...FREE_A, 'history_trends', 'set_compliance', 'power_curve', 'hr_drift', 'run_efficiency', 'swim_efficiency', 'brick', 'period_compare', 'threshold_tracking', 'pmc_history', 'recovery_baseline', 'recovery_load', 'estimated_tss', 'week_copy', 'periodization', 'multi_race', 'report_monthly', 'report_annual', 'pdf_export', 'attachments_plus', 'load_forecast'];
  const FREE_C = ['coach_students', 'coach_invite', 'coach_view_records', 'coach_view_recovery', 'coach_plan_student', 'coach_feedback', 'coach_completion', 'coach_templates'];
  const PRO_C = [...FREE_C, 'coach_week_copy', 'coach_batch', 'coach_groups', 'coach_overview', 'coach_student_analysis', 'coach_weekly_reports', 'coach_alerts', 'coach_ftp_power', 'coach_css_pace', 'coach_threshold_pace', 'coach_periodization', 'coach_pdf', 'coach_logo'];

  /* ---------- 方案（預設值；管理後台改的存在 meta/plans，會覆蓋這裡） ---------- */
  const P = (id, side, name, month, year, features, limits, extra = {}) => ({ id, side, name, currency: 'TWD', price: { month, year }, features, limits, trialDays: 0, enabled: true, order: 0, ...extra });
  const PLANS_DEFAULT = {
    athlete_free: P('athlete_free', 'athlete', 'ATHLETE FREE', 0, 0, FREE_A, { line_import_month: 5, templates: 5, interval_month: 3, trend_days: 28, recovery_days: 7, races: 1 }, { order: 1, zh: '免費選手', en: 'Free athlete' }),
    athlete_pro: P('athlete_pro', 'athlete', 'ATHLETE PRO', 149, 1490, PRO_A, { line_import_month: null, templates: null, interval_month: null, trend_days: null, recovery_days: null, races: null }, { order: 2, zh: '進階選手', en: 'Pro athlete' }),
    coach_free: P('coach_free', 'coach', 'COACH FREE', 0, 0, FREE_C, { students: 3, templates: 5 }, { order: 1, zh: '免費教練', en: 'Free coach' }),
    coach_pro: P('coach_pro', 'coach', 'COACH PRO', 990, 9900, PRO_C, { students: 25, templates: null }, { order: 2, zh: '專業教練', en: 'Pro coach' }),
    // 預留：先不啟用、不顯示
    coach_basic: P('coach_basic', 'coach', 'COACH BASIC', null, null, FREE_C, { students: 10 }, { enabled: false, reserved: true, zh: '基礎教練' }),
    coach_team: P('coach_team', 'coach', 'COACH TEAM', null, null, PRO_C, { students: null }, { enabled: false, reserved: true, zh: '教練團隊' }),
    athlete_pro_plus: P('athlete_pro_plus', 'athlete', 'ATHLETE PRO PLUS', null, null, PRO_A, {}, { enabled: false, reserved: true, zh: '進階選手 PLUS' }),
    club: P('club', 'coach', 'CLUB', null, null, PRO_C, {}, { enabled: false, reserved: true, zh: '俱樂部方案' }),
    enterprise: P('enterprise', 'coach', 'ENTERPRISE', null, null, PRO_C, {}, { enabled: false, reserved: true, zh: '企業合作方案' }),
    ai_credits: P('ai_credits', 'athlete', 'AI CREDITS', null, null, [], {}, { enabled: false, reserved: true, addon: true, zh: 'AI 額度方案' }),
    founding: P('founding', 'athlete', 'FOUNDING MEMBER', null, null, PRO_A, {}, { enabled: false, reserved: true, zh: '創始會員方案' }),
  };
  const FREE_PLAN = { athlete: 'athlete_free', coach: 'coach_free' };
  // 付費教練帶給學生的功能（只限執行該教練派的課表所需的比對與協作），不擴大資料存取範圍
  const COACH_INHERIT = ['set_compliance', 'interval_analysis', 'estimated_tss'];
  const SUB_STATUS = ['free', 'trialing', 'active', 'past_due', 'canceled', 'expired', 'gifted'];
  const PAST_DUE_GRACE_DAYS = 7;

  /* ---------- 目前狀態（account.js 讀完雲端後填進來；讀不到就保持預設） ---------- */
  const st = { loaded: false, failed: false, flags: { ...FLAGS_DEFAULT }, plans: PLANS_DEFAULT, uid: null, createdAt: null, isAdmin: false, ent: null, subs: {}, coachPro: false, usage: { month: ym(), counts: {} }, preview: null, sandbox: false, adapter: null };
  const listeners = new Set();
  const emit = () => listeners.forEach(f => { try { f(); } catch (e) { console.warn('membership listener', e); } });

  const toMs = v => v == null ? null : typeof v === 'number' ? v : typeof v === 'string' ? Date.parse(v) : v.toMillis ? v.toMillis() : v.seconds ? v.seconds * 1000 : null;
  function mergePlans(remote) {
    const out = {};
    for (const [k, v] of Object.entries(PLANS_DEFAULT)) out[k] = { ...v, ...(remote?.[k] || {}), price: { ...v.price, ...(remote?.[k]?.price || {}) }, limits: { ...v.limits, ...(remote?.[k]?.limits || {}) } };
    for (const [k, v] of Object.entries(remote || {})) if (!out[k] && v && typeof v === 'object') out[k] = { id: k, features: [], limits: {}, price: {}, ...v };
    return out;
  }

  /* 訂閱是否有效：trialing／active／gifted 在期限內；past_due 給 7 天寬限；canceled 用到期末；expired／free 無效 */
  function subActive(s, t = NOW()) {
    if (!s || !s.plan || !SUB_STATUS.includes(s.status)) return false;
    const end = toMs(s.endsAt);
    if (s.status === 'free' || s.status === 'expired') return false;
    if (s.status === 'past_due') return !end || t < end + PAST_DUE_GRACE_DAYS * 864e5;
    return !end || t < end;
  }
  const isLegacy = () => {
    const f = st.flags; if (!f.legacy_user_protection) return !!st.ent?.legacy;
    if (st.ent?.legacyRevoked) return false; // 只有管理員明確取消保護時才會是 false（會留異動紀錄）
    if (st.ent?.legacy) return true;
    const cut = toMs(f.legacy_cutoff); if (!cut) return true; // 還沒設定判定時間：所有人都是既有用戶
    return st.createdAt != null ? st.createdAt < cut : true; // 不知道註冊時間：當成既有用戶（寧可多給，不可少給）
  };
  const off = () => !st.flags.membership_enabled || st.flags.emergency_off;
  const previewing = () => !!st.preview && (st.isAdmin || st.sandbox);
  // 會不會真的鎖功能：總開關開、付費牆開、沒有緊急關閉；管理員預覽時只對預覽者生效
  const enforcing = () => previewing() ? true : !off() && !!st.flags.paywall_enabled && !st.flags.maintenance_mode;
  const quotaOn = () => previewing() ? true : !off() && !!st.flags.quota_enforcement_enabled && !st.flags.maintenance_mode;

  function planOf(side) {
    if (previewing() && st.preview[side]) return st.plans[st.preview[side]] || st.plans[FREE_PLAN[side]];
    const s = st.subs?.[side];
    if (subActive(s) && st.plans[s.plan]) return st.plans[s.plan];
    return st.plans[FREE_PLAN[side]];
  }
  const legacyNow = () => !previewing() || st.preview.legacy ? isLegacy() : false;

  /* 這個功能現在能不能用（給畫面判斷要不要顯示／鎖住）。任何錯誤 → 已存在的功能放行 */
  function can(id) {
    try {
      const f = FEAT[id]; if (!f) return true;
      if (f.status === 'future') return false; // 還沒做的功能不顯示為可用
      if (!enforcing()) return true;
      if (legacyNow()) return true; // 既有用戶：保留更新前所有已存在的功能
      if (planOf(f.side).features.includes(id)) return true;
      if (f.side === 'athlete' && st.coachPro && COACH_INHERIT.includes(id)) return true; // 付費教練帶來的協作功能
      return false;
    } catch (e) { console.warn('membership can', e); return FEAT[id]?.status !== 'future'; }
  }
  /* 額度上限（null＝不限）。沒開額度限制、既有用戶、出錯 → 不限 */
  function limit(key) {
    try {
      const L = LIMITS[key]; if (!L || !quotaOn()) return null;
      if (legacyNow()) return null;
      const side = FEAT[L.feature]?.side || 'athlete';
      if (side === 'athlete' && st.coachPro && COACH_INHERIT.includes(L.feature)) return null;
      const v = planOf(side).limits?.[key];
      return v == null ? null : +v;
    } catch (e) { console.warn('membership limit', e); return null; }
  }
  const used = key => { const L = LIMITS[key]; if (!L) return 0; if (st.usage.month !== ym()) st.usage = { month: ym(), counts: {} }; return st.usage.counts[L.feature] || 0; };
  /* 每月次數型的額度：還剩幾次（null＝不限） */
  function left(key) { const l = limit(key); return l == null ? null : Math.max(0, l - used(key)); }
  /* 用了一次功能：有開額度或統計才記；記錄只放功能代碼和日期，不放任何訓練內容 */
  function use(featureId) {
    try {
      if (!FEAT[featureId] && !EVENTS.includes(featureId)) return;
      if (st.usage.month !== ym()) st.usage = { month: ym(), counts: {} };
      st.usage.counts[featureId] = (st.usage.counts[featureId] || 0) + 1;
      if (!off() && (st.flags.quota_enforcement_enabled || st.flags.usage_tracking_enabled) && st.adapter?.track) st.adapter.track(featureId, { count: quotaOn(), event: !!st.flags.usage_tracking_enabled }).catch?.(e => console.warn('track', e));
    } catch (e) { console.warn('membership use', e); }
  }
  /* 每月 N 筆的功能（例如逐組間歇分析）：同一筆重複看不重複扣；用完回 false。沒開額度限制 → 跟 can() 一樣 */
  function useOnce(featureId, key) {
    try {
      if (!quotaOn() || !key) return can(featureId);
      if (!can(featureId)) return false;
      const L = Object.keys(LIMITS).find(k => LIMITS[k].feature === featureId), mk = 'trilog.mbSeen.' + ym();
      let seen = []; try { seen = JSON.parse(localStorage.getItem(mk) || '[]'); } catch {}
      if (seen.includes(key)) return true;
      const lf = L ? left(L) : null; if (lf === 0) return false;
      seen.push(key); try { localStorage.setItem(mk, JSON.stringify(seen.slice(-500))); } catch {}
      use(featureId); return true;
    } catch (e) { console.warn('membership useOnce', e); return true; }
  }
  /* 教練能不能再加學生：只擋「新增」，已經有的學生永遠不會被移除 */
  function canAddStudent(current) {
    try {
      if (!quotaOn()) return { ok: true, cap: null };
      if (legacyNow()) return { ok: true, cap: null, legacy: true };
      const cap = limit('students'); return { ok: cap == null || current < cap, cap };
    } catch { return { ok: true, cap: null }; }
  }
  /* 畫面用：被鎖的功能顯示什麼（只有付費牆開啟時才會用到） */
  function lockHtml(id, opt = {}) {
    const f = FEAT[id], en = window.LANG === 'en', name = f ? (en ? f.en : f.zh) : id;
    const btn = st.flags.upgrade_prompt_enabled || previewing() ? `<button class="btn" data-member-open="${opt.side || f?.side || 'athlete'}">${en ? 'See plans' : '看會員方案'}</button>` : '';
    return `<div class="card mb-lock"><div class="mb-lock-h"><span class="mb-pro">PRO</span><b>${name}</b></div><p class="small muted" style="margin:6px 0 10px;line-height:1.6">${en ? 'This is part of the PRO plan.' : '這是 PRO 方案的功能。'}${opt.note ? ' ' + opt.note : ''}</p>${btn}</div>`;
  }

  /* ---------- 優惠碼：只算價格，不收錢 ---------- */
  function promoPrice(promo, planId, cycle, t = NOW()) {
    const plan = st.plans[planId]; if (!plan) return { ok: false, why: 'no_plan' };
    const base = +plan.price?.[cycle] || 0;
    if (!promo) return { ok: true, price: base, base, freeDays: 0 };
    const s = toMs(promo.startsAt), e = toMs(promo.endsAt);
    if (promo.active === false) return { ok: false, why: 'inactive' };
    if (s && t < s) return { ok: false, why: 'not_started' };
    if (e && t > e) return { ok: false, why: 'expired' };
    if (promo.maxUses != null && (promo.used || 0) >= promo.maxUses) return { ok: false, why: 'used_up' };
    if (promo.plans?.length && !promo.plans.includes(planId)) return { ok: false, why: 'wrong_plan' };
    if (promo.cycles?.length && !promo.cycles.includes(cycle)) return { ok: false, why: 'wrong_cycle' };
    let price = base, freeDays = 0;
    if (promo.kind === 'percent') price = Math.round(base * (1 - Math.min(100, Math.max(0, +promo.value || 0)) / 100));
    else if (promo.kind === 'fixed') price = Math.max(0, base - (+promo.value || 0));
    else if (promo.kind === 'free_days') freeDays = Math.max(0, +promo.value || 0);
    return { ok: true, price, base, freeDays };
  }

  /* ---------- 付款服務抽象層：本次只有「測試模擬」能用，真的金流全部未設定 ---------- */
  const notConfigured = name => ({ name, configured: false, async checkout() { throw Object.assign(new Error(`${name} 尚未設定（本次不串接正式扣款）`), { code: 'not_configured' }); }, async cancel() { throw Object.assign(new Error(`${name} 尚未設定`), { code: 'not_configured' }); } });
  const PAY = {
    providers: {
      mock: {
        name: '測試模擬（不會扣款）', configured: true, test: true,
        // 只在測試環境或管理員預覽可以用：產生一筆標示 test 的模擬訂閱，不經過任何金流
        async checkout({ planId, cycle = 'month', promo = null, now = NOW(), fail = false }) {
          if (!st.sandbox) throw Object.assign(new Error('測試付款只在測試環境開放'), { code: 'not_allowed' }); // 正式網站（管理員也一樣）不產生任何訂閱紀錄；管理員用「預覽」看效果
          if (fail) throw Object.assign(new Error('模擬付款失敗'), { code: 'declined' });
          const plan = st.plans[planId]; if (!plan || plan.enabled === false) throw Object.assign(new Error('方案不存在或未啟用'), { code: 'no_plan' });
          const pr = promoPrice(promo, planId, cycle, now); if (!pr.ok) throw Object.assign(new Error('優惠碼不能用：' + pr.why), { code: 'promo_' + pr.why });
          const days = (cycle === 'year' ? 365 : 30) + (pr.freeDays || 0), trial = plan.trialDays > 0;
          return { plan: planId, side: plan.side, status: trial ? 'trialing' : 'active', cycle, startedAt: now, endsAt: now + (trial ? plan.trialDays : days) * 864e5, provider: 'mock', test: true, amount: trial ? 0 : pr.price, currency: plan.currency || 'TWD', promo: promo?.code || null };
        },
        async cancel(sub) { return { ...sub, status: 'canceled', canceledAt: NOW() }; }, // 用到期末才結束
      },
      tw_gateway: notConfigured('台灣第三方金流'),
      apple_iap: notConfigured('Apple In-App Purchase'),
      google_play: notConfigured('Google Play Billing'),
    },
    provider() { return st.flags.billing_enabled && !off() ? this.providers[st.flags.payment_provider] || this.providers.tw_gateway : this.providers.mock; },
  };

  /* ---------- 讀取：account.js 給 adapter（Firestore），測試環境給假資料庫；都失敗就維持預設 ---------- */
  async function load(adapter, user, opt = {}) {
    st.adapter = adapter; st.uid = user?.uid || null; st.sandbox = !!opt.sandbox;
    st.createdAt = toMs(user?.metadata?.creationTime) ?? null;
    const T = (p, ms = 4000) => Promise.race([p, new Promise((_, r) => setTimeout(() => r(new Error('timeout')), ms))]);
    const safe = async (fn, d) => { try { return await T(fn()); } catch (e) { if (e?.code !== 'permission-denied') console.info('membership:', e?.message || e); return d; } };
    const flags = await safe(() => adapter.flags(), null);
    st.flags = { ...FLAGS_DEFAULT, ...(flags || {}) };
    st.failed = flags === null && !opt.sandbox;
    // 總開關關閉、又不是管理員／測試環境：其他資料不用讀（正式環境現在就是這樣，不多花任何讀取）
    st.isAdmin = await safe(() => adapter.isAdmin(), false);
    if (off() && !st.isAdmin && !st.sandbox) { st.loaded = true; emit(); return st; }
    const [plans, ent, subs, coachPro, usage] = await Promise.all([safe(() => adapter.plans(), null), safe(() => adapter.entitlements(), null), safe(() => adapter.subscriptions(), null), safe(() => adapter.coachPro(), false), safe(() => adapter.usage(), null)]);
    st.plans = mergePlans(plans); st.ent = ent; st.subs = subs || {}; st.coachPro = !!coachPro;
    if (usage?.month === ym()) st.usage = { month: usage.month, counts: { ...(usage.counts || {}) } };
    try { const p = JSON.parse(sessionStorage.getItem('trilog.mbPreview') || 'null'); st.preview = p && (st.isAdmin || st.sandbox) ? p : null; } catch { st.preview = null; }
    st.loaded = true; emit(); return st;
  }
  function setPreview(p) { // 管理員／測試環境：用某個方案的身分預覽限制效果（只影響這個分頁）
    if (!(st.isAdmin || st.sandbox)) return false;
    st.preview = p || null;
    try { p ? sessionStorage.setItem('trilog.mbPreview', JSON.stringify(p)) : sessionStorage.removeItem('trilog.mbPreview'); } catch {}
    emit(); return true;
  }
  const visible = () => !st.flags.maintenance_mode && (st.sandbox || st.isAdmin || (!off() && (st.flags.billing_enabled || st.flags.paywall_enabled || st.flags.upgrade_prompt_enabled)));

  window.TL_MEMBER = {
    FLAGS_DEFAULT, FEATURES, FEAT, EVENTS, LIMITS, PLANS_DEFAULT, COACH_INHERIT, SUB_STATUS, FREE_PLAN, PAY,
    can, limit, left, used, use, useOnce, canAddStudent, lockHtml, promoPrice, subActive, mergePlans, load, setPreview,
    plan: side => planOf(side), legacy: () => legacyNow(), enforcing, quotaOn, visible, off,
    state: () => st, on: f => (listeners.add(f), () => listeners.delete(f)), ym,
  };
})();
