// 從手機行事曆（Google 日曆或 iCloud 的私人 iCal 網址）讀取教練課表，存到 data/plan.json
// LINE 行事曆可以和手機行事曆同步，所以課表放在那個行事曆裡，網站就讀得到。
import { readFile, writeFile } from 'node:fs/promises';

const URL_ = process.env.COACH_ICS_URL;
const FILE = new URL('../data/plan.json', import.meta.url);
const META = new URL('../data/meta.json', import.meta.url);

export function guessSport(text) {
  const t = text.toLowerCase();
  if (/游|swim|css|泳/.test(t)) return 'swim';
  if (/騎|車|bike|ride|ftp|踩|sweet ?spot|ss\b|zwift|飛輪/.test(t)) return 'bike';
  if (/跑|run|間歇|節奏|lsd|配速|馬拉松|tempo/.test(t)) return 'run';
  if (/重訓|肌力|功能|核心|strength|gym|伸展|瑜珈/.test(t)) return 'strength';
  if (/休息|rest|off/.test(t)) return 'rest';
  return 'other';
}

function unfold(s) { return s.replace(/\r?\n[ \t]/g, ''); }
function unescape(s) { return s.replace(/\\n/gi, '\n').replace(/\\([,;\\])/g, '$1'); }

// 轉成台灣時間的日期與時間
function parseDate(prop, val) {
  if (/VALUE=DATE(?!-)/.test(prop) || /^\d{8}$/.test(val)) return { date: `${val.slice(0, 4)}-${val.slice(4, 6)}-${val.slice(6, 8)}`, time: null };
  const m = val.match(/(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})(Z?)/);
  if (!m) return null;
  let d;
  if (m[7] === 'Z') d = new Date(Date.UTC(+m[1], m[2] - 1, +m[3], +m[4], +m[5]) + 8 * 3600e3);
  else d = new Date(Date.UTC(+m[1], m[2] - 1, +m[3], +m[4], +m[5])); // 已是當地時間
  const iso = d.toISOString();
  return { date: iso.slice(0, 10), time: iso.slice(11, 16) };
}

export function parseIcs(text) {
  const out = [];
  for (const block of unfold(text).split('BEGIN:VEVENT').slice(1)) {
    const body = block.split('END:VEVENT')[0];
    const ev = {};
    for (const line of body.split(/\r?\n/)) {
      const i = line.indexOf(':');
      if (i < 0) continue;
      const [key, ...params] = line.slice(0, i).split(';');
      ev[key] = { params: params.join(';'), val: line.slice(i + 1) };
    }
    if (!ev.DTSTART || ev.STATUS?.val === 'CANCELLED') continue;
    const st = parseDate(ev.DTSTART.params, ev.DTSTART.val);
    if (!st) continue;
    const title = unescape(ev.SUMMARY?.val || '課表');
    const note = unescape(ev.DESCRIPTION?.val || '');
    let mins = null;
    if (ev.DTEND) {
      const en = parseDate(ev.DTEND.params, ev.DTEND.val);
      if (en && st.time && en.time) mins = (Date.parse(`${en.date}T${en.time}Z`) - Date.parse(`${st.date}T${st.time}Z`)) / 60000;
    }
    out.push({ id: ev.UID?.val || `${st.date}-${title}`, date: st.date, time: st.time, title, note, sport: guessSport(title + ' ' + note), mins, src: 'calendar' });
  }
  return out;
}

async function main() {
  if (!URL_) { console.log('尚未設定課表行事曆網址，略過。'); return; }
  const res = await fetch(URL_.replace(/^webcal:/, 'https:'));
  if (!res.ok) throw new Error(`讀取行事曆失敗 ${res.status}`);
  const all = parseIcs(await res.text());
  const since = new Date(Date.now() - 400 * 86400e3).toISOString().slice(0, 10);
  // 保留網站上手動新增的課表，只更新行事曆來的
  let keep = [];
  try { keep = JSON.parse(await readFile(FILE, 'utf8')).filter(p => p.src !== 'calendar' && p.src !== 'sample'); } catch {}
  const plan = [...keep, ...all.filter(p => p.date >= since)].sort((a, b) => (a.date + (a.time || '')).localeCompare(b.date + (b.time || '')));
  await writeFile(FILE, JSON.stringify(plan, null, 1));
  let meta = {};
  try { meta = JSON.parse(await readFile(META, 'utf8')); } catch {}
  meta.planSyncedAt = new Date().toISOString();
  await writeFile(META, JSON.stringify(meta, null, 2));
  console.log(`課表完成：${plan.length} 筆`);
}

if (import.meta.url === `file://${process.argv[1]}`) main().catch(e => { console.error(e.message); process.exit(1); });
