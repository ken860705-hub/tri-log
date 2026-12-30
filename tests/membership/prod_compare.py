# 正式環境前後對照：同一份資料，分別跑「現在的正式版（main）」和「會員系統分支」，比較畫面、登入、資料讀寫和效能。
# 三種會員設定狀態都跑：
#   none   ＝ meta/flags 還沒建立（只合併程式、還沒跑 Migration）
#   off    ＝ meta/flags 已建立、全部關閉（上線後的正常狀態）
#   denied ＝ 新的安全規則還沒發布，讀會員設定被拒絕
# 用法：python3 tests/membership/prod_compare.py /tmp/main-wt /home/claude/tri-log-repo
import asyncio, json as J, os, sys, time, statistics as stt
MAIN, BR = sys.argv[1], sys.argv[2]; sys.argv = [sys.argv[0]]
exec(open('/tmp/land2/shoot.py').read().split("async def main():")[0])
from PIL import Image, ImageChops
OUT = '/tmp/mb/cmp'; os.makedirs(OUT, exist_ok=True)
STUB = '/tmp/perf/stub/'
FIXED = int(time.time() * 1000)
FLAGS_OFF = {'membership_enabled': False, 'billing_enabled': False, 'paywall_enabled': False, 'quota_enforcement_enabled': False, 'upgrade_prompt_enabled': False, 'trial_countdown_enabled': False, 'legacy_user_protection': True, 'maintenance_mode': False, 'usage_tracking_enabled': False, 'emergency_off': False, 'legacy_cutoff': None}
coach_db = dict(student); coach_db.update({'users/ed': {'name': 'Eddie', 'data': {}}, 'links/me_ed': {'student': 'me', 'coach': 'ed', 'studentName': '劉學康', 'coachName': 'Eddie'}, 'invites/ABC123': {'coach': 'ed', 'exp': FIXED + 9e8}})
NEW = ('meta/', 'admins/', 'members/', 'subscriptions/', 'entitlements/', 'memberPub/', 'usage/', 'events/', 'promos/', 'audit/')
R = {}

async def run(b, repo, flags, who='me', shots=None):
    global REPO; REPO = repo
    db = J.loads(J.dumps(coach_db))
    if flags == 'off': db['meta/flags'] = FLAGS_OFF
    e = Env(db); c = await e.ctx(b)
    for uu, f in [('firebase-auth.js', 'auth.js'), ('firebase-firestore.js', 'fs.js')]:
        await c.route('**/firebasejs/*/' + uu, (lambda f: lambda r: r.fulfill(path=STUB + f, content_type='application/javascript'))(f))
    name = 'Eddie' if who == 'ed' else '劉學康'
    await c.add_init_script(f"window.__FAKE_USER={{uid:'{who}',displayName:'{name}',email:'',photoURL:''}}; localStorage.setItem('trilog.theme','dark'); window.__DENY_NEW={'true' if flags == 'denied' else 'false'};")
    await c.clock.set_fixed_time(FIXED / 1000)
    reqs = []; p = await e.page(c); p.on('request', lambda r: reqs.append(r.url))
    cons = []; p.on('console', lambda m: cons.append(m.text[:160]) if m.type == 'error' and 'Failed to load resource' not in m.text else None)
    cdp = await c.new_cdp_session(p); await cdp.send('Performance.enable')
    t0 = time.time(); await p.goto(BASE)
    cond = "S.acts && S.acts.length" if who == 'me' else "window.ACCT_COACH"
    h = await p.wait_for_function("(()=>{ if (typeof S !== 'undefined' && " + cond + " && document.querySelector('#tab-home .card')) return performance.now(); return false; })()", timeout=20000)
    ready = await h.json_value(); await p.wait_for_timeout(2500)
    m = {x['name']: x['value'] for x in (await cdp.send('Performance.getMetrics'))['metrics']}
    out = {'ready_ms': round(ready), 'script_ms': round(m['ScriptDuration'] * 1000), 'task_ms': round(m['TaskDuration'] * 1000), 'heap_mb': round(m['JSHeapUsedSize'] / 1048576, 1),
           'reqs': len(reqs), 'reads': await p.evaluate("window.__READS"), 'writes': await p.evaluate("window.__WRITES"), 'errs': e.errs + cons,
           'signout': await p.evaluate("window.__SIGNOUT||0"), 'signin': await p.evaluate("window.__SIGNIN||0"), 'user': await p.evaluate("window.ACCT_UID||''"),
           'acts': await p.evaluate("S.acts.length"), 'plan': await p.evaluate("(S.plan||[]).length"), 'garmin': await p.evaluate("JSON.stringify(window.__FAKE_DB['users/me/private/keys'])"),
           'links': await p.evaluate("JSON.stringify([window.__FAKE_DB['links/me_ed'], window.__FAKE_DB['invites/ABC123']])"), 'locks': 0, 'upgrade': 0, 'tabs': {}}
    tabs = ['home', 'plan', 'log', 'stats', 'goal'] if who == 'me' else ['students']
    for t in tabs:
        t1 = await p.evaluate("performance.now()")
        await p.click(f'nav.bottom [data-tab="{t}"]'); await p.wait_for_timeout(50)
        await p.wait_for_function(f"document.querySelector('#tab-{t}')?.classList.contains('active')")
        out['tabs'][t] = round(await p.evaluate("performance.now()") - t1); await p.wait_for_timeout(900)
        out['locks'] += await p.evaluate("document.querySelectorAll('.mb-lock, .mb-pro').length"); out['upgrade'] += await p.evaluate("document.querySelectorAll('[data-member-open]').length")
        if shots: await p.evaluate("document.querySelector('#toast')?.classList.remove('show'); window.scrollTo(0,0)"); await p.wait_for_timeout(200); await p.screenshot(path=f'{OUT}/{shots}_{t}.png', full_page=True)
    if who == 'ed':
        await p.click('#tab-students [data-chv]'); await p.wait_for_timeout(3000)
        out['coach_view'] = await p.evaluate("(document.querySelector('#tab-home')?.innerText||'').includes('劉學康') && S.acts.length")
    if who == 'me':
        for v in ['bike', 'run', 'swim', 'brick', 'ability', 'recovery', 'report']:
            await p.evaluate(f"goSection ? goSection('stats') : 0; PRO.view='{v}'; renderStats()"); await p.wait_for_timeout(300)
            out['locks'] += await p.evaluate("document.querySelectorAll('.mb-lock, .mb-pro').length")
            if shots and v in ('bike', 'ability'): await p.screenshot(path=f'{OUT}/{shots}_stats-{v}.png', full_page=True)
        await p.evaluate("openAppSettings()"); await p.wait_for_timeout(600)
        sh = await p.evaluate("document.querySelector('#sheet').innerText"); out['settings_member'] = ('會員方案' in sh) or ('管理後台' in sh)
        if shots: await p.screenshot(path=f'{OUT}/{shots}_settings.png')
    out['writes_new'] = [w for w in out['writes'] if w.startswith(NEW)]
    await c.close(); return out

def pix(a, b):
    A, B = Image.open(a).convert('RGB'), Image.open(b).convert('RGB')
    if A.size != B.size: return None, A.size, B.size
    d = ImageChops.difference(A, B); bb = d.getbbox()
    if not bb: return 0.0, A.size, bb
    px = sum(1 for v in d.convert('L').getdata() if v > 16); return round(100 * px / (A.size[0] * A.size[1]), 3), A.size, bb

async def main():
    async with async_playwright() as pw:
        b = await pw.chromium.launch(executable_path='/usr/bin/google-chrome')
        for who in ['me', 'ed']:
            for flags in ['none', 'off', 'denied']:
                for tag, repo in [('main', MAIN), ('branch', BR)]:
                    if tag == 'main' and flags != 'none': continue  # 正式版不讀會員設定，三種狀態都一樣
                    runs = []
                    for i in range(5):
                        runs.append(await run(b, repo, flags, who, shots=f'{who}_{tag}_{flags}' if i == 0 else None))
                    R[f'{who}/{tag}/{flags}'] = runs
                    k = runs[0]; print(f"{who:3} {tag:6} {flags:6} ready {stt.median([r['ready_ms'] for r in runs]):6.0f}ms  script {stt.median([r['script_ms'] for r in runs]):5.0f}ms  heap {stt.median([r['heap_mb'] for r in runs]):5.1f}MB  reads {len(k['reads'])}  reqs {k['reqs']}  newWrites {k['writes_new']}  errs {k['errs'][:2]}  locks {k['locks']} upgrade {k['upgrade']}")
        await b.close()
    J.dump(R, open('/tmp/mb/prod_compare.json', 'w'), ensure_ascii=False, indent=1)
    # 畫面像素比對（正式版 vs 分支）
    diffs = {}
    for f in sorted(os.listdir(OUT)):
        if '_main_none_' not in f: continue
        for flags in ['none', 'off', 'denied']:
            g = f.replace('_main_none_', f'_branch_{flags}_')
            if os.path.exists(f'{OUT}/{g}'): diffs[g] = pix(f'{OUT}/{f}', f'{OUT}/{g}')
    J.dump({k: [v[0], list(v[1]) if v[1] else None, list(v[2]) if v[2] else None] for k, v in diffs.items()}, open('/tmp/mb/prod_compare_pix.json', 'w'), ensure_ascii=False, indent=1)
    for k, v in diffs.items(): print('畫面', k, '不同像素 %' if v[0] is not None else '尺寸不同', v)
asyncio.run(main())
