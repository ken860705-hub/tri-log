// 一次性檢查：Garmin 個人 API 提供哪些欄位／端點。只印欄位名稱與狀態碼，不印任何數值。
const BASE = 'https://personal.connectapi.garmin.com', KEY = process.env.GARMIN_API_KEY;
const tk = await fetch(BASE + '/personalapitoken-service/personal-api/personal-api-key/token', { method: 'POST', headers: { Authorization: `ApiKey ${KEY}` } });
let token = (await tk.text()).trim().replace(/^"|"$/g, '');
const get = async (p) => { const r = await fetch(BASE + p, { headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' } }); const t = await r.text(); let j = null; try { j = JSON.parse(t); } catch {} return [r.status, j, t.length]; };
const shape = (o, d = 0) => { if (Array.isArray(o)) return `[${o.length}× ${o.length ? shape(o[0], d + 1) : ''}]`; if (o && typeof o === 'object') return d > 2 ? '{…}' : '{' + Object.keys(o).map(k => k + (o[k] && typeof o[k] === 'object' ? ':' + shape(o[k], d + 1) : '')).join(', ') + '}'; return typeof o; };
const [, list] = await get('/activitylist-service/activities/search/activities?start=0&limit=100&startDate=2026-06-01&endDate=2026-12-31');
const items = Array.isArray(list) ? list : list?.activityList || [];
const bySport = {};
for (const a of items) { const k = a.activityType?.typeKey; (bySport[k] ||= new Set()); Object.keys(a).forEach(x => bySport[k].add(x)); }
for (const [k, s] of Object.entries(bySport)) console.log(`[活動欄位] ${k} (${items.filter(a => a.activityType?.typeKey === k).length}): ${[...s].join(', ')}`);
const pick = k => items.find(a => a.activityType?.typeKey === k)?.activityId;
const ids = { bike: pick('road_biking') || pick('cycling') || pick('indoor_cycling'), run: pick('running'), swim: pick('lap_swimming') || pick('open_water_swimming') };
console.log('[有樣本]', Object.entries(ids).map(([k, v]) => k + ':' + !!v).join(' '));
for (const [sp, id] of Object.entries(ids)) { if (!id) continue;
  for (const p of [`/activity-service/activity/${id}`, `/activity-service/activity/${id}/splits`, `/activity-service/activity/${id}/typedsplits`, `/activity-service/activity/${id}/split_summaries`, `/activity-service/activity/${id}/details?maxChartSize=200`, `/activity-service/activity/${id}/hrTimeInZones`, `/activity-service/activity/${id}/powerTimeInZones`, `/activity-service/activity/${id}/weather`]) {
    const [st, j, n] = await get(p); console.log(`[端點] ${sp} ${p.replace(String(id), '{id}')} → ${st} (${n}B) ${st === 200 ? shape(j).slice(0, 900) : ''}`);
    if (st === 200 && p.includes('/details') && j?.metricDescriptors) console.log(`[details指標] ${sp}: ${j.metricDescriptors.map(m => m.key).join(', ')}`);
  } }
const s = '2026-01-01', e = '2026-12-27';
for (const p of [`/biometric-service/stats/functionalThresholdPower/range/${s}/${e}?sport=CYCLING&aggregation=daily&aggregationStrategy=LATEST`, `/biometric-service/biometric/latestFunctionalThresholdPower/CYCLING`, `/biometric-service/stats/lactateThresholdHeartRate/range/${s}/${e}?sport=RUNNING&aggregation=daily&aggregationStrategy=LATEST`, `/biometric-service/stats/lactateThresholdSpeed/range/${s}/${e}?sport=RUNNING&aggregation=daily&aggregationStrategy=LATEST`, `/metrics-service/metrics/maxmet/daily/${s}/${e}`, `/weight-service/weight/dateRange?startDate=${s}&endDate=${e}`, `/weight-service/weight/range/${s}/${e}?includeAll=true`, `/userprofile-service/userprofile/user-settings`, `/metrics-service/metrics/trainingstatus/aggregated/${e}`, `/fitnessstats-service/activity?aggregation=lifetime&startDate=${s}&endDate=${e}&metric=duration`])
  { const [st, j, n] = await get(p); console.log(`[端點] ${p.split('?')[0]} → ${st} (${n}B) ${st === 200 ? shape(j).slice(0, 700) : ''}`); }
