# 正式環境的情況（會員設定文件不存在／讀不到＝全部關閉）：畫面必須和更新前完全一樣
import asyncio, json as J, sys
exec(open('/tmp/land2/shoot.py').read().split("async def main():")[0])
async def main():
    ok = 0; n = 0
    def ck(name, c, x=''):
        nonlocal ok, n; n += 1; ok += bool(c); print(('  ✅ ' if c else '  ❌ ') + name + (f'  [{x}]' if x else ''))
    async with async_playwright() as pw:
        b = await pw.chromium.launch(executable_path='/usr/bin/google-chrome')
        e = Env(dict(student)); c = await e.ctx(b)
        await c.add_init_script("window.__FAKE_USER={uid:'me',displayName:'測試',email:'',photoURL:''}; localStorage.setItem('trilog.theme','dark');")
        p = await e.page(c); await p.goto(BASE); await p.wait_for_timeout(6000)
        st = await p.evaluate("({loaded:TL_MEMBER.state().loaded, off:TL_MEMBER.off(), enf:TL_MEMBER.enforcing(), q:TL_MEMBER.quotaOn(), vis:TL_MEMBER.visible(), admin:TL_MEMBER.state().isAdmin, all:TL_MEMBER.FEATURES.filter(f=>f.status!=='future').every(f=>TL_MEMBER.can(f.id)), lim:Object.keys(TL_MEMBER.LIMITS).every(k=>TL_MEMBER.limit(k)===null)})")
        ck('會員設定讀完、總開關關閉、不鎖、不限、不顯示會員畫面', st['loaded'] and st['off'] and not st['enf'] and not st['q'] and not st['vis'] and not st['admin'], st)
        ck('所有已存在的功能可用、所有額度不限', st['all'] and st['lim'])
        locks = 0
        for t in ['home', 'plan', 'log', 'stats', 'goal']:
            await p.click(f'nav.bottom [data-tab="{t}"]'); await p.wait_for_timeout(600)
            locks += await p.evaluate("document.querySelectorAll('.mb-lock, .mb-pro').length")
        for v in ['bike', 'run', 'swim', 'brick', 'ability', 'recovery', 'report']:
            await p.evaluate(f"PRO.view='{v}'; renderStats()"); await p.wait_for_timeout(300); locks += await p.evaluate("document.querySelectorAll('.mb-lock').length")
        ck('所有分頁、所有分析都沒有出現 PRO 鎖或標籤', locks == 0, locks)
        await p.evaluate("PRO.view='overview'; renderStats()"); await p.wait_for_timeout(300)
        ck('分析總覽的範圍按鈕和原本一樣（近 8／12／24 週）', await p.evaluate("[...document.querySelectorAll('[data-range]')].map(b=>b.dataset.range).join()") == '8,12,24')
        ck('分析分頁和原本一樣', await p.evaluate("[...document.querySelectorAll('.pro-nav button')].map(b=>b.dataset.proView).join()") == 'overview,bike,run,swim,brick,ability,recovery,report')
        await p.evaluate("openAppSettings()"); await p.wait_for_timeout(500)
        sh = await p.evaluate("document.querySelector('#sheet').innerText")
        ck('設定裡沒有會員方案、沒有管理後台', '會員方案' not in sh and '管理後台' not in sh)
        await p.evaluate("closeSheet(); openPasteForm()"); await p.wait_for_timeout(300)
        ck('LINE 匯入照常打開', await p.evaluate("!!document.querySelector('#pasteIn')"))
        await p.evaluate("closeSheet(); openMembership()"); await p.wait_for_timeout(300)
        ck('會員方案頁不會打開（還沒開放）', await p.evaluate("!document.querySelector('#sheet.open #mbSide')"))
        w = await p.evaluate("window.__WRITES")
        ck('沒有寫入任何會員相關的新集合', not [x for x in w if x.split('/')[0] in ('members', 'usage', 'events', 'subscriptions', 'entitlements', 'memberPub', 'promos', 'audit', 'meta', 'admins')], w)
        ck('沒有錯誤', not e.errs, e.errs[:3])
        await b.close()
    print(f'\n正式環境情況：{ok}/{n} 項通過')
asyncio.run(main())
