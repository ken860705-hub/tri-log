// 從 membership.js 直接產生「功能權限矩陣」（Markdown），報告裡的表格一律用這個產生，不手抄。
// 用法：node scripts/membership/matrix.mjs > /tmp/matrix.md
import fs from 'fs';
globalThis.window = globalThis; const mem = {}; globalThis.sessionStorage = globalThis.localStorage = { getItem: k => mem[k] ?? null, setItem: (k, v) => mem[k] = String(v), removeItem: k => delete mem[k] };
new Function(fs.readFileSync(new URL('../../membership.js', import.meta.url), 'utf8'))();
const M = window.TL_MEMBER, P = M.PLANS_DEFAULT, INH = M.COACH_INHERIT || ['set_compliance', 'interval_analysis', 'estimated_tss'];
const ST = { live: '已有', partial: '基本版', future: '未來（只預留）' };
const lim = (plan, f) => { const k = Object.keys(M.LIMITS).find(k => M.LIMITS[k].feature === f); if (!k || !(k in (plan.limits || {}))) return null; const v = plan.limits[k]; return v == null ? '不限' : `${v} ${M.LIMITS[k].unit}${k.endsWith('_month') ? '／月' : ''}`; };
const cell = (plan, f) => { if (!plan.features.includes(f.id)) return '—'; const v = lim(plan, f.id) || '✓'; return f.status === 'future' ? `做好後 ${v}` : v; }; // 未來功能：只標預定放哪個方案，現在不顯示為可用
const legacy = f => f.status === 'future' ? '—（更新後才有的新功能）' : (Object.keys(M.LIMITS).some(k => M.LIMITS[k].feature === f.id) ? '✓ 不限' : '✓');
let out = '';
for (const [side, a, b, la, lb] of [['athlete', 'athlete_free', 'athlete_pro', 'ATHLETE FREE', 'ATHLETE PRO'], ['coach', 'coach_free', 'coach_pro', 'COACH FREE', 'COACH PRO']]) {
  out += `\n### ${side === 'athlete' ? '選手' : '教練'}\n\n| 功能 | 現況 | ${la} | ${lb} | 更新前註冊的既有用戶 | 識別碼 |\n|---|---|---|---|---|---|\n`;
  for (const f of [...M.FEATURES.filter(x => x.side === side && x.status !== 'future'), ...M.FEATURES.filter(x => x.side === side && x.status === 'future')]) { // 已有的在前、未來的在後
    const inh = side === 'athlete' && INH.includes(f.id) && !P[a].features.includes(f.id) ? '（教練是 PRO 時也有）' : '';
    out += `| ${f.zh} | ${ST[f.status] || f.status} | ${cell(P[a], f)}${inh && cell(P[a], f) === '—' ? inh : ''} | ${cell(P[b], f)} | ${legacy(f)} | \`${f.id}\` |\n`;
  }
}
out += `\n價格：ATHLETE PRO NT$${P.athlete_pro.price.month}／月、NT$${P.athlete_pro.price.year}／年；COACH PRO NT$${P.coach_pro.price.month}／月、NT$${P.coach_pro.price.year}／年。FREE 都是 NT$0。\n`;
out += `\n預留方案（不顯示、不能購買）：${Object.values(P).filter(p => p.reserved).map(p => p.name).join('、')}。\n`;
console.log(out.trim());
