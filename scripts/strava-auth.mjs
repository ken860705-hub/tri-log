// 第一次授權用：把 Strava 給的「code」換成長期使用的 refresh token
// 由「Strava 授權」工作流程執行，結果直接寫進 GitHub Secrets，不會顯示出來。
import { appendFile } from 'node:fs/promises';

const { STRAVA_CLIENT_ID, STRAVA_CLIENT_SECRET, CODE } = process.env;
let code = (CODE || '').trim();
// 可以貼整個網址，程式會自己找出 code
const m = code.match(/[?&]code=([^&]+)/);
if (m) code = m[1];
if (!code) { console.error('沒有收到 code'); process.exit(1); }

const res = await fetch('https://www.strava.com/oauth/token', {
  method: 'POST',
  headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
  body: new URLSearchParams({ client_id: STRAVA_CLIENT_ID, client_secret: STRAVA_CLIENT_SECRET, code, grant_type: 'authorization_code' }),
});
const j = await res.json();
if (!res.ok || !j.refresh_token) {
  console.error('授權失敗，code 可能已過期（只能用一次、幾分鐘內有效），請重新取得。', res.status, j.message || '');
  process.exit(1);
}
console.log(`::add-mask::${j.refresh_token}`);
await appendFile(process.env.GITHUB_OUTPUT, `refresh_token=${j.refresh_token}\n`);
const scope = new URL('http://x/?' + (CODE.split('?')[1] || '')).searchParams.get('scope');
if (scope && !scope.includes('activity:read_all')) console.log('提醒：授權時沒有勾選「查看所有活動」，私人活動會抓不到。');
console.log(`授權成功：${j.athlete?.firstname || ''} ${j.athlete?.lastname || ''}`);
