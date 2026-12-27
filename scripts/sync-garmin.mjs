// 用 Garmin 官方個人 API 同步：訓練活動、睡眠、HRV、Body Battery、安靜心率
// 金鑰放在 GitHub Secrets 的 GARMIN_API_KEY，程式不會把它寫進任何檔案。
// API 說明：https://developer.garmin.com/gc-developer-program/personal/personal-api/
import { readFile, writeFile } from 'node:fs/promises';

const BASE = process.env.GARMIN_BASE_URL || 'https://personal.connectapi.garmin.com';
const KEY = process.env.GARMIN_API_KEY;
const SINCE = process.env.SYNC_SINCE || '2026-06-01';
const MAX_CALLS = Number(process.env.GARMIN_MAX_CALLS || 120);
const F = n => new URL(`../data/${n}.json`, import.meta.url);

if (!KEY) { console.log('尚未設定 GARMIN_API_KEY，略過 Garmin 同步。'); process.exit(0); }

let calls = 0, token = null;
async function getToken() {
  calls++;
  const res = await fetch(BASE + '/personalapitoken-service/personal-api/personal-api-key/token', {
    method: 'POST', headers: { Authorization: `ApiKey ${KEY}`, Accept: 'application/json, text/plain' }, redirect: 'manual',
  });
  if (!res.ok) throw new Error(`Garmin 金鑰換 token 失敗（${res.status}）。金鑰可能過期了，請到 Garmin Connect 重新建立。`);
  let t = (await res.text()).trim();
  if (t.startsWith('{')) { const j = JSON.parse(t); t = j.access_token || j.accessToken || j.token || ''; }
  token = t.replace(/^"|"$/g, '');
  if (!token) throw new Error('Garmin 沒有回傳 token');
}
async function get(path, query) {
  if (calls >= MAX_CALLS) throw Object.assign(new Error('budget'), { budget: true });
  if (!token) await getToken();
  const url = BASE + path + (query ? '?' + new URLSearchParams(query) : '');
  for (let i = 0; i < 2; i++) {
    calls++;
    const res = await fetch(url, { headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' }, redirect: 'manual' });
    if (res.status === 401 && i === 0) { await getToken(); continue; }
    if (res.status === 429) throw Object.assign(new Error('rate'), { budget: true });
    if (!res.ok) throw new Error(`${path} → ${res.status}`);
    const txt = await res.text();
    return txt.trim() ? JSON.parse(txt) : null;
  }
}

/* ---------- 小工具 ---------- */
const at = (o, p) => p.split('.').reduce((x, k) => (x && typeof x === 'object' ? x[k] : undefined), o);
const num = (o, ...ps) => { for (const p of ps) { const v = at(o, p); if (v != null && v !== '' && Number.isFinite(+v)) return +v; } return null; };
const str = (o, ...ps) => { for (const p of ps) { const v = at(o, p); if (typeof v === 'string' && v) return v; } return null; };
const list = (b, ...ks) => Array.isArray(b) ? b : (b && (ks.map(k => b[k]).find(Array.isArray) || Object.values(b).find(Array.isArray))) || [];
const dayOf = (o, ...ps) => { const s = str(o, ...ps); return s && /^\d{4}-\d{2}-\d{2}/.test(s) ? s.slice(0, 10) : null; };
const today = () => new Date(Date.now() + 8 * 3600e3).toISOString().slice(0, 10);
const addDays = (d, n) => new Date(Date.parse(d + 'T00:00:00Z') + n * 86400e3).toISOString().slice(0, 10);
function windows(from, to, size = 31) {
  const out = [];
  for (let s = from; s <= to; s = addDays(s, size)) { const e = addDays(s, size - 1); out.push([s, e < to ? e : to]); }
  return out;
}
const hhmm = ms => ms ? new Date(ms).toISOString().slice(11, 16) : null; // Garmin 的 Local 時間戳＝當地時間
const keysOnce = new Set();
function logKeys(label, item) { // 只印欄位名稱（不印數值），方便日後排錯
  if (keysOnce.has(label) || !item) return; keysOnce.add(label);
  console.log(`[欄位] ${label}: ${Object.keys(item).slice(0, 40).join(', ')}`);
}

function sportOf(key = '') {
  const k = key.toLowerCase();
  if (/swim/.test(k)) return 'swim';
  if (/cycl|bik|ride|spin/.test(k)) return 'bike';
  if (/run/.test(k)) return 'run';
  if (/strength|training|fitness|yoga|pilates|hiit|cardio|boulder|climb/.test(k)) return 'strength';
  return 'other';
}
function slimAct(a) {
  const type = str(a, 'activityType.typeKey', 'activityType') || '';
  const start = (str(a, 'startTimeLocal') || '').replace(' ', 'T').slice(0, 19);
  const zones = [1, 2, 3, 4, 5].map(z => num(a, `hrTimeInZone_${z}`));
  return {
    id: 'g' + num(a, 'activityId'), src: 'garmin', name: str(a, 'activityName') || type, type, sport: sportOf(type),
    date: start.slice(0, 10), start,
    distance: Math.round(num(a, 'distance') || 0), moving: Math.round(num(a, 'movingDuration', 'duration') || 0), elapsed: Math.round(num(a, 'elapsedDuration', 'duration') || 0),
    elev: Math.round(num(a, 'elevationGain') || 0),
    avgHr: num(a, 'averageHR', 'averageHr') && Math.round(num(a, 'averageHR', 'averageHr')), maxHr: num(a, 'maxHR', 'maxHr') && Math.round(num(a, 'maxHR', 'maxHr')),
    avgW: num(a, 'avgPower') && Math.round(num(a, 'avgPower')), np: num(a, 'normPower') && Math.round(num(a, 'normPower')),
    cad: num(a, 'averageRunningCadenceInStepsPerMinute', 'averageBikingCadenceInRevPerMinute', 'averageSwimCadenceInStrokesPerMinute') && Math.round(num(a, 'averageRunningCadenceInStepsPerMinute', 'averageBikingCadenceInRevPerMinute', 'averageSwimCadenceInStrokesPerMinute')),
    cal: num(a, 'calories') && Math.round(num(a, 'calories')),
    load: num(a, 'activityTrainingLoad') && Math.round(num(a, 'activityTrainingLoad')),
    aeTE: num(a, 'aerobicTrainingEffect'), anTE: num(a, 'anaerobicTrainingEffect'),
    hrZones: zones.some(z => z != null) ? zones.map(z => Math.round(z || 0)) : undefined,
    trainer: /indoor|virtual|treadmill/.test(type), device: str(a, 'deviceName') || null,
    detailed: true,
    ...extraFields(a),
  };
}
// 專項欄位（Garmin 活動摘要本來就有的數據）
function extraFields(a) {
  const pick = (keys, f = v => v) => { const o = {}; for (const [k, src] of keys) { const v = num(a, src); if (v != null) o[k] = f(v); } return Object.keys(o).length ? o : undefined; };
  const r1 = v => Math.round(v * 10) / 10, r0 = v => Math.round(v);
  const intervals = (a.splitSummaries || []).find(x => x.splitType === 'INTERVAL_ACTIVE')?.noOfSplits;
  const pz = [1, 2, 3, 4, 5, 6, 7].map(z => num(a, `powerTimeInZone_${z}`));
  return Object.fromEntries(Object.entries({
    tssG: num(a, 'trainingStressScore') && r0(num(a, 'trainingStressScore')), ifG: num(a, 'intensityFactor') && Math.round(num(a, 'intensityFactor') * 100) / 100,
    vo2: num(a, 'vO2MaxValue'), maxW: num(a, 'maxPower') && r0(num(a, 'maxPower')),
    pcs: pick([[5, 'maxAvgPower_5'], [30, 'maxAvgPower_30'], [60, 'maxAvgPower_60'], [300, 'maxAvgPower_300'], [1200, 'maxAvgPower_1200'], [3600, 'maxAvgPower_3600'], [7200, 'maxAvgPower_7200'], [18000, 'maxAvgPower_18000']], r0),
    pzG: pz.some(z => z != null) ? pz.map(z => r0(z || 0)) : undefined,
    gct: num(a, 'avgGroundContactTime') && r0(num(a, 'avgGroundContactTime')), vo: num(a, 'avgVerticalOscillation') && r1(num(a, 'avgVerticalOscillation')),
    vr: num(a, 'avgVerticalRatio') && r1(num(a, 'avgVerticalRatio')), stride: num(a, 'avgStrideLength') && r0(num(a, 'avgStrideLength')),
    gap: num(a, 'avgGradeAdjustedSpeed'),
    swolf: num(a, 'averageSwolf') && r1(num(a, 'averageSwolf')), spl: num(a, 'avgStrokes') && r1(num(a, 'avgStrokes')), dps: num(a, 'avgStrokeDistance') && Math.round(num(a, 'avgStrokeDistance') * 100) / 100,
    poolLength: num(a, 'poolLength'), lengths: num(a, 'activeLengths'), strokes: num(a, 'strokes') && r0(num(a, 'strokes')),
    fs: pick([['100', 'fastestSplit_100'], ['400', 'fastestSplit_400'], ['1000', 'fastestSplit_1000'], ['1609', 'fastestSplit_1609'], ['5000', 'fastestSplit_5000'], ['10000', 'fastestSplit_10000'], ['21098', 'fastestSplit_21098'], ['42195', 'fastestSplit_42195'], ['40000', 'fastestSplit_40000']], r1),
    intervals, tempMax: num(a, 'maxTemperature'), elevLoss: num(a, 'elevationLoss') && r0(num(a, 'elevationLoss')),
    ow: /open_water/.test(str(a, 'activityType.typeKey') || '') || undefined,
  }).filter(([, v]) => v != null && v !== false));
}

async function main() {
  const load = async (n, d) => { try { return JSON.parse(await readFile(F(n), 'utf8')); } catch { return d; } };
  let acts = (await load('activities', [])).filter(a => !a.sample);
  let well = await load('wellness', []);
  if (well.some?.(w => w.sample)) well = [];
  const meta = await load('meta', {});
  const t = today();
  const PARSER = 4; // 讀取方式改版時加一，會重新補抓一次全部資料
  const from = meta.garminSyncedTo && meta.garminParser === PARSER ? addDays(meta.garminSyncedTo, -7) : SINCE;
  const W = new Map(well.map(w => [w.date, w]));
  const wput = (date, patch) => { if (!date) return; const clean = Object.fromEntries(Object.entries(patch).filter(([, v]) => v != null)); W.set(date, { ...(W.get(date) || { date }), ...clean }); };
  const byId = new Map(acts.map(a => [a.id, a]));
  let doneTo = null;

  try {
    for (const [s, e] of windows(from, t)) {
      // 活動
      for (let start = 0; start < 1000; start += 100) {
        const body = await get('/activitylist-service/activities/search/activities', { start, limit: 100, startDate: s, endDate: e });
        const items = list(body, 'activityList', 'activities');
        logKeys('activity', items[0]);
        for (const a of items) { const x = slimAct(a); if (x.date) byId.set(x.id, { ...byId.get(x.id), ...x }); }
        if (items.length < 100) break;
      }
      // 睡眠
      const sleep = list(await get('/sleep-service/sleep/dailySleepSummariesByDate', { startDate: s, endDate: e }), 'dailySleepSummaries', 'sleepSummaries', 'dailySleepDTOs');
      for (const raw of sleep) {
        const it = raw?.dailySleepDTO || raw; logKeys('sleep', it);
        wput(dayOf(it, 'calendarDate', 'date'), {
          sleepS: num(it, 'sleepTimeSeconds', 'totalSleepSeconds'), deepS: num(it, 'deepSleepSeconds'), lightS: num(it, 'lightSleepSeconds'),
          remS: num(it, 'remSleepSeconds'), awakeS: num(it, 'awakeSleepSeconds', 'awakeSeconds'),
          sleepScore: num(it, 'sleepScores.overall.value', 'overallSleepScore.value', 'sleepScore'),
          bed: hhmm(num(it, 'sleepStartTimestampLocal')), wake: hhmm(num(it, 'sleepEndTimestampLocal')),
        });
      }
      // HRV
      const hrv = list(await get(`/hrv-service/hrv/daily/${s}/${e}`), 'hrvSummaries', 'hrvSummary');
      for (const raw of hrv) {
        const it = raw?.hrvSummary || raw; logKeys('hrv', it);
        wput(dayOf(it, 'calendarDate', 'date'), {
          hrv: num(it, 'lastNightAvg'), hrvWeek: num(it, 'weeklyAvg'), hrvStatus: str(it, 'status'),
          hrvLow: num(it, 'baseline.balancedLow'), hrvHigh: num(it, 'baseline.balancedUpper', 'baseline.balancedHigh'),
        });
      }
      // Body Battery
      const bb = list(await get('/wellness-service/wellness/bodyBattery/reports/daily', { startDate: s, endDate: e }), 'bodyBatteryReports', 'reports');
      for (const it of bb) {
        logKeys('bodyBattery', it);
        const series = (at(it, 'bodyBatteryValuesArray') || []).map(p => Array.isArray(p) ? p[1] : null).filter(v => typeof v === 'number');
        wput(dayOf(it, 'date', 'calendarDate'), {
          bbHigh: num(it, 'highest', 'bodyBatteryHighestValue', 'maxValue') ?? (series.length ? Math.max(...series) : null),
          bbLow: num(it, 'lowest', 'bodyBatteryLowestValue', 'minValue') ?? (series.length ? Math.min(...series) : null),
          bbCharged: num(it, 'charged', 'bodyBatteryChargedValue'), bbDrained: num(it, 'drained', 'bodyBatteryDrainedValue'),
        });
      }
      // 每日摘要：安靜心率、壓力、步數
      const ds = list(await get('/usersummary-service/v2/dailysummaries', { startDate: s, endDate: e }), 'data', 'dailySummaries');
      for (const it of ds) {
        logKeys('daily', it); logKeys('daily.heartRate', it?.heartRate); logKeys('daily.stress', it?.stress); logKeys('daily.bodyBattery', it?.bodyBattery);
        wput(dayOf(it, 'calendarDate', 'date', 'summaryDate'), {
          rhr: num(it, 'heartRate.restingValue', 'restingHeartRate'),
          stress: num(it, 'stress.avgLevel', 'averageStressLevel'),
          steps: num(it, 'movement.steps.value', 'totalSteps'),
          bbWake: num(it, 'bodyBattery.wakeValue', 'bodyBattery.atWakeValue', 'bodyBatteryAtWakeTime'),
          spo2: num(it, 'pulseOx.avgValue'), resp: num(it, 'respiration.avgValue'),
        });
      }
      // VO2max（每日）
      try {
        const vm = list(await get(`/metrics-service/metrics/maxmet/daily/${s}/${e}`));
        for (const it of vm) {
          wput(dayOf(it, 'generic.calendarDate', 'cycling.calendarDate'), { vo2Run: num(it, 'generic.vo2MaxPreciseValue', 'generic.vo2MaxValue'), vo2Bike: num(it, 'cycling.vo2MaxPreciseValue', 'cycling.vo2MaxValue') });
        }
      } catch (err) { if (err.budget) throw err; }
      // 體重（體重計或手動輸入 Garmin 的才有）
      try {
        const wr = await get(`/weight-service/weight/range/${s}/${e}`, { includeAll: true });
        for (const it of list(wr, 'dailyWeightSummaries')) {
          const w = num(it, 'latestWeight.weight'); const bf = num(it, 'latestWeight.bodyFat');
          wput(dayOf(it, 'summaryDate'), { weight: w ? Math.round(w / 100) / 10 : null, bodyFat: bf });
        }
      } catch (err) { if (err.budget) throw err; }
      doneTo = e;
    }
  } catch (e) {
    if (!e.budget) throw e;
    console.log('已達本次呼叫上限，剩下的下次再補。');
  }

  const outActs = [...byId.values()].sort((a, b) => b.start.localeCompare(a.start));
  const outWell = [...W.values()].filter(w => Object.keys(w).length > 1).sort((a, b) => b.date.localeCompare(a.date));
  await writeFile(F('activities'), JSON.stringify(outActs));
  await writeFile(F('wellness'), JSON.stringify(outWell));
  // 第一次真實同步時，清掉示範課表
  try { const pl = await load('plan', []); if (pl.some(p => p.src === 'sample')) await writeFile(F('plan'), JSON.stringify(pl.filter(p => p.src !== 'sample'), null, 1)); } catch {}
  if (doneTo) { meta.garminSyncedTo = doneTo; if (doneTo === t) meta.garminParser = PARSER; }
  meta.garminSyncedAt = new Date().toISOString();
  meta.sample = false;
  await writeFile(F('meta'), JSON.stringify(meta, null, 2));
  console.log(`Garmin 完成：活動 ${outActs.length} 筆、身體數據 ${outWell.length} 天，呼叫 ${calls} 次。`);
}
main().catch(e => { console.error(e.message); process.exit(1); });
