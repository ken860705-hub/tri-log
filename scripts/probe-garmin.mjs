// 一次性檢查：Garmin 個人 API 提供哪些欄位／端點。只印欄位名稱與狀態碼，不印任何數值。
const BASE = 'https://personal.connectapi.garmin.com', KEY = process.env.GARMIN_API_KEY;
let token = '';
for (let i = 0; i < 4 && !token; i++) { const tk = await fetch(BASE + '/personalapitoken-service/personal-api/personal-api-key/token', { method: 'POST', headers: { Authorization: `ApiKey ${KEY}` } }); const t = (await tk.text()).trim(); if (tk.ok && !t.startsWith('<')) token = t.replace(/^"|"$/g, ''); else { console.log('token 重試', tk.status); await new Promise(r => setTimeout(r, 15000)); } }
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
const one = items.find(a => a.activityType?.typeKey === 'running' && a.splitSummaries?.length);
if (one) console.log('[splitSummaries]', JSON.stringify(one.splitSummaries.map(x => Object.keys(x))).slice(0, 800), one.splitSummaries.map(x => x.splitType).join(','));
const types = new Set(); items.forEach(a => (a.splitSummaries || []).forEach(x => types.add(x.splitType))); console.log('[splitType 種類]', [...types].join(', '));
for (const [sp, id] of Object.entries(ids)) { if (!id) continue;
  const [, d] = await get(`/activity-service/activity/${id}`); console.log(`[summaryDTO] ${sp}: ${Object.keys(d?.summaryDTO || {}).join(', ')}`); console.log(`[detail頂層] ${sp}: ${Object.keys(d || {}).join(', ')}`);
  for (const p of [`/download-service/files/activity/${id}`, `/download-service/export/tcx/activity/${id}`, `/download-service/export/gpx/activity/${id}`, `/activity-service/activity/${id}/laps`, `/activity-service/activity/${id}/exerciseSets`]) {
    const r = await fetch(BASE + p, { headers: { Authorization: `Bearer ${token}` } }); const b = await r.arrayBuffer(); console.log(`[下載] ${sp} ${p.replace(String(id), '{id}')} → ${r.status} ${r.headers.get('content-type')} ${b.byteLength}B`); }
}
