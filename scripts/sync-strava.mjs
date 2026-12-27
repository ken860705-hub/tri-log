// 從 Strava 抓取訓練紀錄，存到 data/activities.json
// 由 GitHub Actions 每天自動執行，帳號資料放在 GitHub Secrets，不會寫進程式碼。
import { readFile, writeFile, appendFile } from 'node:fs/promises';

const API = process.env.STRAVA_API_BASE || 'https://www.strava.com/api/v3';
const OAUTH = 'https://www.strava.com/oauth/token';
const FILE = new URL('../data/activities.json', import.meta.url);
const META = new URL('../data/meta.json', import.meta.url);
const START = Date.parse(process.env.SYNC_SINCE || '2025-01-01T00:00:00Z') / 1000;
const MAX_DETAIL = Number(process.env.MAX_DETAIL || 40); // 每次最多補抓幾筆詳細資料（避免超過 Strava 次數限制）

const { STRAVA_CLIENT_ID, STRAVA_CLIENT_SECRET, STRAVA_REFRESH_TOKEN } = process.env;
if (!STRAVA_CLIENT_ID || !STRAVA_CLIENT_SECRET || !STRAVA_REFRESH_TOKEN) {
  console.log('尚未設定 Strava 金鑰，略過同步。');
  process.exit(0);
}

async function token() {
  const res = await fetch(OAUTH, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: STRAVA_CLIENT_ID,
      client_secret: STRAVA_CLIENT_SECRET,
      grant_type: 'refresh_token',
      refresh_token: STRAVA_REFRESH_TOKEN,
    }),
  });
  if (!res.ok) throw new Error(`Strava 授權失敗 ${res.status}: ${await res.text()}`);
  const j = await res.json();
  // Strava 可能換發新的 refresh token，交給工作流程更新到 Secrets
  if (j.refresh_token && j.refresh_token !== STRAVA_REFRESH_TOKEN && process.env.GITHUB_OUTPUT) {
    console.log(`::add-mask::${j.refresh_token}`);
    await appendFile(process.env.GITHUB_OUTPUT, `new_refresh_token=${j.refresh_token}\n`);
  }
  return j.access_token;
}

let calls = 0;
async function get(path, at) {
  calls++;
  const res = await fetch(API + path, { headers: { Authorization: `Bearer ${at}` } });
  if (res.status === 429) throw Object.assign(new Error('rate'), { rate: true });
  if (!res.ok) throw new Error(`${path} → ${res.status}`);
  return res.json();
}

const SPORT = {
  Swim: 'swim', Ride: 'bike', VirtualRide: 'bike', GravelRide: 'bike', MountainBikeRide: 'bike', EBikeRide: 'bike',
  Run: 'run', TrailRun: 'run', VirtualRun: 'run',
  WeightTraining: 'strength', Workout: 'strength', Crossfit: 'strength', Yoga: 'strength', Pilates: 'strength',
};

function slim(a) {
  return {
    id: a.id,
    name: a.name,
    type: a.sport_type || a.type,
    sport: SPORT[a.sport_type] || SPORT[a.type] || 'other',
    date: a.start_date_local.slice(0, 10),
    start: a.start_date_local,
    distance: Math.round(a.distance || 0),
    moving: a.moving_time || 0,
    elapsed: a.elapsed_time || 0,
    elev: Math.round(a.total_elevation_gain || 0),
    avgHr: a.average_heartrate ? Math.round(a.average_heartrate) : null,
    maxHr: a.max_heartrate ? Math.round(a.max_heartrate) : null,
    avgW: a.average_watts ? Math.round(a.average_watts) : null,
    np: a.weighted_average_watts || null,
    cad: a.average_cadence ? Math.round(a.average_cadence) : null,
    kj: a.kilojoules ? Math.round(a.kilojoules) : null,
    trainer: !!a.trainer,
    // 不存 GPS 路線，保護住家位置
  };
}

async function main() {
  let acts = [];
  try { acts = JSON.parse(await readFile(FILE, 'utf8')); } catch {}
  acts = acts.filter(a => !a.sample);
  const byId = new Map(acts.map(a => [a.id, a]));
  const at = await token();

  // 1) 抓活動清單（最近 3 天以前到現在，重抓一次以便更新名稱或修改）
  const lastTs = acts.length ? Math.max(...acts.map(a => Date.parse(a.start + 'Z') / 1000)) - 3 * 86400 : START;
  for (let page = 1; page < 50; page++) {
    const list = await get(`/athlete/activities?after=${Math.floor(Math.max(lastTs, START))}&per_page=100&page=${page}`, at);
    if (!list.length) break;
    for (const a of list) byId.set(a.id, { ...byId.get(a.id), ...slim(a) });
    if (list.length < 100) break;
  }

  // 2) 補抓詳細資料：心率／功率區間、裝置名稱、熱量
  let n = 0;
  try {
    for (const a of [...byId.values()].sort((x, y) => y.start.localeCompare(x.start))) {
      if (a.detailed || n >= MAX_DETAIL) continue;
      const d = await get(`/activities/${a.id}`, at);
      a.device = d.device_name || null;
      a.cal = d.calories ? Math.round(d.calories) : null;
      a.desc = d.description || '';
      try {
        const zones = await get(`/activities/${a.id}/zones`, at);
        for (const z of zones) {
          const secs = (z.distribution_buckets || []).map(b => b.time);
          if (z.type === 'heartrate') a.hrZones = secs;
          if (z.type === 'power') a.pwZones = secs;
        }
      } catch (e) { if (e.rate) throw e; }
      a.detailed = true;
      n++;
    }
  } catch (e) {
    if (!e.rate) throw e;
    console.log('已達 Strava 次數上限，剩下的下次再補。');
  }

  // 第一次真實同步時，清掉示範課表
  const PLAN = new URL('../data/plan.json', import.meta.url);
  try { const pl = JSON.parse(await readFile(PLAN, 'utf8')); if (pl.some(p => p.src === 'sample')) await writeFile(PLAN, JSON.stringify(pl.filter(p => p.src !== 'sample'), null, 1)); } catch {}
  const out = [...byId.values()].sort((x, y) => y.start.localeCompare(x.start));
  await writeFile(FILE, JSON.stringify(out));
  let meta = {};
  try { meta = JSON.parse(await readFile(META, 'utf8')); } catch {}
  meta.stravaSyncedAt = new Date().toISOString();
  meta.sample = false;
  await writeFile(META, JSON.stringify(meta, null, 2));
  console.log(`完成：共 ${out.length} 筆活動，本次補抓 ${n} 筆詳細資料，呼叫 API ${calls} 次。`);
}

main().catch(e => { console.error(e.message); process.exit(1); });
