// 從 TRI LOG 原始碼抽出所有會顯示在畫面上的中文：字串、樣板字串（含 ${} 變數）、HTML 屬性
import fs from 'node:fs';
import * as acorn from 'acorn';
import * as walk from 'acorn-walk';

const REPO = new URL('../../', import.meta.url).pathname;
const FILES = ['core.js', 'app.js', 'pro.js', 'tp.js', 'extras.js', 'share.js', 'import.js', 'plan-import.js', 'account.js'];
const CJK = /[\u3400-\u9fff\uff01-\uff5e\u3001-\u303f]/;
const HAN = /[\u3400-\u9fff]/;
const PH = (k) => `\u0001${k}\u0001`;
const out = new Map();
const ATTR = /\b(title|placeholder|aria-label|alt|value|data-tip)="([^"]*)"/g;
const ent = (s) => s.replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'");

function addRun(raw, where, kind) {
  let s = ent(raw).replace(/\s+/g, ' ').trim();
  if (!HAN.test(s.replace(/\u0001\d+\u0001/g, ''))) return;
  // 頭尾只是變數的話留著（翻譯時要知道位置）
  let k = 0; const map = {};
  s = s.replace(/\u0001(\d+)\u0001/g, (_, d) => { if (!(d in map)) map[d] = k++; return `{${map[d]}}`; });
  const e = out.get(s) || { s, n: 0, where: [], kind };
  e.n++; if (e.where.length < 2) e.where.push(where); out.set(s, e);
}
function processText(str, where) {
  // 先拿屬性，再把標籤拿掉，剩下的每一段文字就是畫面上的一個文字節點
  for (const m of str.matchAll(/<[^<>]*>/g)) for (const a of m[0].matchAll(ATTR)) addRun(a[2], where, 'attr');
  const pieces = str.split(/<[^<>]*>/);
  // 沒有標籤、但是像屬性值的片段（例如 setAttribute('aria-label', '...')）直接當文字
  for (const p of pieces) addRun(p, where, 'text');
}

for (const f of FILES) {
  const src = fs.readFileSync(REPO + f, 'utf8');
  const ast = acorn.parse(src, { ecmaVersion: 'latest', sourceType: f === 'account.js' ? 'module' : 'script', locations: true, allowReturnOutsideFunction: true, allowHashBang: true });
  walk.full(ast, (node) => {
    const where = `${f}:${node.loc?.start.line}`;
    if (node.type === 'Literal' && typeof node.value === 'string' && !node.regex && CJK.test(node.value)) processText(node.value, where);
    if (node.type === 'TemplateLiteral') {
      let s = '';
      node.quasis.forEach((q, i) => { s += q.value.cooked ?? q.value.raw; if (i < node.expressions.length) s += PH(i); });
      if (CJK.test(s)) processText(s, where);
    }
  });
}
// beta/index.html 的靜態文字
const html = fs.readFileSync(REPO + 'beta/index.html', 'utf8').replace(/<script[\s\S]*?<\/script>/g, '').replace(/<style[\s\S]*?<\/style>/g, '');
processText(html, 'beta/index.html');

const list = [...out.values()].sort((a, b) => a.where[0].localeCompare(b.where[0], 'en', { numeric: true }));
fs.writeFileSync(new URL('./runs.json', import.meta.url), JSON.stringify(list, null, 1));
console.log('runs', list.length, 'chars', list.reduce((t, e) => t + e.s.length, 0), 'with placeholders', list.filter((e) => /\{\d+\}/.test(e.s)).length);
