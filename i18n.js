/* ===== 介面語言：中文／English =====
   原始碼裡的中文介面字串（含 ${} 變數的樣板）事先抽出來翻好放在 i18n-en.js。
   切成英文時，在畫面上把文字節點和 title、placeholder 等屬性換成英文；
   不改任何資料，使用者自己輸入的內容（課表標題、賽事名稱、輸入框的值）不翻。 */
(function () {
  // 只看使用者自己選的語言（設定裡切換，或首頁的地球按鈕）；沒選過一律中文，不依瀏覽器語言自動切
  var KEY = 'trilog.uiLang', lang = null;
  try { lang = localStorage.getItem(KEY); } catch (e) {}
  if (lang !== 'en') lang = 'zh-Hant';
  window.LANG = lang;
  window.setLang = function (l) { try { localStorage.setItem(KEY, l); localStorage.setItem('trilog.lang', l); } catch (e) {} location.reload(); };
  document.documentElement.lang = lang;
  if (lang !== 'en' || !window.I18N_EN) return;

  var HAN = /[\u3400-\u9fff]/;
  var D = window.I18N_EN, exact = new Map(), pats = new Map(), inner = [];
  var MON = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  var mon = function (n) { return MON[+n - 1] || n; };
  var CUSTOM = {
    '{0} 年 {1} 月': function (c) { return mon(c[1]) + ' ' + c[0]; },
    '{0}月': function (c) { return mon(c[0]).slice(0, 3); },
    '{0} 月': function (c) { return mon(c[0]); },
    '{0}在 {1} 月，': function (c) { return c[0] + ' is in ' + mon(c[1]) + '. '; }
  };
  var esc = function (s) { return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); };
  var lit2re = function (p) { return esc(p).replace(/ +/g, '\\s+'); };
  Object.keys(D).forEach(function (k) {
    if (!/\{\d+\}/.test(k)) { exact.set(k, D[k]); return; }
    var parts = k.split(/(\{\d+\})/), lit = parts.filter(function (p, i) { return i % 2 === 0; }), order = [], n = parts.length;
    // 頭尾的變數連同旁邊的空白可以整個沒有（例如數字放在另一個標籤裡）
    var tailOpt = n >= 3 && parts[n - 1] === '' && / $/.test(parts[n - 3]), headOpt = n >= 3 && parts[0] === '' && /^ /.test(parts[2]);
    var body = parts.map(function (p, i) {
      if (i % 2) { order.push(+p.slice(1, -1)); if (tailOpt && i === n - 2) return '(?:\\s+(.*?))?'; if (headOpt && i === 1) return '(?:(.*?)\\s+)?'; return '(.*?)'; }
      if (tailOpt && i === n - 3) p = p.replace(/ +$/, '');
      if (headOpt && i === 2) p = p.replace(/^ +/, '');
      return lit2re(p);
    }).join('');
    var need = lit.filter(function (x) { return HAN.test(x); }).sort(function (a, b) { return b.length - a.length; })[0];
    if (!need) return;
    var o = { re: new RegExp('^\\s*' + body + '\\s*$'), k: k, t: D[k], order: order, need: need.trim(), len: lit.join('').length, loose: parts[0] === '' && parts[n - 1] === '', han: (lit.join('').match(/[\u3400-\u9fff]/g) || []).length };
    var ch = need.match(HAN)[0], arr = pats.get(ch) || []; arr.push(o); pats.set(ch, arr);
    // 頭尾都是固定文字的樣板，也可以出現在一段較長的文字中間
    if (HAN.test(lit[0]) && lit[lit.length - 1].trim() && o.len >= 4) inner.push({ re: new RegExp(body, 'g'), k: k, t: D[k], order: order, len: o.len });
  });
  pats.forEach(function (a) { a.sort(function (x, y) { return y.len - x.len; }); });
  inner.sort(function (x, y) { return y.len - x.len; });

  var frag = [];
  exact.forEach(function (v, k) { if (k.length >= 2 && k.length <= 24 && v !== '-' && HAN.test(k) && !/^[\d\s]/.test(k)) frag.push(k); });
  frag.sort(function (a, b) { return b.length - a.length; });
  var FRAG = frag.length ? new RegExp(frag.map(esc).join('|'), 'g') : null;

  /* 使用者自己輸入的文字（課表標題、活動名稱、賽事、備註、人名）先換成記號保護起來，翻完再放回去 */
  var USER = null, userSig = '', U0 = '\uE000', U1 = '\uE001';
  function userList() {
    var out = [];
    try {
      var add = function (x) { if (typeof x === 'string' && x.length >= 2 && HAN.test(x) && !exact.has(x.trim())) out.push(x.trim()); };
      if (typeof S !== 'undefined' && S) { (S.acts || []).forEach(function (a) { add(a.name); }); add(S.cfg && S.cfg.athlete); }
      if (typeof allPlan === 'function') allPlan().forEach(function (p) { add(p.title); add(p.routeName); (p.note || '').split(/\n+/).forEach(add); });
      if (typeof cfg === 'function') { var c = cfg(); (c.races || []).forEach(function (r) { add(r.name); add(r.goal); }); }
      if (window.ACCT_STUDENT) add(window.ACCT_STUDENT.name);
      if (typeof feelAll === 'function') { var fa = feelAll() || {}; Object.keys(fa).forEach(function (k) { add(fa[k] && fa[k].n); }); }
    } catch (e) {}
    return out;
  }
  function refreshUser() {
    var l = userList(), sig = l.length + ':' + l.join('').length;
    if (sig === userSig) return;
    userSig = sig; memo.clear();
    var u = Array.from(new Set(l)).sort(function (a, b) { return b.length - a.length; });
    USER = u.length ? { re: new RegExp(u.map(esc).join('|'), 'g'), list: u } : null;
  }
  function protect(s) {
    if (!USER) return { s: s, k: null };
    var keep = [];
    var p = s.replace(USER.re, function (m) { keep.push(m); return U0 + (keep.length - 1) + U1; });
    return { s: p, k: keep.length ? keep : null };
  }
  function restore(s, k) { return k ? s.replace(/\uE000(\d+)\uE001/g, function (_, i) { return k[+i]; }) : s; }

  var SP = { '游': 'Swim', '騎': 'Bike', '跑': 'Run', '肌': 'Strength', '休': 'Rest', '其': 'Other', '鐵': 'Tri', '賽': 'Race' };
  var WD = { '日': 'Sun', '一': 'Mon', '二': 'Tue', '三': 'Wed', '四': 'Thu', '五': 'Fri', '六': 'Sat' };
  function punct(s) {
    return s.replace(/（/g, ' (').replace(/）/g, ')').replace(/，/g, ', ').replace(/：/g, ': ').replace(/、/g, ', ').replace(/。/g, '. ').replace(/；/g, '; ').replace(/！/g, '! ').replace(/？/g, '? ').replace(/[「」]/g, '"').replace(/｜/g, ' | ').replace(/＝/g, ' = ').replace(/＋/g, '+')
      .replace(/ {2,}/g, ' ').replace(/\( /g, '(').replace(/ ([),.;:!?])/g, '$1').replace(/\)(?=[^\s),.;:!?])/g, ') ').trim();
  }
  function units(s) {
    return s.replace(/(^|\s)([游騎跑肌休其鐵賽]) · /g, function (_, a, b) { return a + SP[b] + ' · '; }).replace(/（([日一二三四五六])）/g, function (_, d) { return ' (' + WD[d] + ')'; })
      .replace(/(\d+)時(\d+)分/g, '$1h$2m').replace(/(\d+)分(\d+)秒/g, '$1m$2s').replace(/(\d+) ?小時 ?(\d+) ?分/g, '$1 h $2 min')
      .replace(/(\d+) ?分鐘/g, '$1 min').replace(/(\d+) ?分(?![\u3400-\u9fff])/g, '$1 min').replace(/(\d+) ?秒(?![\u3400-\u9fff])/g, '$1 s').replace(/(\d+) ?小時/g, '$1 h').replace(/(\d+) ?時(?![\u3400-\u9fff])/g, '$1 h')
      .replace(/(\d+) ?堂/g, '$1 sessions').replace(/(\d+) ?筆/g, '$1').replace(/(\d+) ?組/g, '$1 sets').replace(/(\d+) ?天/g, '$1 days').replace(/(\d+) ?次/g, '$1×').replace(/(\d+) ?週/g, '$1 wk').replace(/(\d+) ?趟/g, '$1 lengths');
  }
  // 頭尾都是變數的短樣板（例如「{0}平均 {1}」）很容易誤套到一整句：變數裡如果有句子或比樣板還多的中文，就不算對上
  function accept(p, r, depth) {
    if (!p.loose) return true;
    // 變數裡的中文必須能完整翻出來（本身也是一個樣板或固定字串），才算真的對上
    for (var i = 1; i < r.length; i++) { var c = (r[i] || '').trim(); if (HAN.test(c) && (depth > 3 || HAN.test(tr(c, (depth || 0) + 1)))) return false; }
    return true;
  }
  var memo = new Map();
  function tr(s, depth) {
    if (!s || !HAN.test(s)) return s;
    if (memo.has(s)) return memo.get(s);
    var out = tr0(s, depth || 0);
    if (memo.size > 20000) memo.clear();
    memo.set(s, out); return out;
  }
  function fill(p, r, depth) {
    var caps = []; for (var q = 0; q < p.order.length; q++) caps[p.order[q]] = tr((r[q + 1] || '').trim(), depth + 1);
    if (CUSTOM[p.k]) return CUSTOM[p.k](caps);
    return p.t.replace(/\{(\d+)\}/g, function (_, d) { return caps[+d] != null ? caps[+d] : ''; });
  }
  function tr0(s, depth) {
    var e = exact.get(s);
    if (e !== undefined) return e === '-' ? s : e;
    var m = s.match(/^([游騎跑肌休其鐵賽]) · (.*)$/);
    if (m) return SP[m[1]] + ' · ' + tr(m[2], depth + 1);
    var sp2 = s.replace(/(^|\s)([游騎跑肌休其鐵賽]) · /g, function (_, a, b) { return a + SP[b] + ' · '; });
    if (sp2 !== s) return tr(sp2, depth + 1);
    if (depth < 5) {
      var seen = {};
      for (var i = 0; i < s.length; i++) {
        var ch = s[i]; if (seen[ch] || !HAN.test(ch)) continue; seen[ch] = 1;
        var list = pats.get(ch); if (!list) continue;
        for (var j = 0; j < list.length; j++) { var p = list[j]; if (s.indexOf(p.need) < 0) continue; var r = p.re.exec(s); if (r && accept(p, r, depth)) return fill(p, r, depth); }
      }
      // 好幾段用「·」或「｜」接起來的文字：一段一段翻
      var sep = s.indexOf(' · ') > 0 ? ' · ' : s.indexOf('｜') > 0 ? '｜' : null;
      if (sep) { var parts = s.split(sep), outp = parts.map(function (x) { return tr(x.trim(), depth + 1); }); if (outp.join() !== parts.map(function (x) { return x.trim(); }).join()) return outp.join(sep === '｜' ? ' | ' : ' · '); }
    }
    var w = s;
    for (var k = 0; k < inner.length && HAN.test(w); k++) { var ip = inner[k]; ip.re.lastIndex = 0; if (ip.re.test(w)) { ip.re.lastIndex = 0; w = w.replace(ip.re, function () { return ' ' + fill(ip, arguments, depth) + ' '; }); } }
    w = units(w);
    if (FRAG && HAN.test(w)) w = w.replace(FRAG, function (x) { var v = exact.get(x); return v && v !== '-' ? ' ' + v + ' ' : x; });
    if (w === s) return s;
    return HAN.test(w.replace(/\uE000\d+\uE001/g, '')) ? w.replace(/ {2,}/g, ' ').trim() : punct(w);
  }
  function trText(s) { refreshUser(); var p = protect(s); return restore(tr(p.s), p.k); }
  window.tr18n = function (s) { return trText(String(s)); };


  var SKIP = { SCRIPT: 1, STYLE: 1, TEXTAREA: 1, NOSCRIPT: 1, CODE: 1 };
  var done = new WeakMap();
  function okParent(el) { return el && !SKIP[el.nodeName] && !(el.closest && el.closest('[translate="no"],.notranslate,[contenteditable="true"]')); }
  function doText(n) {
    var v = n.nodeValue; if (!v || !HAN.test(v) || done.get(n) === v || !okParent(n.parentElement)) return;
    var lead = v.match(/^\s*/)[0], trail = v.match(/\s*$/)[0], core = v.trim().replace(/\s+/g, ' ');
    var out = trText(core);
    if (out !== core) { var nv = lead + out + trail; n.nodeValue = nv; done.set(n, nv); } else done.set(n, v);
  }
  var INLINE = { B: 1, STRONG: 1, SMALL: 1, SPAN: 1, I: 1, EM: 1, CODE: 1, SUP: 1, SUB: 1 };
  function matchFull(str) {
    var e = exact.get(str); if (e !== undefined && e !== '-') return { t: e, caps: [], order: [] };
    var seen = {};
    for (var i = 0; i < str.length; i++) {
      var ch = str[i]; if (seen[ch] || !HAN.test(ch)) continue; seen[ch] = 1;
      var list = pats.get(ch); if (!list) continue;
      for (var j = 0; j < list.length; j++) { var p = list[j]; if (str.indexOf(p.need) < 0) continue; var r = p.re.exec(str); if (r && accept(p, r, 0)) return { p: p, r: r }; }
    }
    return null;
  }
  function doMixed(el) {
    if (!okParent(el)) return false;
    var kids = el.childNodes, hasEl = false, hanText = false;
    for (var i = 0; i < kids.length; i++) {
      var k = kids[i];
      if (k.nodeType === 1) { if (!INLINE[k.nodeName]) return false; hasEl = true; }
      else if (k.nodeType === 3) { if (HAN.test(k.nodeValue)) hanText = true; }
      else return false;
    }
    if (!hasEl || !hanText) return false;
    var full = '', els = [];
    for (var j = 0; j < kids.length; j++) { var c = kids[j]; if (c.nodeType === 1) { els.push(c); full += c.textContent; } else full += c.nodeValue; }
    var core = full.replace(/\s+/g, ' ').trim();
    refreshUser(); var pr = protect(core); if (pr.k) return false;
    var m = matchFull(core); if (!m || !m.p) return false;
    var p = m.p, r = m.r, caps = [], elOf = {};
    for (var q = 0; q < p.order.length; q++) {
      var cap = (r[q + 1] || '').trim(), hit = -1;
      for (var x = 0; x < els.length; x++) if (els[x] && els[x].textContent.replace(/\s+/g, ' ').trim() === cap && cap) { hit = x; break; }
      if (hit >= 0) { elOf[p.order[q]] = els[hit]; els[hit] = null; caps[p.order[q]] = ''; }
      else { if (/[<>]/.test(cap)) return false; caps[p.order[q]] = tr(cap, 1); }
    }
    if (els.some(function (x) { return x; })) return false; // 有子元素對不上變數：不動
    if (CUSTOM[p.k]) return false;
    var frag = document.createDocumentFragment();
    p.t.split(/(\{\d+\})/).forEach(function (piece, i) {
      if (i % 2) { var d = +piece.slice(1, -1); if (elOf[d]) frag.appendChild(elOf[d]); else if (caps[d]) frag.appendChild(document.createTextNode(caps[d])); }
      else if (piece) frag.appendChild(document.createTextNode(piece));
    });
    var lead = /^\s/.test(full) ? ' ' : '', trail = /\s$/.test(full) ? ' ' : '';
    while (el.firstChild) el.removeChild(el.firstChild);
    if (lead) el.appendChild(document.createTextNode(lead));
    el.appendChild(frag);
    if (trail) el.appendChild(document.createTextNode(trail));
    for (var z = 0; z < el.childNodes.length; z++) if (el.childNodes[z].nodeType === 3) done.set(el.childNodes[z], el.childNodes[z].nodeValue);
    return true;
  }
  var ATTRS = ['title', 'placeholder', 'aria-label', 'alt'];
  function doAttrs(el) {
    if (!el.getAttribute || !okParent(el)) return;
    for (var i = 0; i < ATTRS.length; i++) { var a = el.getAttribute(ATTRS[i]); if (a && HAN.test(a)) { var o = trText(a.replace(/\s+/g, ' ').trim()); if (o !== a) el.setAttribute(ATTRS[i], o); } }
    if (el.nodeName === 'INPUT' && /^(button|submit|reset)$/i.test(el.type) && HAN.test(el.value)) el.value = trText(el.value);
  }
  function doTree(root) {
    if (root.nodeType === 3) { if (root.parentElement && doMixed(root.parentElement)) return; return doText(root); }
    if (root.nodeType !== 1 && root.nodeType !== 9 && root.nodeType !== 11) return;
    if (root.nodeType === 1) { if (SKIP[root.nodeName]) return; doAttrs(root); }
    // 先處理被行內標籤切開的整句，再處理剩下的文字節點
    if (root.nodeType === 1) doMixed(root);
    var ew = document.createTreeWalker(root, 1, null), en;
    while ((en = ew.nextNode())) doMixed(en);
    var w = document.createTreeWalker(root, 5, null), n;
    while ((n = w.nextNode())) { if (n.nodeType === 3) doText(n); else doAttrs(n); }
  }
  var mo = new MutationObserver(function (list) {
    for (var i = 0; i < list.length; i++) {
      var r = list[i];
      if (r.type === 'characterData') doText(r.target);
      else if (r.type === 'attributes') doAttrs(r.target);
      else for (var j = 0; j < r.addedNodes.length; j++) doTree(r.addedNodes[j]);
    }
  });
  mo.observe(document.documentElement, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ATTRS });
  document.addEventListener('DOMContentLoaded', function () { doTree(document.documentElement); });
  doTree(document.documentElement);

  // 原生對話框
  ['alert', 'confirm', 'prompt'].forEach(function (k) { var o = window[k]; if (!o) return; window[k] = function (m) { var a = [].slice.call(arguments); if (typeof m === 'string') a[0] = trText(m); return o.apply(window, a); }; });

  // Chart.js 畫在 canvas 上的字：圖例、座標軸、提示框
  function trDeep(o, d) {
    if (!o || d > 6 || typeof o !== 'object') return;
    for (var k in o) {
      if (!Object.prototype.hasOwnProperty.call(o, k)) continue;
      var v = o[k];
      if (typeof v === 'string') { if (HAN.test(v)) o[k] = trText(v); }
      else if (Array.isArray(v)) { for (var i = 0; i < v.length; i++) { if (typeof v[i] === 'string' && HAN.test(v[i])) v[i] = trText(v[i]); else if (v[i] && typeof v[i] === 'object' && k !== 'data') trDeep(v[i], d + 1); } }
      else if (typeof v === 'function' && /^(label|title|footer|beforeLabel|afterLabel|afterBody|beforeBody|afterTitle|callback|generateLabels)$/.test(k) && !v.__tr) {
        (function (fn, key) { var w = function () { var r = fn.apply(this, arguments); if (typeof r === 'string') return trText(r); if (Array.isArray(r)) return r.map(function (x) { return typeof x === 'string' ? trText(x) : (x && typeof x.text === 'string' ? Object.assign(x, { text: trText(x.text) }) : x); }); return r; }; w.__tr = 1; o[key] = w; })(v, k);
      }
      else if (v && typeof v === 'object' && !(v instanceof Node) && k !== '_meta' && k !== 'chart') trDeep(v, d + 1);
    }
  }
  function hookChart() {
    var C = window.Chart; if (!C || C.__tr) return;
    var T = function (ctx, cfg) { try { trDeep(cfg, 0); } catch (e) {} return Reflect.construct(C, [ctx, cfg], new.target || T); };
    T.prototype = C.prototype; Object.setPrototypeOf(T, C); T.__tr = 1;
    var up = C.prototype.update; C.prototype.update = function () { try { trDeep(this.config && this.config.data, 0); } catch (e) {} return up.apply(this, arguments); };
    window.Chart = T;
  }
  hookChart();
  // 分享貼圖等直接畫在 canvas 上的字（量字寬也要用同一個翻譯，排版才會對）
  try {
    var P = CanvasRenderingContext2D.prototype;
    ['fillText', 'strokeText', 'measureText'].forEach(function (k) { var o = P[k]; P[k] = function (txt) { if (typeof txt === 'string' && HAN.test(txt)) { var a = [].slice.call(arguments); a[0] = trText(txt); return o.apply(this, a); } return o.apply(this, arguments); }; });
  } catch (e) {}
})();
