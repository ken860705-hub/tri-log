// 產生示範數據（接上 Strava 之後會被真實數據取代）
import { writeFile } from 'node:fs/promises';

let seed = 7;
const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const pick = a => a[Math.floor(rnd() * a.length)];
const today = new Date('2026-12-27T00:00:00Z');
const day = i => new Date(today.getTime() - i * 86400e3).toISOString().slice(0, 10);

// 一週模板：0=週一
const WEEK = [
  ['swim', 'CSS 間歇 10×100', 3000, 60],
  ['bike', 'Sweet Spot 3×15 分', 40000, 75], ['strength', '功能性肌力', 0, 45],
  ['run', '節奏跑 6K @ 4:50', 12000, 60],
  ['swim', '有氧耐力游', 3200, 65],
  ['bike', '長距離耐力騎', 110000, 220],
  ['run', 'LSD 長跑', 22000, 125], ['swim', '開放水域適應', 2500, 50],
];
const DOW = [0, 1, 1, 2, 3, 5, 6, 6];

const acts = [], plan = [];
let id = 1e10;
for (let w = 15; w >= -1; w--) {
  const load = w % 4 === 0 ? 0.7 : 0.85 + (15 - w) * 0.012; // 每 4 週減量
  WEEK.forEach(([sport, title, dist, mins], k) => {
    const back = w * 7 + (6 - DOW[k]);
    if (back < -7) return;
    const date = day(back);
    const time = sport === 'strength' ? '19:30' : sport === 'swim' && k === 4 ? '06:00' : '06:30';
    plan.push({ id: `p${w}-${k}`, date, time, title, note: '', sport, mins: Math.round(mins * load), src: 'sample' });
    if (back <= 0) return; // 今天以後還沒練
    if (rnd() < 0.08) return; // 偶爾沒練到
    const f = load * (0.9 + rnd() * 0.2);
    const progress = (15 - w) / 15;
    const moving = Math.round(mins * 60 * f);
    const a = { id: id++, name: title, sport, date, start: `${date}T${time}:00`, moving, elapsed: Math.round(moving * 1.05), sample: true, detailed: true };
    if (sport === 'swim') {
      const pace = 125 - progress * 9 + rnd() * 6; // 秒/100m
      a.type = 'Swim'; a.distance = Math.round(moving / pace * 100 / 50) * 50; a.avgHr = Math.round(138 + rnd() * 12);
    } else if (sport === 'bike') {
      const np = Math.round((k === 1 ? 168 : 140) + progress * 12 + rnd() * 6);
      a.type = k === 1 ? 'VirtualRide' : 'Ride'; a.trainer = k === 1;
      a.np = np; a.avgW = Math.round(np * 0.93); a.distance = Math.round(moving * (k === 1 ? 8.9 : 8.3));
      a.avgHr = Math.round(np * 0.82 + rnd() * 6); a.cad = Math.round(86 + rnd() * 6); a.elev = k === 1 ? 0 : Math.round(600 + rnd() * 900);
      a.kj = Math.round(a.avgW * moving / 1000); a.device = k === 1 ? 'Zwift' : 'Garmin Edge 840';
    } else if (sport === 'run') {
      const pace = (k === 3 ? 292 : 340) - progress * 10 + rnd() * 8; // 秒/km
      a.type = 'Run'; a.distance = Math.round(moving / pace * 1000); a.avgHr = Math.round((k === 3 ? 168 : 148) + rnd() * 6);
      a.cad = Math.round(84 + rnd() * 4); a.elev = Math.round(40 + rnd() * 80); a.device = 'Garmin Forerunner 965';
    } else {
      a.type = 'WeightTraining'; a.distance = 0; a.avgHr = Math.round(115 + rnd() * 10);
    }
    if (a.avgHr && sport !== 'strength') {
      const z = [0.08, 0.42, 0.3, 0.15, 0.05].map(p => p * (0.8 + rnd() * 0.4));
      if (k === 1 || k === 3) [z[2], z[3]] = [z[3] * 1.6, z[2] * 1.4];
      const s = z.reduce((x, y) => x + y);
      a.hrZones = z.map(v => Math.round(v / s * moving));
    }
    acts.push(a);
  });
}
acts.sort((x, y) => y.start.localeCompare(x.start));
await writeFile(new URL('../data/activities.json', import.meta.url), JSON.stringify(acts));
await writeFile(new URL('../data/plan.json', import.meta.url), JSON.stringify(plan, null, 1));
const well = [];
for (let i = 0; i < 112; i++) {
  const base = 62 + (i < 10 ? -6 : 0);
  well.push({ date: day(i), sample: true, sleepS: Math.round((6.4 + rnd() * 1.6) * 3600), sleepScore: Math.round(62 + rnd() * 28),
    hrv: Math.round(base + (rnd() - 0.5) * 14), hrvWeek: Math.round(base + (rnd() - 0.5) * 4), hrvStatus: i < 3 ? 'UNBALANCED' : 'BALANCED', hrvLow: 55, hrvHigh: 72,
    rhr: Math.round(48 + rnd() * 5 + (i < 3 ? 3 : 0)), bbHigh: Math.round(55 + rnd() * 40), bbWake: Math.round(50 + rnd() * 40), stress: Math.round(22 + rnd() * 15) });
}
await writeFile(new URL('../data/wellness.json', import.meta.url), JSON.stringify(well));
await writeFile(new URL('../data/meta.json', import.meta.url), JSON.stringify({ sample: true }, null, 2));
console.log(acts.length, 'activities', plan.length, 'plan');
