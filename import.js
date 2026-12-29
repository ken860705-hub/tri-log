// 其他手錶：COROS、Polar、Apple Watch、Suunto、Wahoo… 上傳手錶的 FIT 檔，在這支手機上分析（檔案不會傳到別的地方）
const LS_SRC = 'trilog.source';
const fileSrc = () => { try { return localStorage.getItem(LS_SRC) === 'file'; } catch { return false; } };
const WATCHES = [
  ['coros', 'COROS', `<ol><li>打開 COROS App →「我的」→ 點一筆運動紀錄</li><li>右上角「⋯」→「匯出」→ 選 <b>.fit</b></li><li>存到「檔案」，回來按下面的「選擇檔案」</li></ol><p>也可以在電腦打開 COROS Training Hub，一次匯出很多筆。</p>`, 'COROS 一鍵連結要先向 COROS 申請 API，申請通過後就不用自己上傳。'],
  ['polar', 'Polar', `<ol><li>用瀏覽器打開 <b>flow.polar.com</b> 登入</li><li>點一筆訓練 → 右下角「匯出課程」→ 選 <b>FIT</b></li><li>回來按下面的「選擇檔案」</li></ol>`, 'Polar 一鍵連結要先建立 Polar AccessLink 應用程式（免費），建好後就不用自己上傳。'],
  ['apple', 'Apple Watch', `<ol><li>在 iPhone 安裝 <b>HealthFit</b> App（付費 App）</li><li>選一筆體能訓練 →「匯出」→ 選 <b>FIT</b> → 存到「檔案」</li><li>回來按下面的「選擇檔案」</li></ol><p>Apple 沒有開放網站直接讀取健康資料，只能先匯出檔案。</p>`, ''],
  ['garmin', 'Garmin 舊紀錄', `<ol><li>用瀏覽器打開 <b>connect.garmin.com</b> 登入</li><li>點一筆活動 → 右上角齒輪 →「匯出原始檔」（Export Original），會下載一個 .zip</li><li>回來按下面的「選擇檔案」，.zip 直接選就可以</li></ol><p>連結 Garmin 之後的新紀錄會自動同步，不用上傳；這裡只用來補連結以前的舊紀錄。</p>`, ''],
  ['other', 'Suunto、Wahoo、其他', `<ol><li>在手錶的 App 或網站找到「匯出」→ 選 <b>.fit</b></li><li>回來按下面的「選擇檔案」</li></ol><p>大部分手錶和碼錶都能匯出 FIT 檔。</p>`, ''],
];
function openWatchPicker(pre) {
  const gOld = pre === 'garmin';
  openSheet(`<div class="grab"></div><h3>${gOld ? '上傳 Garmin 舊紀錄' : '用其他手錶'}</h3><p class="small muted" style="line-height:1.7">${gOld ? '把 Garmin 的運動檔案（.fit 或 .zip）上傳，網站一樣會幫你分析功率、配速、心率區間、路線地圖。' : '不是 Garmin 也可以用：把手錶的運動檔案（.fit）上傳，網站一樣會幫你分析功率、配速、心率區間、路線地圖。'}</p>
    <div class="wpick">${WATCHES.filter(([k]) => gOld ? k === 'garmin' : k !== 'garmin').map(([k, n]) => `<button data-watch="${k}">${n}</button>`).join('')}</div>
    <div id="wHow" class="note" style="margin-top:12px;line-height:1.8">先選你的手錶，這裡會說明怎麼匯出。</div>
    <div class="row-btns"><button class="btn" id="wPick">選擇檔案（可以一次選很多個）</button><button class="btn ghost" data-close>關閉</button></div>
    <input type="file" id="wFile" accept=".fit,.FIT,.zip,application/octet-stream" multiple hidden>
    <div id="wProg" class="small muted" style="margin-top:10px;line-height:1.7"></div>
    <p class="small muted" style="line-height:1.7">🔒 檔案只在這支手機上分析${window.ACCT_BETA ? '，結果存在你的帳號，別人看不到' : ''}。</p>`);
  document.querySelectorAll('[data-watch]').forEach(b => b.onclick = () => {
    document.querySelectorAll('[data-watch]').forEach(x => x.classList.toggle('on', x === b));
    const w = WATCHES.find(x => x[0] === b.dataset.watch);
    $('#wHow').innerHTML = w[2] + (w[3] ? `<p class="small" style="color:#f0c46a">⏳ ${w[3]}</p>` : '');
  });
  if (gOld) document.querySelector('[data-watch="garmin"]')?.click();
  $('#wPick').onclick = () => $('#wFile').click();
  $('#wFile').onchange = e => importFiles([...e.target.files]);
}
let fitMod = null;
async function importFiles(files) {
  if (!files.length) return;
  const prog = $('#wProg'), btn = $('#wPick'); if (btn) btn.disabled = true;
  try { fitMod ||= await import('./scripts/analyze-fit.mjs'); }
  catch { if (prog) prog.textContent = '分析程式載入失敗，請檢查網路後再試。'; if (btn) btn.disabled = false; return; }
  const data = store.get(LS_GDATA, null) || { acts: [], well: [] }, have = new Map((data.acts || []).map(a => [a.id, a]));
  const an = window.ACCT_AN || (window.ACCT_AN = {});
  let ok = 0, dup = 0, bad = 0;
  for (let i = 0; i < files.length; i++) {
    const f = files[i]; if (prog) prog.textContent = `分析中 ${i + 1}/${files.length}：${f.name}`;
    try {
      const buf = await f.arrayBuffer(), acts = fitMod.summarize(buf);
      for (const a of acts) {
        if (have.has(a.id)) { dup++; continue; }
        have.set(a.id, a); ok++;
        if (!a.multi && ['bike', 'run', 'swim'].includes(a.sport)) {
          try { const r = fitMod.analyze(buf, a); an[a.id] = r; window.ACCT_PUT_AN?.(a.id, r); if (!a.np && r.np) a.np = r.np; } catch {}
        }
      }
    } catch { bad++; }
    await new Promise(r => setTimeout(r, 0));
  }
  const acts = [...have.values()].sort((a, b) => b.start.localeCompare(a.start));
  store.set(LS_GDATA, { ...data, acts, v: BROWSER_V, syncedAt: data.syncedAt || new Date().toISOString(), filesAt: new Date().toISOString() });
  if (!gKey()) { try { localStorage.setItem(LS_SRC, 'file'); } catch {} }
  await saveLocalAn();
  if (prog) prog.innerHTML = `✅ 新增 <b>${ok}</b> 筆${dup ? `，${dup} 筆已經有了` : ''}${bad ? `，<span style="color:#f08a8b">${bad} 個檔案讀不出來（請確認是 .fit）</span>` : ''}`;
  if (btn) btn.disabled = false;
  applyBrowserData(); renderAll();
  if (ok) toast(`已加入 ${ok} 筆訓練`);
}
// 沒有帳號版時，分析結果存在這支手機（IndexedDB）
const anDB = (mode, fn) => new Promise(res => { try { const r = indexedDB.open('trilog-an', 1); r.onupgradeneeded = () => r.result.createObjectStore('an'); r.onsuccess = () => { const tx = r.result.transaction('an', mode), q = fn(tx.objectStore('an')); tx.oncomplete = () => res(q?.result); tx.onerror = () => res(null); }; r.onerror = () => res(null); } catch { res(null); } });
const anKey = () => window.ACCT_UID || 'local';
const saveLocalAn = () => anDB('readwrite', st => st.put(window.ACCT_AN || {}, anKey()));
async function loadLocalAn() { if (window.ACCOUNT_READY && window.ACCT_BETA) return; window.ACCT_AN = await anDB('readonly', st => st.get('local')) || {}; }
