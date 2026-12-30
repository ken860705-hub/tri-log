import asyncio, json as J, os, mimetypes, sys
from playwright.async_api import async_playwright
REPO='/home/claude/tri-log-repo'; HOST='https://trilog-git-membership-system.vercel.app'
CH=open('/home/claude/shots/node_modules/chart.js/dist/chart.umd.js').read()
async def serve(route):
    path=route.request.url.split('.vercel.app',1)[1].split('?')[0].split('#')[0]
    if path in ('','/'): path='/landing.html'
    if path.endswith('/'): path+='index.html'
    f=REPO+path
    if not os.path.isfile(f): return await route.fulfill(status=404,body='')
    ct=mimetypes.guess_type(f)[0] or 'application/octet-stream'
    if f.endswith(('.js','.mjs')): ct='application/javascript'
    await route.fulfill(path=f, content_type=ct)
class SB:
    def __init__(s, b, user='u_legacy', w=390, h=844, lang=None, offline=False, extra=''):
        s.b=b; s.user=user; s.w=w; s.h=h; s.lang=lang; s.offline=offline; s.errs=[]; s.extra=extra
    async def open(s, path='/sandbox/', ctx=None):
        c=ctx or await s.b.new_context(viewport={'width':s.w,'height':s.h}, device_scale_factor=2)
        await c.route(HOST+'/**', serve)
        for blk in getattr(s, 'block', []): await c.route(f'**/{blk}*', lambda r: r.fulfill(status=404, body=''))
        await c.route('**/cdnjs.cloudflare.com/**', lambda r: r.fulfill(body=CH, content_type='application/javascript'))
        await c.route('**/cdn.jsdelivr.net/**', lambda r: r.fulfill(body='export default {}; export const unzipSync=()=>({}); export const Decoder=function(){}; export const Stream={};', content_type='application/javascript'))
        for h in ['**/fonts.googleapis.com/**','**/fonts.gstatic.com/**','https://api.open-meteo.com/**','**/www.gstatic.com/**','**/googleapis.com/**']:
            await c.route(h, lambda r: r.fulfill(status=404, body=''))
        init=f"localStorage.setItem('sb.user',{J.dumps(s.user)}); localStorage.setItem('trilog.theme','dark');"
        if s.offline: init+="localStorage.setItem('sb.offline','1');"
        else: init+="localStorage.removeItem('sb.offline');"
        if s.lang: init+=f"localStorage.setItem('trilog.uiLang','{s.lang}');"
        if not ctx: await c.add_init_script("if(!sessionStorage.getItem('__i')){sessionStorage.setItem('__i','1');"+init+"}"+s.extra)
        p=await c.new_page(); p.on('pageerror', lambda e: s.errs.append(str(e)[:200]))
        p.on('console', lambda m: s.errs.append('console.error: '+m.text[:200]) if m.type=='error' and 'favicon' not in m.text and 'Failed to load resource' not in m.text else None)
        await p.goto(HOST+path); await p.wait_for_timeout(4500)
        s.c=c; s.p=p; return p
FAIL=[]; PASS=[]
def check(name, cond, extra=''):
    print(('  ✅ ' if cond else '  ❌ ')+name+(f'  [{extra}]' if extra else '')); (PASS if cond else FAIL).append(name)
