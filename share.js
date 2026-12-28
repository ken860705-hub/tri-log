// 分享貼圖：像 Strava 一樣做出透明背景的數據圖，可以複製貼到 IG 限動、分享或下載
const SHARE_STYLES = [['stats', '數據'], ['route', '路線＋數據'], ['line', '只有路線']];
function shareStats(a) {
  const p = paceOf(a), t = a.moving, hm = t >= 3600 ? `${Math.floor(t / 3600)}h ${Math.round(t % 3600 / 60)}m` : `${Math.floor(t / 60)}m ${t % 60}s`, out = [];
  if (a.distance) out.push(['距離', a.sport === 'swim' ? `${a.distance.toLocaleString()} m` : `${(a.distance / 1000).toFixed(2)} km`]);
  if (a.sport === 'run' && p && !badDistance(a)) out.push(['配速', `${mmss(p)} /km`]);
  else if (a.sport === 'swim' && p && !badDistance(a)) out.push(['配速', `${mmss(p)} /100m`]);
  else if (a.sport === 'bike' && (a.np || a.avgW)) out.push(['平均功率', `${a.avgW || a.np} W`]);
  else if (a.sport === 'bike' && a.distance && t) out.push(['均速', `${(a.distance / t * 3.6).toFixed(1)} km/h`]);
  out.push(['時間', hm]);
  if (a.sport === 'bike' && a.elev > 50 && out.length < 4) out.push(['爬升', `${a.elev} m`]);
  return out;
}
let SHARE_LOGO = null;
function shareLogo() { if (SHARE_LOGO) return Promise.resolve(); SHARE_LOGO = new Image(); SHARE_LOGO.src = 'brand/trilog-logo-white.svg'; return SHARE_LOGO.decode().catch(() => {}); }
function drawShare(cv, a, style) {
  const W = 1080, H = 1350, x = cv.getContext('2d'); cv.width = W; cv.height = H; x.clearRect(0, 0, W, H);
  const rt = S.an?.[a.id]?.route, pts = rt ? decPoly(rt.e) : null, st = shareStats(a);
  const F = "'Barlow Condensed', 'Noto Sans TC', 'PingFang TC', sans-serif";
  x.fillStyle = '#fff'; x.textAlign = 'center'; x.shadowColor = 'rgba(0,0,0,.35)'; x.shadowBlur = 12;
  const drawRoute = (cx, cy, bw, bh, lw) => {
    if (!pts?.length) return false;
    const k = Math.cos(pts[0][0] * Math.PI / 180), xs = pts.map(q => q[1] * k), ys = pts.map(q => -q[0]);
    const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys), sc = Math.min(bw / (x1 - x0 || 1), bh / (y1 - y0 || 1));
    const ox = cx - (x0 + x1) / 2 * sc, oy = cy - (y0 + y1) / 2 * sc;
    x.save(); x.lineWidth = lw; x.lineJoin = x.lineCap = 'round'; x.strokeStyle = '#C5F800';
    x.beginPath(); xs.forEach((v, i) => i ? x.lineTo(ox + v * sc, oy + ys[i] * sc) : x.moveTo(ox + v * sc, oy + ys[i] * sc)); x.stroke(); x.restore();
    return true;
  };
  const fit = (t, size, max) => { let z = size; x.font = `700 ${z}px ${F}`; while (x.measureText(t).width > max && z > 30) { z -= 4; x.font = `700 ${z}px ${F}`; } };
  const brand = y => { // 品牌 Logo（白字版，保留螢光綠圓點）；圖還沒載入時退回文字
    x.save(); x.shadowBlur = 8; const L = SHARE_LOGO;
    if (L && L.complete && L.naturalWidth) { const w = 260, h = w * L.naturalHeight / L.naturalWidth; x.drawImage(L, W / 2 - w / 2, y - h / 2 - 6, w, h); }
    else { x.fillStyle = '#fff'; x.font = `700 44px ${F}`; x.textAlign = 'center'; x.fillText('trilog', W / 2, y + 6); }
    x.restore(); };
  if (style === 'stats') {
    let y = (H - st.length * 230 - 80) / 2 + 60;
    for (const [k, v] of st) { x.font = `500 40px ${F}`; x.fillText(k, W / 2, y); fit(v, 118, W - 120); x.fillText(v, W / 2, y + 112); y += 230; }
    brand(y + 30);
  } else if (style === 'route') {
    const has = drawRoute(W / 2, 420, 760, 520, 12);
    const per = st.length === 4 ? 2 : st.length, rows = Math.ceil(st.length / per), cw = W / per, y0 = has ? 820 : 480;
    st.forEach(([k, v], i) => { const cx = cw * (i % per) + cw / 2, y = y0 + Math.floor(i / per) * 170; x.font = `500 36px ${F}`; x.fillText(k, cx, y); fit(v, 84, cw - 40); x.fillText(v, cx, y + 88); });
    brand(y0 + rows * 170 + 70);
  } else {
    const has = drawRoute(W / 2, 560, 860, 820, 16);
    if (!has) { x.font = `600 48px ${F}`; x.fillText('這筆沒有 GPS 路線', W / 2, 560); }
    fit(st.map(s => s[1]).join('  ·  '), 56, W - 120); x.fillText(st.map(s => s[1]).join('  ·  '), W / 2, 1120); brand(1230);
  }
}
async function openShare(id) {
  const a = S.acts.find(x => String(x.id) === String(id)); if (!a) return;
  try { await document.fonts?.load("700 80px 'Barlow Condensed'"); } catch {}
  await shareLogo();
  const hasRoute = !!S.an?.[a.id]?.route;
  let style = hasRoute ? 'route' : 'stats';
  openSheet(`<div class="grab"></div><h3>分享貼圖</h3><p class="small muted" style="line-height:1.6">透明背景，可以直接貼在 IG 限動或照片上。</p>
    <div class="filters" id="shStyles">${SHARE_STYLES.filter(([k]) => hasRoute || k === 'stats').map(([k, n]) => `<button data-sh="${k}" class="${k === style ? 'on' : ''}">${n}</button>`).join('')}</div>
    <div class="sh-prev"><canvas id="shCv"></canvas></div>
    <div class="row-btns"><button class="btn" id="shCopy">複製</button><button class="btn ghost" id="shShare">分享</button><button class="btn ghost" id="shSave">下載</button><button class="btn ghost" data-close>關閉</button></div>
    <p class="small muted" style="line-height:1.6">IG 限動：按「複製」→ 打開 IG 限動選好照片 → 點文字框長按「貼上」。</p>`);
  const cv = $('#shCv'), draw = () => drawShare(cv, a, style); draw();
  $('#shStyles').onclick = e => { const b = e.target.closest('[data-sh]'); if (!b) return; style = b.dataset.sh; document.querySelectorAll('#shStyles button').forEach(x => x.classList.toggle('on', x === b)); draw(); };
  const blob = () => new Promise(ok => cv.toBlob(ok, 'image/png'));
  const name = `TRILOG-${a.date}.png`;
  $('#shCopy').onclick = async () => {
    try { await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob() })]); toast('已複製，到 IG 限動貼上就好'); }
    catch { toast('這個瀏覽器不能複製圖片，請改用「分享」或「下載」'); }
  };
  $('#shShare').onclick = async () => {
    const f = new File([await blob()], name, { type: 'image/png' });
    if (navigator.canShare?.({ files: [f] })) { try { await navigator.share({ files: [f] }); } catch {} } else toast('這個瀏覽器不能直接分享，請改用「下載」');
  };
  $('#shSave').onclick = async () => { const u = URL.createObjectURL(await blob()), l = document.createElement('a'); l.href = u; l.download = name; l.click(); setTimeout(() => URL.revokeObjectURL(u), 3000); };
}
