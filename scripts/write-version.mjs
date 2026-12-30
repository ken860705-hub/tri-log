// Vercel 部署時執行：把這次部署的 Commit 短碼、時間寫進 version.json，設定頁最下方會顯示
import { writeFileSync, readFileSync } from 'node:fs';
const ver = (readFileSync('core.js', 'utf8').match(/APP_VERSION = '([^']+)'/) || [])[1] || '';
const sha = process.env.VERCEL_GIT_COMMIT_SHA || '';
writeFileSync('version.json', JSON.stringify({ version: ver, commit: sha.slice(0, 7), branch: process.env.VERCEL_GIT_COMMIT_REF || '', env: process.env.VERCEL_ENV || '', builtAt: new Date().toISOString() }) + '\n');
console.log('version.json', ver, sha.slice(0, 7));
// 正式環境（VERCEL_ENV=production）不放隔離測試環境 /sandbox；預覽網址照常保留，方便驗收
if (process.env.VERCEL_ENV === 'production') {
  try { (await import('node:fs')).rmSync('sandbox', { recursive: true, force: true }); console.log('production：已移除 /sandbox'); } catch (e) { console.warn('移除 /sandbox 失敗（不影響部署）', e.message); }
}
