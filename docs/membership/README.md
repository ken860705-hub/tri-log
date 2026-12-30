# trilog 會員系統：預覽與驗收報告

分支 `membership-system`（commit 0db2dc2），版本 2026.12.30-m1。**正式網站沒有任何變動**：main 還是 51a92cb（2026.12.30-r5），沒有執行正式資料庫 Migration，也沒有部署新的安全規則。

## 先講結論

- 會員系統的程式、管理後台、會員方案頁都做好了，放在獨立分支和隔離的測試環境。
- 所有開關預設全部關閉。合併上線後，使用者看到的畫面和現在完全一樣（已實測）。
- 現有使用者一律受「既有用戶保護」：原本能用的功能全部保留，不設到期日，也不需要建立任何假的付款或訂閱紀錄。
- 測試環境用的是假帳號和瀏覽器裡的假資料庫，碰不到任何真實會員。
- 有一件事還沒驗證：新的 Firestore 安全規則草案，沒辦法在真正的規則引擎上跑。這裡下載不到 Firebase 模擬器，正式上線前一定要先測。

## 1. 修改的檔案清單

**新增**

- `membership.js`：方案、功能清單、權限判斷、功能開關、額度、優惠碼計算、付款抽象層
- `membership-ui.js`：會員方案頁（中英文）
- `admin/index.html`、`admin/admin.js`、`admin/admin.css`：管理後台
- `sandbox/index.html`、`sandbox/admin.html`：測試環境的 App 和後台
- `sandbox/seed.js`：測試帳號、示範資料、Garmin 假回應、測試列
- `sandbox/demo-data.js`：示範數據，不是任何真實使用者
- `sandbox/sandbox.css`
- `sandbox/stub/firebase-app.js`、`sandbox/stub/firebase-auth.js`、`sandbox/stub/firebase-firestore.js`：假的 Firebase，內含模擬的權限檢查
- `scripts/membership/migrate.mjs`：資料庫初始化。只新增、可重複執行、預設只預演，本次沒有執行
- `docs/membership/firestore.rules.draft`：安全規則草案，未部署
- `tests/membership/unit.mjs`、`harness.py`、`regression.py`、`flows.py`、`prod_like.py`：測試

**修改**（開關關閉時都不改變任何行為）

| 檔案 | 改了什麼 |
|---|---|
| `account.js` | 登入、雲端資料讀完後，在背景讀會員設定（讀不到就照原本流程）；教練加學生時檢查人數上限（只擋新增）；功能使用統計（預設關閉）；測試環境專用的模擬訂閱儲存 |
| `app.js` | 接入點：賽事數量、訓練趨勢範圍、CTL/ATL/TSB 歷史曲線、逐組比對、統計事件 |
| `pro.js` | 接入點：功率曲線、心率解耦、跑步／游泳效率、訓練趨勢比較、負荷與恢復、騎跑轉換、能力追蹤 |
| `tp.js` | 接入點：月曆的預估 TSS |
| `plan-import.js` | 接入點：LINE 匯入每月次數 |
| `extras.js` | 設定頁的「會員方案」「管理員」區塊（只有測試環境或管理員看得到） |
| `style.css` | 會員畫面樣式 |
| `beta/index.html` | 載入兩支新程式、更新快取版本 |
| `core.js` | 版本號 |
| `i18n-en.js`、`scripts/i18n/en.tsv` | 英文 |
| `.vercelignore` | 文件和測試不上網站 |

**沒有改的**

- `firestore.rules`（正式規則）
- 分析公式（`core.js` 的 IF／TSS、`analyze-fit.mjs`）
- Garmin 轉送站 `cloudflare-worker.js`
- 登入流程、公開首頁

## 2. 新增資料表與欄位（Firestore 集合）

全部是新的集合，既有的 `users`、`links`、`invites` 一個欄位都沒動，也不重新產生使用者 ID。

| 集合（對應需求名稱） | 欄位 | 誰可以寫 |
|---|---|---|
| `meta/flags`（feature_flags） | membership_enabled、billing_enabled、paywall_enabled、quota_enforcement_enabled、upgrade_prompt_enabled、trial_countdown_enabled、legacy_user_protection、maintenance_mode、usage_tracking_enabled、emergency_off、legacy_cutoff、payment_provider、updatedAt、updatedBy | 管理員 |
| `meta/plans`（membership_plans＋plan_features） | plans.{方案}：name、zh、price.month／year、trialDays、enabled、limits.{上限}、features[] | 管理員 |
| `admins/{uid}` | note | 只能在 Firebase 主控台手動加 |
| `members/{uid}` | name、email、createdAt、firstSeenAt、lastSeenAt、roles.athlete／coach、garminLinked、source、studentCount | 本人（只限這些欄位）、管理員 |
| `subscriptions/{uid}`（user_subscriptions） | athlete／coach：plan、status、cycle、startedAt、endsAt、provider、test、amount、currency、promo、canceledAt、grantedBy | 管理員、之後的金流後端 |
| `subscriptions/{uid}/history/{id}`（subscription_history） | side、plan、status、amount、provider、test、note、by、at | 管理員、金流後端 |
| `entitlements/{uid}`（user_entitlements、既有用戶保護） | legacy、legacyRevoked、by、at | 管理員 |
| `memberPub/{uid}` | coachPro（給學生判斷「我的教練是不是付費」） | 管理員、金流後端 |
| `usage/{uid}`（usage_counters） | m.{年月}.{功能代碼}＝次數 | 本人 |
| `events/{id}`（usage_events） | u、f、d、t（只有使用者 ID、功能代碼、日期、時間） | 本人，只能新增 |
| `promos/{代碼}`（promotional_codes） | kind、value、plans[]、cycles[]、startsAt、endsAt、maxUses、used、active、coachRef、note | 管理員 |
| `audit/{id}`（admin_audit_logs） | by、byName、action、target、summary、before、after、at | 管理員，只能新增，不能改不能刪 |
| promoRedemptions（預留） | 之後由金流後端寫 | — |

訂閱狀態：free、trialing、active、past_due（寬限 7 天）、canceled（用到期末）、expired、gifted。

## 3. 會員功能權限矩陣

「現況」是盤點網站後的結果：已有＝現在就能用；基本版＝有一部分；未來＝網站還沒有，只建識別碼，不會顯示為可用，也沒有新增任何分析演算法。

### 選手

| 功能 | 現況 | ATHLETE FREE | ATHLETE PRO | 識別碼 |
|---|---|---|---|---|
| Google 登入 | 已有 | ✓ | ✓ | `google_login` |
| Garmin 自動同步 | 已有 | ✓ | ✓ | `garmin_sync` |
| FIT 檔案匯入 | 已有 | ✓ | ✓ | `fit_import` |
| 完整個人歷史訓練紀錄 | 已有 | ✓ | ✓ | `history_full` |
| 游泳、自行車、跑步及其他運動紀錄 | 已有 | ✓ | ✓ | `multi_sport` |
| 基礎訓練圖表 | 已有 | ✓ | ✓ | `charts_basic` |
| 基礎分圈數據 | 已有 | ✓ | ✓ | `laps_basic` |
| 平均心率、功率、配速 | 已有 | ✓ | ✓ | `metrics_basic` |
| NP、TSS、IF 基礎數值 | 已有 | ✓ | ✓ | `load_basic` |
| 基礎 SWOLF 與划頻 | 已有 | ✓ | ✓ | `swim_basic` |
| 心率及功率區間 | 已有 | ✓ | ✓ | `zones` |
| RPE 與訓練心得 | 已有 | ✓ | ✓ | `rpe_notes` |
| 基礎週報 | 已有 | ✓ | ✓ | `weekly_report` |
| 週課表與月課表 | 已有 | ✓ | ✓ | `calendar` |
| 手動新增課表 | 已有 | ✓ | ✓ | `plan_manual` |
| 複製課表 | 未來（只預留） | ✓ | ✓ | `plan_copy` |
| 接受教練課表 | 已有 | ✓ | ✓ | `coach_plans` |
| 課表完成率 | 已有 | ✓ | ✓ | `plan_completion` |
| 預計與實際時間比對 | 已有 | ✓ | ✓ | `plan_time_compare` |
| LINE 文字課表匯入 | 已有 | 5 次／月 | 不限 | `line_import` |
| 自訂課表模板 | 未來（只預留） | 5 組 | 不限 | `custom_templates` |
| 進階間歇分析 | 已有 | 3 次／月 | 不限 | `interval_analysis` |
| 訓練趨勢 | 已有 | 28 天 | 不限 | `trend_view` |
| 恢復趨勢 | 已有 | 7 天 | 不限 | `recovery_trend` |
| CTL、ATL、TSB 當日數值 | 已有 | ✓ | ✓ | `pmc_today` |
| 目標賽事管理 | 已有 | 1 場 | 不限 | `races` |
| 個人原始資料匯出 | 未來（只預留） | ✓ | ✓ | `data_export` |
| 完整歷史分析趨勢 | 已有 | — | ✓ | `history_trends` |
| 逐組課表達成率 | 已有 | — | ✓ | `set_compliance` |
| 功率持續時間曲線 | 已有 | — | ✓ | `power_curve` |
| 心率漂移分析 | 已有 | — | ✓ | `hr_drift` |
| 跑步效率分析 | 已有 | — | ✓ | `run_efficiency` |
| 游泳效率進階分析 | 已有 | — | ✓ | `swim_efficiency` |
| 騎跑轉換分析 | 已有 | — | ✓ | `brick` |
| 不同時期訓練比較 | 已有 | — | ✓ | `period_compare` |
| FTP、CSS 及閾值變化追蹤 | 已有 | — | ✓ | `threshold_tracking` |
| 完整 CTL、ATL、TSB 歷史曲線 | 已有 | — | ✓ | `pmc_history` |
| 個人恢復基準趨勢 | 已有 | — | ✓ | `recovery_baseline` |
| 恢復與訓練負荷交叉分析 | 已有 | — | ✓ | `recovery_load` |
| 預估 TSS | 已有 | — | ✓ | `estimated_tss` |
| 整週課表複製 | 未來（只預留） | — | ✓ | `week_copy` |
| 多週週期化訓練 | 未來（只預留） | — | ✓ | `periodization` |
| 多場目標賽事管理 | 已有 | — | ✓ | `multi_race` |
| 完整月報 | 已有 | — | ✓ | `report_monthly` |
| 年度報告 | 未來（只預留） | — | ✓ | `report_annual` |
| PDF 報告匯出 | 未來（只預留） | — | ✓ | `pdf_export` |
| 進階附件雲端容量 | 未來（只預留） | — | ✓ | `attachments_plus` |
| 補給策略規劃 | 已有 | — | — | `fueling_plan` |
| 未來訓練負荷預測 | 已有 | — | — | `load_forecast` |
| 賽事成績模擬 | 未來（只預留） | — | — | `race_simulation` |
| AI 訓練分析 | 未來（只預留） | — | — | `ai_analysis` |

### 教練

| 功能 | 現況 | COACH FREE | COACH PRO | 識別碼 |
|---|---|---|---|---|
| 管理學生 | 已有 | 3 人 | 25 人 | `coach_students` |
| 學生邀請連結 | 已有 | ✓ | ✓ | `coach_invite` |
| 查看授權的學生訓練紀錄 | 已有 | ✓ | ✓ | `coach_view_records` |
| 查看授權的恢復數據 | 已有 | ✓ | ✓ | `coach_view_recovery` |
| 個別學生安排課表 | 已有 | ✓ | ✓ | `coach_plan_student` |
| RPE 與訓練回饋 | 已有 | ✓ | ✓ | `coach_feedback` |
| 課表完成率 | 已有 | ✓ | ✓ | `coach_completion` |
| 自訂課表模板 | 未來（只預留） | ✓ | ✓ | `coach_templates` |
| 整週課表複製 | 未來（只預留） | — | ✓ | `coach_week_copy` |
| 批次派發課表 | 未來（只預留） | — | ✓ | `coach_batch` |
| 學生分類與群組管理 | 未來（只預留） | — | ✓ | `coach_groups` |
| 全體學生狀態總覽 | 基本版 | — | ✓ | `coach_overview` |
| 學生進階訓練分析 | 已有 | — | ✓ | `coach_student_analysis` |
| 自動整理學生週報 | 未來（只預留） | — | ✓ | `coach_weekly_reports` |
| 訓練異常與疲勞提醒 | 基本版 | — | ✓ | `coach_alerts` |
| 依學生個人 FTP 換算功率 | 已有 | — | ✓ | `coach_ftp_power` |
| 依 CSS 換算游泳配速 | 已有 | — | ✓ | `coach_css_pace` |
| 依個人閾值換算跑步配速 | 已有 | — | ✓ | `coach_threshold_pace` |
| 多週週期化課表 | 未來（只預留） | — | ✓ | `coach_periodization` |
| PDF 學生報告 | 未來（只預留） | — | ✓ | `coach_pdf` |
| 自訂教練 Logo | 未來（只預留） | — | ✓ | `coach_logo` |

付費教練帶給免費學生（只限執行教練課表需要的）：逐組課表達成率、進階間歇分析、預估 TSS。

**和需求不一樣、要你決定的地方**

- 「補給策略規劃」和「未來訓練負荷預測」，需求寫的是未來功能，但網站現在已經有了（補給計畫、體能到比賽日的推估），所以登記為「已有」，放在 PRO。
- 「自訂課表模板」現在不存在，只有內建模板，內建模板不受限制。
- 「複製課表」「整週複製」「資料匯出」「PDF」「年度報告」都還沒有，只預留。

## 4. 既有會員保護機制

- **怎麼判定既有用戶**：Google 帳號的註冊時間早於後台設定的「既有用戶判定時間」（`legacy_cutoff`），就是既有用戶。不用寫任何資料，也不用批次改正式資料。
  - 判定時間還沒設定：所有人都是既有用戶。
  - 讀不到註冊時間：也當成既有用戶，寧可多給，不可少給。
- **保留什麼**：會員系統推出前就有的所有功能（「已有」「基本版」），額度全部不限。既有教練的學生人數也不限，已經有的學生永遠不會被移除。
- **和付費訂閱分開**：保護狀態不是訂閱，不會產生任何付款或訂閱紀錄，也沒有到期日。
- **只有管理員能改**：後台可以「設為／取消既有用戶保護」，每一次都會留下異動紀錄。
- **出錯時照舊**：會員資料不存在、讀不到、逾時、程式出錯，已存在的功能都照常放行。
- **安全檢查不放鬆**：誰能讀誰的資料，一樣只由 Firestore 規則決定。會員服務壞掉不會讓任何人多看到別人的資料（測試 J、N）。
- **範圍**：網頁版、加到主畫面的 PWA、Android App（TWA 開的也是同一個網站）都用同一套判斷。

## 5. 測試環境預覽網址

https://tri-log-git-membership-system-ken860705-hubs-projects.vercel.app/sandbox/

- 下方的綠色列可以切換測試帳號、模擬「會員服務離線」、重設測試資料。
- 資料只存在你自己這台裝置的瀏覽器裡。
- 這個頁面在正式網址 tri.kangyuzt.com 會拒絕執行。

## 6. 管理後台預覽入口

https://tri-log-git-membership-system-ken860705-hubs-projects.vercel.app/sandbox/admin.html

先在綠色列選「管理員（測試）」，就能進入營運總覽、會員管理、方案管理、優惠碼與合作、功能使用分析、功能開關、異動紀錄。用其他帳號進去，會看到「沒有權限」。

正式版的 `/admin/` 已經寫好，但要等安全規則上線、而且你的帳號加進 `admins` 之後才能用。

## 7. 免費選手測試方式

- 綠色列選「林小華」：新註冊的免費選手，教練是 PRO。
  - 分析頁的「騎跑轉換」「能力」、功率曲線、心率解耦會顯示 PRO 說明。
  - 訓練趨勢只有近 4 週。
  - 逐組比對因為教練是 PRO，可以看。
- 綠色列選「新朋友」：全新帳號。
  - 會先問練哪些運動，再到連結手錶的畫面。
  - 設定 → 會員方案，可以看到 LINE 匯入 0/5、賽事 0/1 等額度。
- 綠色列選「張教練」：免費選手、教練是免費的。逐組比對每月 3 筆，第 4 筆會顯示 PRO 說明。

## 8. PRO 選手測試方式

- 綠色列選「陳小安」：PRO 選手，所有功能沒有鎖。
  - 設定 → 會員方案，可以看到下次續訂日。
  - 可以按「取消訂閱（用到期末）」再「恢復續訂」。
- 綠色列選「周到期」：PRO 已到期，回到免費方案，資料全部還在。
  - 打開會員方案，輸入優惠碼 TRI2027（8 折），切年繳，按升級。
  - 會產生一筆「測試訂閱」，不會扣款，PRO 功能立刻打開。

## 9. 免費教練測試方式

- 綠色列選「張教練」：免費教練，3 位學生，已經到上限。
  - 學生分頁 3 位都在。
  - 用新的邀請連結加第 4 位會被擋下，原本 3 位不受影響（測試 L 有自動測）。
- 綠色列選「吳老教練」：既有教練，有 5 位學生，超過免費上限，全部保留、不受上限限制。

## 10. PRO 教練測試方式

- 綠色列選「李教練」：PRO 教練（年繳），4 位學生，上限 25 人。
  - 他的學生「林小華」雖然是免費方案，也能用逐組比對、預估 TSS。
  - 其他 PRO 功能沒有跟著打開。
- 綠色列選「黃雙雙」：雙身份，選手 PRO＋教練 FREE。
  - 切到學生視角再切回自己，兩邊的方案和資料都不受影響。

## 11. 回歸測試實際結果

每一項都實際執行過，沒有跑的沒有列成通過。執行環境：這裡的 Chrome（手機尺寸 390 寬），測試環境的假資料庫。

| 測試 | 結果 |
|---|---|
| 權限邏輯單元測試（開關、既有用戶、7 種訂閱狀態、教練連動、緊急關閉、優惠碼、付款抽象層） | 51／51 通過 |
| A–O 回歸測試（測試環境，付費牆與額度限制開啟） | 80／80 通過 |
| 後台與方案頁實際操作（贈送 PRO、改價格、建優惠碼、測試升級、緊急關閉） | 15／15 通過 |
| 正式環境情況（開關全關）：所有分頁、分析沒有任何鎖，設定沒有會員區塊，沒有寫任何新集合 | 10／10 通過 |
| 原有測試：nav | 27 項通過 |
| 原有測試：nav2 | 39 項通過 |
| 原有測試：more | 40 項通過 |
| 原有測試：cv | 24 項通過 |
| 原有測試：full | 42 項通過（含新使用者完整流程） |
| 原有測試：選運動項目 | 通過 |
| 真的 Vercel 預覽網址 | 已打開，版本 m1、既有用戶判定正確 |

A–O 各項：

| 項目 | 結果 | 重點 |
|---|---|---|
| A 更新前已有帳號 | 10／10 | 付費牆開著也全部可用、額度不限、紀錄筆數不變 |
| B 正在操作中 | 4／4 | 管理員中途改開關，正在編輯的視窗和還沒存的文字都在 |
| C 已連結 Garmin | 4／4 | 授權資料沒被改，仍顯示已連結 |
| D 有歷史資料 | 4／4 | 每一筆紀錄（ID、時間、長度）和課表完全沒變 |
| E 有教練的選手 | 5／5 | 付費教練帶來的協作功能有、其他 PRO 沒有 |
| F 多名學生的教練 | 3／3 | 4 位都在 |
| G 雙身份 | 4／4 | 兩種方案分開，切換身份資料不消失 |
| H 新註冊 | 6／6 | 先選運動項目、免費方案、限制有效 |
| I 舊快取／PWA | 4／4 | 網站沒有 Service Worker；會員程式沒載入時一切照常 |
| J 會員服務連不上 | 4／4 | 全部放行，別人的資料一樣讀不到 |
| K 到期降級 | 5／5 | 回免費、資料全在、鎖住的地方顯示說明不是錯誤 |
| L 既有教練超過上限 | 5／5 | 5 位都在；免費教練第 4 位被擋、原本 3 位不受影響 |
| M 非管理員進後台 | 6／6 | 顯示沒有權限，直接讀寫也被拒絕 |
| N 存取別人的資料 | 13／13 | 讀別人的訓練、金鑰、訂閱，寫自己的訂閱、方案、管理員，全部被拒絕 |
| O 多個分頁同時操作 | 3／3 | 一個分頁取消續訂，另一個重新整理後看到 |

## 12. 尚未完成、尚未驗證

**還沒驗證**

- **安全規則草案沒有在真正的 Firestore 規則引擎上測過**（這裡下載不到模擬器）。M、N 兩項是測試環境裡模擬的權限檢查，正式上線前一定要用 Firebase 主控台的 Rules Playground 或模擬器測。
- 沒有在真的 iPhone Safari、Android App 上測。
- 「多裝置同時登入」只測了同一個瀏覽器的多個分頁，不是兩台不同的裝置。

**還沒做**

- 金流：只有測試模擬。台灣第三方金流、Apple、Google Play 都只有介面，沒有串接。
- 優惠碼的使用次數 `used` 不會自動累加，要等金流後端。
- 試用倒數畫面：只有開關，沒有畫面。
- 額度接入點還沒接的：恢復趨勢 7 天、自訂模板、附件容量（這兩個功能本身還不存在）。訓練趨勢 28 天只接了分析總覽，報告和能力頁還沒接。
- 逐組比對的「每月 3 筆」是記在這台裝置上，換手機會重算。
- 使用次數是瀏覽器自己寫的，懂技術的人可以竄改。網站是純前端，PRO 畫面上的鎖也可以被繞過。真正要收費時，額度和付費功能要搬到後端（例如 Cloud Functions）檢查。
- 會員基本資料（members）要等總開關打開後才會開始記錄，所以後台總覽現在看不到既有使用者。要嘛先只開總開關、不開付費牆，讓大家打開網站時自動補上；要嘛用 Admin SDK 從登入名單補，本次沒做。
- 管理後台只有中文。會員方案頁是中英文。
- 正式版後台 `/admin/` 要等規則上線，並把你的帳號加進 `admins`。

## 13. 正式上線操作計畫

1. 你在預覽網址確認畫面和流程。
2. 備份 Firestore：
   ```
   gcloud firestore export gs://你的bucket/trilog-日期 --project=tri-log-app
   ```
3. 測規則：在 Firebase 主控台用 Rules Playground 測 `docs/membership/firestore.rules.draft`（至少要測 M、N 的每一項，再加教練讀學生、學生讀教練的 memberPub）。確認後再發布。草案只有新增，既有規則一行都沒改。
4. 在主控台手動建立 `admins/你的UID` 和 `meta/flags`（全部關閉）。也可以先預演 `scripts/membership/migrate.mjs`，確認後再加 `--apply --backup-done` 執行。
5. 把分支合併到 main，Vercel 會自動部署。建議合併時拿掉 `sandbox/`，或在 `.vercelignore` 加上 `/sandbox`；就算留著，它在正式網址也會拒絕執行。
6. 上線後確認：
   - 正式網站的 version.json；
   - 用自己的帳號走一次首頁、課表、分析、設定，畫面要和現在一樣；
   - 進 `/admin/` 確認後台可以用。
7. 之後真的要收費時，照這個順序來：
   1. 設定既有用戶判定時間（＝啟用那天）；
   2. 只打開總開關，收集會員基本資料；
   3. 更新隱私說明，再打開功能使用統計；
   4. 做金流後端；
   5. 用管理員預覽確認；
   6. 最後才打開付費牆和額度限制。

## 14. 緊急回滾計畫

| 情況 | 做法 |
|---|---|
| 會員限制出問題 | 後台按「緊急關閉所有會員限制」，或在 Firebase 主控台把 `meta/flags` 的 `emergency_off` 設成 true、`membership_enabled` 設成 false。使用者下次打開網站就回到原本的體驗，不用重新部署。 |
| 程式出問題 | Vercel 後台 → Deployments → 選上一版（51a92cb）→ Instant Rollback。或 `git revert` 合併的那個 commit 再推上 main。 |
| 安全規則出問題 | Firebase 主控台 → Firestore → 規則 → 歷史紀錄，還原上一版。 |
| 資料 | 既有資料本來就沒被改。新集合可以整個刪掉；真的有需要，用第 2 步的備份 `gcloud firestore import` 還原。 |

## 15. 對現有功能的影響評估

- **畫面**：開關全關時，所有分頁、分析、設定都和現在一樣（正式環境情況 10／10、原有測試全部通過）。
- **效能**：
  - 每次打開網站，在雲端資料讀完後，於背景多讀 2 份文件（`meta/flags`、`admins/自己`），不擋畫面。
  - 規則還沒上線前，這 2 次讀取會被拒絕，程式當成「全部關閉」處理。
  - 多載入 2 支程式，約 37 KB；後台程式只有進後台才載入。
- **資料**：開關關閉時不寫任何新集合（已測）。既有資料、教練與學生的關聯、邀請、Garmin 連線、登入 Session 都不受影響。
- **計算**：訓練分析公式沒有改。
- **風險**：
  - 規則草案沒在真正的規則引擎驗證過（見第 12 項）。
  - 純前端網站的付費限制可以被繞過，正式收費前要把關鍵檢查搬到後端。
