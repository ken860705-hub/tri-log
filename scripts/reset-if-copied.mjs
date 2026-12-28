// 別人用這份網站（Use this template 或複製）時，清掉原本主人的訓練數據和課表
import { readFile, writeFile } from 'node:fs/promises';
const F = n => new URL(`../data/${n}.json`, import.meta.url);
const repo = process.env.GITHUB_REPOSITORY;
let meta = {};
try { meta = JSON.parse(await readFile(F('meta'), 'utf8')); } catch {}
if (!repo) process.exit(0);
if (meta.repo && meta.repo !== repo) {
  const old = meta.repo;
  for (const n of ['activities', 'wellness', 'plan', 'baselines']) await writeFile(F(n), '[]');
  await writeFile(F('analysis'), '{}');
  await writeFile(F('feel'), '{}');
  meta = { repo };
  await writeFile(F('meta'), JSON.stringify(meta, null, 2));
  console.log(`這是從 ${old} 複製來的，已清空舊數據。`);
} else if (!meta.repo) {
  meta.repo = repo;
  await writeFile(F('meta'), JSON.stringify(meta, null, 2));
}
