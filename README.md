# TRI LOG｜三鐵紀錄

只給自己用的三鐵備賽網站：教練課表、完成紀錄、Garmin 恢復數據、游騎跑分析、賽事倒數。

- **Garmin 官方個人 API**：每 2 小時自動同步訓練、睡眠、HRV、Body Battery、安靜心率（免費）
- **教練課表**：在網站上手動新增，存進這個 repo，手機和電腦都看得到
- 不存 GPS 路線，不會公開住家位置
- Strava 是選用功能（Strava API 要付費訂閱），不設定也能用

---

## 設定教學（大約 10 分鐘，只要做一次）

建議用電腦做。

### 步驟 1：放上 GitHub

1. 新增一個 repository，例如 `tri-log`。
2. 把這個資料夾的所有檔案放進去（或讓 Claude 幫你推上去）。
3. repo 的 **Settings → Pages**，Source 選 **GitHub Actions**。

> ⚠️ 免費帳號只有 **Public** repo 能開 GitHub Pages，任何人拿到網址都看得到你的訓練和睡眠數據（GitHub 上的檔案也看得到）。
> 想設成 Private，需要 GitHub Pro（每月約 4 美元）。

### 步驟 2：建立兩把金鑰

**GitHub 金鑰**（讓網站可以同步、存課表）

1. 打開 https://github.com/settings/personal-access-tokens/new
2. **Repository access** 選 **Only select repositories** → 選你的 repo。
3. **Repository permissions** 把這三項設成 **Read and write**：**Contents**、**Actions**、**Secrets**。
4. 到期時間選一年，產生後複製。

**Garmin 金鑰**

1. 用電腦登入 https://connect.garmin.com/app/settings/personalApiToken
2. 按 **Create Key**，同意條款，到期時間選 **一年**。
3. **金鑰只會顯示這一次**，馬上複製。

### 步驟 3：在網站上設定，按一下同步

1. 用手機打開你的網站（`https://你的帳號.github.io/repo名稱/`）。
2. 按 **開始設定**（或「目標」頁最下面的 **設定**）。
3. 填 repo 名稱，貼上兩把金鑰，按 **儲存並同步**。

Garmin 金鑰會加密存進 GitHub Secrets，網站和瀏覽器都不會留下；GitHub 金鑰只存在那支手機的瀏覽器裡。
第一次同步會抓 2026 年 6 月以來的資料，大約 1～2 分鐘，完成後畫面會自動更新。

之後每 2 小時自動同步一次。剛練完想馬上看，就按右上角 ↻ 或「目標」頁的 **🔄 立即同步 Garmin**。
換手機或用電腦時，要再按一次「設定」貼 GitHub 金鑰（Garmin 金鑰不用再貼）。

> 金鑰到期前 Garmin 和 GitHub 都會寄信提醒，到時候建新的，再到網站「設定」貼上就好。

### 步驟 4：加到手機主畫面

手機瀏覽器打開網站 → 分享 → **加入主畫面**。

---

## 新增教練課表

**課表 → ＋ 新增課表**：

- 標題、時間照教練寫的填，說明可以從 LINE 行事曆直接複製貼上
- 項目選主要的那一項；像「輕鬆跑或輕鬆游」，項目選跑步，再勾「游泳」，兩種都算完成
- 練完、手錶同步後，會自動對上紀錄，標成「✓ 完成」

## 修改能力基準與賽事

網站「目標」頁 → 修改數值。連上 GitHub 後會存進 `config.json`，所有裝置都一樣。
也可以直接改 `config.json`：網站名稱（`siteTitle`）、FTP、CSS、跑步閾值、最大心率、體重、賽事日期與目標。

---

## 給別人用（只要貼 Garmin 金鑰）

Garmin 不允許網頁直接連線，所以要先架一個免費的轉送站（Cloudflare Worker），只需要網站主人做一次：

1. 註冊 https://dash.cloudflare.com （免費）
2. 左邊選 **Workers & Pages** → **Create** → **Create Worker**（或 Start with Hello World）→ 取名 `tri-log-garmin` → **Deploy**
3. 按 **Edit code**，把 `cloudflare-worker.js` 的內容整份貼上，取代原本的程式 → **Deploy**
4. 複製 Worker 的網址（像 `https://tri-log-garmin.xxx.workers.dev`），填進 `config.json` 的 `proxyUrl`

之後把網站網址傳給朋友。他打開後按 **用我的 Garmin**，貼上自己的 Garmin 金鑰就能看到自己的數據：

- 他的金鑰、數據、課表都只存在他自己的瀏覽器，網站主人看不到
- 轉送站不記錄任何資料，而且只接受這個網站的請求、只允許讀取
- 換手機要重新貼一次金鑰

> 如果網站網址改了，記得改 `cloudflare-worker.js` 裡的 `ALLOWED_ORIGINS`。

## 給別人一份自己的網站（進階）

每個人要用**自己的一份**網站，因為 Garmin 金鑰和數據是個人的。

1. 把這份程式給對方：用乾淨的 zip，或在你的 repo **Settings → 勾選 Template repository**，對方按 **Use this template** 建自己的 repo。
2. 對方開好自己的 GitHub Pages，打開網站按 **開始設定**，貼上自己的 GitHub 和 Garmin 金鑰，按同步。
3. 對方第一次同步時，程式會發現是新的 repo，**自動清空你的訓練數據和課表**；在那之前，網站也不會顯示你的數據。
4. 對方到「目標」頁改成自己的 FTP、CSS、心率和賽事。

> 用 Template 分享時，你的 repo 必須是 Public，你的數據在 GitHub 上看得到。
> 不想公開的話，用乾淨的 zip 分享就好（裡面只有示範數據）。

---

## 選用功能

### Strava（需要 Strava 付費訂閱）

有 Garmin 就不需要。如果還是想接（例如 CT 訓練室的課表名稱和 TL），新增以下 Secrets，再到 Actions 跑一次「Strava 授權」：
`STRAVA_CLIENT_ID`、`STRAVA_CLIENT_SECRET`、`GH_PAT`（權限要有 Secrets 讀寫）。
授權網址：
`https://www.strava.com/oauth/authorize?client_id=你的ClientID&response_type=code&redirect_uri=http://localhost&approval_prompt=force&scope=read,activity:read_all`
同一趟訓練 Garmin 和 Strava 都有時，網站會自動合併成一筆。

### 從 Google 日曆讀課表

把課表放在一個 Google 日曆，複製它的「iCal 格式的私人網址」，存成 Secret `COACH_ICS_URL`。
網站上手動新增的課表不會被覆蓋。

---

## 出問題時

- **網站沒更新**：到 Actions 看「每日同步」有沒有紅色叉叉，點進去看錯誤。
- **Garmin 換 token 失敗**：金鑰過期或打錯，到網站「設定」重新貼一次 Garmin 金鑰。
- **按同步說沒有 Actions 權限**：GitHub 金鑰要有 Actions「Read and write」；用 Template 或 Fork 建的 repo，要先到 Actions 頁按啟用。
- **某個數字一直是「–」**：Actions 紀錄裡有 `[欄位]` 開頭的行，列出 Garmin 回傳的欄位名稱，把那幾行給 Claude 看就能修。

## 檔案說明

| 檔案 | 用途 |
|---|---|
| `index.html`、`style.css`、`app.js` | 網站本體 |
| `config.json` | 能力基準與賽事 |
| `data/activities.json` | 訓練紀錄（自動更新） |
| `data/wellness.json` | 睡眠、HRV、Body Battery、安靜心率（自動更新） |
| `data/plan.json` | 教練課表（網站上新增） |
| `scripts/sync-garmin.mjs` | Garmin 同步程式 |
| `.github/workflows/` | 自動同步與發佈 |
