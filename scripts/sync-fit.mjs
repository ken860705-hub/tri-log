// 下載每次訓練的原始 FIT 檔，算出分段、間歇、功率曲線等分析，存到 data/analysis.json
// 只存算好的數字，不存 GPS 座標或原始檔。
import { readFile, writeFile } from 'node:fs/promises';
import { analyze, ANALYSIS_V } from './analyze-fit.mjs';

const BASE = 'https://personal.connectapi.garmin.com', KEY = process.env.GARMIN_API_KEY;
const MAX = Number(process.env.FIT_MAX || 100);
const F = n => new URL(`../data/${n}.json`, import.meta.url);
if (!KEY) { console.log('尚未設定 GARMIN_API_KEY，略過 FIT 分析。'); process.exit(0); }
const sleep = ms => new Promise(r => setTimeout(r, ms));

let token = '';
async function getToken() {
  for (let i = 0; i < 4; i++) {
    const r = await fetch(BASE + '/personalapitoken-service/personal-api/personal-api-key/token', { method: 'POST', headers: { Authorization: `ApiKey ${KEY}` } });
    const t = (await r.text()).trim();
    if (r.ok && !t.startsWith('<')) { token = (t.startsWith('{') ? (JSON.parse(t).access_token || '') : t).replace(/^"|"$/g, ''); return; }
    if (r.status === 401 || r.status === 403) throw new Error('Garmin 金鑰無效或過期');
    await sleep(15000);
  }
  throw new Error('Garmin 暫時連不上，下次再試');
}
async function fit(id) {
  for (let i = 0; i < 3; i++) {
    const r = await fetch(`${BASE}/download-service/files/activity/${id}`, { headers: { Authorization: `Bearer ${token}` } });
    if (r.status === 401 && i === 0) { await getToken(); continue; }
    if (r.status === 429) throw Object.assign(new Error('rate'), { stop: true });
    if (r.status >= 500) { await sleep(5000); continue; }
    if (!r.ok) return null;
    return new Uint8Array(await r.arrayBuffer());
  }
  return null;
}
const clean = o => Array.isArray(o) ? o.map(clean) : o && typeof o === 'object' ? Object.fromEntries(Object.entries(o).filter(([, v]) => v != null).map(([k, v]) => [k, clean(v)])) : o;

const acts = JSON.parse(await readFile(F('activities'), 'utf8')).filter(a => !a.sample);
let out = {}; try { out = JSON.parse(await readFile(F('analysis'), 'utf8')); } catch {}
const todo = acts.filter(a => ['bike', 'run', 'swim'].includes(a.sport) && a.id?.startsWith('g') && !(out[a.id]?.v === ANALYSIS_V || out[a.id]?.err >= 3)).slice(0, MAX);
console.log(`FIT 分析：待處理 ${todo.length} 筆（總共 ${acts.length} 筆活動）`);
if (todo.length) await getToken();
let ok = 0;
for (const a of todo) {
  try {
    const buf = await fit(a.id.slice(1));
    if (!buf) { out[a.id] = { err: (out[a.id]?.err || 0) + 1 }; continue; }
    out[a.id] = clean(analyze(buf, a)); ok++;
  } catch (e) {
    if (e.stop) { console.log('Garmin 請求太頻繁，下次再補。'); break; }
    console.log(`  ${a.date} ${a.sport} 解析失敗：${e.message}`);
    out[a.id] = { err: (out[a.id]?.err || 0) + 1 };
  }
  await sleep(400);
}
const keep = new Set(acts.map(a => a.id));
for (const k of Object.keys(out)) if (!keep.has(k)) delete out[k];
await writeFile(F('analysis'), JSON.stringify(out));
console.log(`FIT 分析完成 ${ok} 筆，已有分析 ${Object.values(out).filter(x => x.v).length} 筆。`);
