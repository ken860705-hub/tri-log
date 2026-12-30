/* ---------- 會員方案頁（只在測試環境、管理員預覽，或之後正式啟用時才會出現） ----------
   目前方案、月繳／年繳、功能比較、到期日、使用額度、升級、訂閱管理、優惠碼、常見問題。
   價格、功能、上限全部來自 TL_MEMBER（預設值＋管理後台設定），這裡不寫死任何數字。 */
(function () {
  'use strict';
  const M = () => window.TL_MEMBER;
  const EN = () => window.LANG === 'en', T = (zh, en) => EN() ? en : zh; // 會員方案頁直接寫好中英文（不靠自動翻譯）
  const fz = f => EN() ? f.en : f.zh, lz = L => EN() ? L.en : L.zh, uz = u => EN() ? ({ 次: '', 組: '', 天: ' days', 場: '', 人: '' }[u] ?? '') : ' ' + u;
  const fmtD = t => { const d = new Date(typeof t === 'number' ? t : Date.parse(t)); return isNaN(d) ? '' : `${d.getFullYear()}/${d.getMonth() + 1}/${d.getDate()}`; };
  const toMs = v => v == null ? null : typeof v === 'number' ? v : typeof v === 'string' ? Date.parse(v) : v.toMillis ? v.toMillis() : v.seconds ? v.seconds * 1000 : null;
  const money = (n, cur = 'TWD') => n == null ? '—' : n === 0 ? T('免費', 'Free') : `NT$${Number(n).toLocaleString()}`;
  const ST_ZH = { free: '免費', trialing: '試用中', active: '使用中', past_due: '付款失敗（寬限期）', canceled: '已取消，用到期末', expired: '已到期', gifted: '贈送' };
  const ST_EN = { free: 'Free', trialing: 'Trial', active: 'Active', past_due: 'Payment failed (grace period)', canceled: 'Canceled, active until period end', expired: 'Expired', gifted: 'Gift' };
  const stTxt = k => (EN() ? ST_EN : ST_ZH)[k] || k;
  const FAQ_EN = [
    ['Do existing members have to pay?', 'Accounts created before membership plans launched keep every feature they could already use, free, with no expiry.'],
    ["What if I don't renew?", 'You go back to the free plan. All your training records, plans and analysis stay; only PRO features pause.'],
    ['Can I be an athlete and a coach?', 'Yes. Athlete and coach plans are separate, and switching roles never affects the other side.'],
    ['If my coach pays, do I need to pay?', "No. For sessions from a paying coach you get per-set comparison and other collaboration features; your own other PRO features are separate."],
    ['What happens if I remove my coach?', "Your training data and the sessions already sent stay. That coach immediately loses access to your data, and the features that came with them stop."],
    ['Is payment safe?', "Payments aren't open yet. Later they'll go through a Taiwan payment provider, Apple or Google; the site never stores your card details."],
  ];
  const FAQ = [
    ['已經在用的人要付費嗎？', '會員方案推出前就註冊的帳號，原本能用的功能全部保留，不用付費，也不會自動到期。'],
    ['不續訂會怎樣？', '回到免費方案。所有訓練紀錄、課表、分析資料都會保留，只是 PRO 功能暫停。'],
    ['可以同時是選手和教練嗎？', '可以。選手方案和教練方案分開計算，切換身份不會影響另一邊的資料或方案。'],
    ['教練付費，學生要付費嗎？', '不用。付費教練派的課表，學生可以使用逐組比對等協作功能；學生自己的其他 PRO 功能另外計算。'],
    ['解除教練關係會怎樣？', '你的訓練資料和已派的課表都保留；那位教練立刻不能再看你的資料，由他帶來的協作功能也會停止。'],
    ['付款安全嗎？', '目前還沒有開放付款。之後會用台灣第三方金流、Apple 或 Google 的付款，網站不會存你的信用卡資料。'],
  ];
  let side = 'athlete', cycle = 'month', promo = null, busy = false;

  function quotaRows(sd) {
    const m = M(), keys = Object.entries(m.LIMITS).filter(([, v]) => (m.FEAT[v.feature]?.side || 'athlete') === sd);
    const rows = keys.map(([k, L]) => {
      const lim = m.limit(k), unitMonth = /_month$/.test(k);
      const cur = k === 'races' ? (window.cfg?.().races || []).filter(r => r.date >= window.todayStr?.()).length : k === 'students' ? (window.ACCT_STUDENT_COUNT ?? null) : unitMonth ? m.used(k) : null;
      if (m.FEAT[L.feature]?.status === 'future') return `<div class="mb-q"><span>${lz(L)}</span><b class="muted">${T('即將推出', 'Coming soon')}</b></div>`;
      const pct = lim && cur != null ? Math.min(100, cur / lim * 100) : 0;
      return `<div class="mb-q"><span>${lz(L)}</span><b>${lim == null ? T('不限', 'Unlimited') : cur == null ? `${lim}${uz(L.unit)}` : `${cur} / ${lim}${uz(L.unit)}`}</b>${lim != null && cur != null ? `<i class="mb-bar"><i style="width:${pct}%"></i></i>` : ''}</div>`;
    });
    return rows.join('');
  }
  function planCard(p, cur) {
    const m = M(), on = cur.id === p.id, price = p.price?.[cycle], pr = promo && price ? m.promoPrice(promo, p.id, cycle) : null;
    const top = p.features.filter(f => m.FEAT[f] && !(m.PLANS_DEFAULT[m.FREE_PLAN[p.side]].features || []).includes(f) || p.id === m.FREE_PLAN[p.side]).slice(0, 7);
    const lim = Object.entries(p.limits || {}).filter(([k]) => m.LIMITS[k] && m.FEAT[m.LIMITS[k].feature]?.status !== 'future').map(([k, v]) => `${lz(m.LIMITS[k])}${T('：', ': ')}${v == null ? T('不限', 'Unlimited') : v + uz(m.LIMITS[k].unit)}`);
    const save = p.price?.month && p.price?.year ? Math.round((1 - p.price.year / (p.price.month * 12)) * 100) : 0;
    const isPaid = (p.price?.month || 0) > 0;
    return `<div class="mb-plan${on ? ' on' : ''}${isPaid ? ' paid' : ''}">
      <div class="mb-plan-h"><b>${p.name}</b>${on ? `<span class="mb-cur">${T('目前方案', 'Current')}</span>` : ''}</div>
      <div class="mb-price">${pr?.ok && pr.price !== price ? `<s class="muted">${money(price)}</s> ` : ''}<b>${money(pr?.ok ? pr.price : price)}</b>${isPaid ? `<small>${cycle === 'year' ? T('／年', '/yr') : T('／月', '/mo')}</small>` : ''}${cycle === 'year' && save > 0 && isPaid ? `<span class="mb-save">${T('省', 'Save')} ${save}%</span>` : ''}</div>
      ${pr?.ok && pr.freeDays ? `<p class="small" style="margin:4px 0 0;color:var(--accent)">${T(`優惠碼加送 ${pr.freeDays} 天`, `Promo adds ${pr.freeDays} days`)}</p>` : ''}
      ${p.trialDays > 0 && isPaid ? `<p class="small muted" style="margin:4px 0 0">${T(`可免費試用 ${p.trialDays} 天`, `${p.trialDays}-day free trial`)}</p>` : ''}
      <ul class="mb-feats">${lim.map(x => `<li>${x}</li>`).join('')}${top.filter(f => m.FEAT[f].status !== 'future').slice(0, 6).map(f => `<li>${fz(m.FEAT[f])}</li>`).join('')}</ul>
      ${on ? '' : isPaid ? `<button class="btn mb-buy" data-mb-buy="${p.id}"${busy ? ' disabled' : ''}>${m.state().sandbox ? T('升級（測試，不會扣款）', 'Upgrade (test, no charge)') : T('升級', 'Upgrade')}</button>` : ''}
    </div>`;
  }
  function compare(sd) {
    const m = M(), plans = Object.values(m.state().plans).filter(p => p.side === sd && p.enabled !== false && !p.reserved).sort((a, b) => (a.order || 0) - (b.order || 0));
    const feats = m.FEATURES.filter(f => f.side === sd && plans.some(p => p.features.includes(f.id)));
    return `<div class="mb-cmp-wrap"><table class="tight mb-cmp"><tr><th>${T('功能', 'Feature')}</th>${plans.map(p => `<th>${p.name.replace(/^(ATHLETE|COACH) /, '')}</th>`).join('')}</tr>
      ${feats.map(f => `<tr class="${f.status === 'future' ? 'fut' : ''}"><td>${fz(f)}${f.status === 'future' ? ` <small class="muted">${T('即將推出', 'Coming soon')}</small>` : f.status === 'partial' ? ` <small class="muted">${T('基本版', 'Basic')}</small>` : ''}</td>${plans.map(p => { const has = p.features.includes(f.id), lk = Object.keys(m.LIMITS).find(k => m.LIMITS[k].feature === f.id), lv = lk ? p.limits?.[lk] : undefined; return `<td>${!has ? '<span class="muted">—</span>' : lk && lv != null ? `${lv}${uz(m.LIMITS[lk].unit)}${/_month$/.test(lk) ? T('／月', '/mo') : ''}` : '✓'}</td>`; }).join('')}</tr>`).join('')}</table></div>`;
  }
  function render() {
    const m = M(); if (!m) return;
    const s = m.state(), cur = m.plan(side), sub = s.subs?.[side], legacy = m.legacy();
    const plans = Object.values(s.plans).filter(p => p.side === side && p.enabled !== false && !p.reserved).sort((a, b) => (a.order || 0) - (b.order || 0));
    const end = toMs(sub?.endsAt), active = m.subActive(sub);
    const badge = s.sandbox ? `<span class="mb-badge">${T('測試環境', 'Test environment')}</span>` : s.preview ? `<span class="mb-badge">${T('管理員預覽', 'Admin preview')}</span>` : '';
    const html = `<div class="grab"></div><h3 translate="no">${T('會員方案', 'Membership')} ${badge}</h3>
      ${s.flags.maintenance_mode ? `<div class="banner">${T('會員服務維護中。訓練紀錄、課表、分析都可以照常使用。', 'Membership is under maintenance. Training, plans and analysis work as usual.')}</div>` : ''}
      <div class="seg3 seg2" id="mbSide" translate="no">${[['athlete', T('選手', 'Athlete')], ['coach', T('教練', 'Coach')]].map(([k, n]) => `<button data-mb-side="${k}" class="${side === k ? 'on' : ''}">${n}</button>`).join('')}</div>
      <div class="card mb-now" translate="no">
        <div class="mb-now-h"><div><small class="muted">${side === 'athlete' ? T('目前選手方案', 'Current athlete plan') : T('目前教練方案', 'Current coach plan')}</small><b>${cur.name}</b></div><span class="chip">${active ? stTxt(sub.status) : legacy ? T('既有用戶', 'Existing member') : T('免費', 'Free')}</span></div>
        ${legacy ? `<p class="small" style="margin:8px 0 0;line-height:1.6">${T('你在會員方案推出前就開始使用，原本能用的功能全部保留，不會到期。', 'You started before membership plans launched, so everything you could already use stays, with no expiry.')}</p>` : ''}
        ${active && end ? `<p class="small muted" style="margin:8px 0 0">${sub.status === 'canceled' ? T('用到', 'Active until') : sub.status === 'trialing' ? T('試用到', 'Trial until') : T('下次續訂', 'Renews')} ${fmtD(end)}${sub.test ? T('（測試訂閱）', ' (test subscription)') : ''}</p>` : ''}
        ${sub?.status === 'expired' ? `<p class="small muted" style="margin:8px 0 0">${T(`PRO 在 ${fmtD(end)} 到期，已回到免費方案；所有資料都保留。`, `PRO expired on ${fmtD(end)}. You're back on the free plan and all your data is kept.`)}</p>` : ''}
        <div class="mb-qs">${quotaRows(side)}</div>
        ${active && sub.status !== 'canceled' && s.sandbox ? `<div class="row-btns" style="margin:10px 0 0"><button class="btn ghost" id="mbCancel">${T('取消訂閱（用到期末）', 'Cancel (keep until period end)')}</button></div>` : active && sub.status === 'canceled' && s.sandbox ? `<div class="row-btns" style="margin:10px 0 0"><button class="btn ghost" id="mbResume">${T('恢復續訂', 'Resume')}</button></div>` : ''}
      </div>
      <div class="mb-cyc" translate="no"><div class="seg3 seg2" id="mbCycle">${[['month', T('月繳', 'Monthly')], ['year', T('年繳', 'Yearly')]].map(([k, n]) => `<button data-mb-cycle="${k}" class="${cycle === k ? 'on' : ''}">${n}</button>`).join('')}</div></div>
      <div class="mb-plans" translate="no">${plans.map(p => planCard(p, cur)).join('')}</div>
      <div class="mb-promo" translate="no"><input id="mbPromo" placeholder="${T('優惠碼', 'Promo code')}" value="${promo?.code || ''}" autocapitalize="characters" autocomplete="off"><button class="btn ghost" id="mbPromoGo">${T('套用', 'Apply')}</button></div>
      <p class="small muted" id="mbPromoMsg" style="margin:6px 0 0" translate="no">${promo ? T(`已套用 ${promo.code}`, `Applied ${promo.code}`) : ''}</p>
      <div translate="no"><h2 class="sh">${T('功能比較', 'Compare plans')}</h2>${compare(side)}
      <h2 class="sh">${T('常見問題', 'FAQ')}</h2><div class="mb-faq">${(EN() ? FAQ_EN : FAQ).map(([q, a]) => `<details><summary>${q}</summary><p>${a}</p></details>`).join('')}</div>
      <p class="small muted" style="line-height:1.6">${s.sandbox ? T('這是測試環境：按升級只會產生測試訂閱，不會扣款，也不會連到任何金流。', 'This is a test environment: upgrading only creates a test subscription. No charge, no payment provider.') : T('目前還沒有開放付款。', "Payments aren't open yet.")}</p></div>
      <div class="row-btns"><button class="btn ghost" data-close>${T('關閉', 'Close')}</button></div>`;
    window.openSheet(html);
    bind();
  }
  function bind() {
    const $ = s => document.querySelector('#sheet ' + s);
    document.querySelectorAll('#sheet [data-mb-side]').forEach(b => b.onclick = () => { side = b.dataset.mbSide; render(); });
    document.querySelectorAll('#sheet [data-mb-cycle]').forEach(b => b.onclick = () => { cycle = b.dataset.mbCycle; render(); });
    $('#mbPromoGo') && ($('#mbPromoGo').onclick = async () => {
      const code = $('#mbPromo').value.trim().toUpperCase(); if (!code) { promo = null; return render(); }
      const p = await window.ACCT_PROMO_GET?.(code); const msg = $('#mbPromoMsg');
      if (!p) { promo = null; msg.textContent = T('找不到這個優惠碼', 'Promo code not found'); return; }
      const chk = M().promoPrice(p, side === 'athlete' ? 'athlete_pro' : 'coach_pro', cycle);
      if (!chk.ok) { msg.textContent = (EN() ? { expired: 'This code has expired', not_started: "This code isn't active yet", used_up: 'This code has been used up', wrong_plan: "This code doesn't apply to this plan", wrong_cycle: "This code doesn't apply to this billing cycle", inactive: 'This code is turned off' } : { expired: '優惠碼已過期', not_started: '優惠碼還沒開始', used_up: '優惠碼已經用完', wrong_plan: '這個優惠碼不能用在這個方案', wrong_cycle: '這個優惠碼不能用在這個繳費週期', inactive: '優惠碼已停用' })[chk.why] || T('優惠碼不能用', "This code can't be used"); return; }
      promo = p; render();
    });
    document.querySelectorAll('#sheet [data-mb-buy]').forEach(b => b.onclick = async () => {
      if (busy) return; busy = true; b.disabled = true; b.textContent = T('處理中…', 'Working…');
      try {
        const pv = M().PAY.provider(), sub = await pv.checkout({ planId: b.dataset.mbBuy, cycle, promo });
        await window.ACCT_MEMBER_SAVE_SUB(side, sub, promo ? `promo ${promo.code}` : '');
        window.toast?.(T(`已升級 ${M().state().plans[sub.plan].name}（測試，不會扣款）`, `Upgraded to ${M().state().plans[sub.plan].name} (test, no charge)`));
      } catch (e) { window.toast?.(e.message); }
      busy = false; render();
    });
    $('#mbCancel') && ($('#mbCancel').onclick = async () => { const s = M().state().subs[side]; const nx = await M().PAY.provider().cancel(s); await window.ACCT_MEMBER_SAVE_SUB(side, nx, 'cancel'); window.toast?.(T('已取消續訂，可以用到期末', 'Canceled. You keep PRO until the period ends')); render(); });
    $('#mbResume') && ($('#mbResume').onclick = async () => { const s = M().state().subs[side]; await window.ACCT_MEMBER_SAVE_SUB(side, { ...s, status: 'active', canceledAt: null }, 'resume'); window.toast?.(T('已恢復續訂', 'Renewal resumed')); render(); });
  }
  window.openMembership = (sd) => { if (!M()?.visible() && !M()?.state().preview) return window.toast?.(T('會員方案還沒開放', "Membership plans aren't open yet")); if (sd) side = sd; render(); };
  document.addEventListener('click', e => { const b = e.target.closest('[data-member-open]'); if (b) { e.preventDefault(); window.openMembership(b.dataset.memberOpen || 'athlete'); } });
})();
