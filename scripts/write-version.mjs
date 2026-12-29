// Vercel 部署時執行：把這次部署的 Commit 短碼、時間寫進 version.json，設定頁最下方會顯示
import { writeFileSync, readFileSync } from 'node:fs';
const ver = (readFileSync('core.js', 'utf8').match(/APP_VERSION = '([^']+)'/) || [])[1] || '';
const sha = process.env.VERCEL_GIT_COMMIT_SHA || '';
writeFileSync('version.json', JSON.stringify({ version: ver, commit: sha.slice(0, 7), branch: process.env.VERCEL_GIT_COMMIT_REF || '', env: process.env.VERCEL_ENV || '', builtAt: new Date().toISOString() }) + '\n');
console.log('version.json', ver, sha.slice(0, 7));
