// TRI LOG 的 Garmin 轉送站（Cloudflare Worker）
// 用途：Garmin 不允許網頁直接連線，所以由這裡幫網站轉送請求到 Garmin 官方個人 API。
// 安全設計：
//   - 只接受下面 ALLOWED_ORIGINS 裡的網站來的請求
//   - 只轉送網站需要的幾個「讀取」網址，其他一律拒絕
//   - 不記錄、不儲存任何金鑰或數據，收到什麼就原樣轉給 Garmin、再原樣傳回
//
// 部署：Cloudflare 後台 → Workers & Pages → 建立 Worker → 編輯程式碼 → 整份貼上 → Deploy

const GARMIN = 'https://personal.connectapi.garmin.com';

// AI 教練：使用 Cloudflare Workers AI（免費額度），需要在 Worker 的 Bindings 加上 Workers AI，名稱填 AI
const MODELS = ['@cf/qwen/qwen3-30b-a3b-fp8', '@cf/meta/llama-3.3-70b-instruct-fp8-fast'];
const MAX_TOKENS = 1000;
const SYSTEM = `你是 TRI LOG 網站的三鐵訓練討論夥伴，只回答三鐵、耐力訓練、恢復、營養補給和比賽準備相關的問題，其他主題請禮貌拒絕。用繁體中文回答。
規則：
1. 根據提供的真實數據回答，不要編造數字；數據沒有的就說沒有。
2. 教練排的課表是最終依據。可以分析、提醒、給建議，但建議調整課表時要說「建議先跟教練討論」。
3. 不做醫療診斷。提到疼痛、受傷或身體不適時，建議找醫師或物理治療師評估。
4. 回答精簡、適合手機閱讀：先講結論，再用 2–5 點說明，不要用表格。
5. 體能 CTL/ATL/TSB 和訓練壓力是網站估算值，提到時要說是估算。`;

// 允許使用這個轉送站的網站（換網址時改這裡）
const ALLOWED_ORIGINS = [
  'https://ken860705-hub.github.io',
];

// 只允許這些 Garmin 網址（全部都是讀取，不能修改 Garmin 帳號）
const ALLOWED_PATHS = [
  /^\/personalapitoken-service\/personal-api\/personal-api-key\/token$/,
  /^\/activitylist-service\/activities\/search\/activities$/,
  /^\/sleep-service\/sleep\/dailySleepSummariesByDate$/,
  /^\/hrv-service\/hrv\/daily\/\d{4}-\d{2}-\d{2}\/\d{4}-\d{2}-\d{2}$/,
  /^\/wellness-service\/wellness\/bodyBattery\/reports\/daily$/,
  /^\/usersummary-service\/v2\/dailysummaries$/,
];

export default {
  async fetch(request, env) {
    const origin = request.headers.get('Origin') || '';
    const allowed = ALLOWED_ORIGINS.includes(origin);
    const cors = {
      'Access-Control-Allow-Origin': allowed ? origin : 'null',
      'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Authorization, Accept, Content-Type',
      'Access-Control-Max-Age': '86400',
      'Vary': 'Origin',
    };
    if (request.method === 'OPTIONS') return new Response(null, { status: allowed ? 204 : 403, headers: cors });
    if (!allowed) return new Response('這個網站不能使用此轉送站', { status: 403, headers: cors });

    const url = new URL(request.url);
    if (url.pathname === '/' || url.pathname === '') return new Response('ok', { headers: cors });
    if (url.pathname === '/ai') return ai(request, env, cors);
    if (!ALLOWED_PATHS.some(re => re.test(url.pathname))) return new Response('不允許的網址', { status: 404, headers: cors });
    const isToken = url.pathname.endsWith('/personal-api-key/token');
    if ((isToken && request.method !== 'POST') || (!isToken && request.method !== 'GET')) {
      return new Response('不允許的方法', { status: 405, headers: cors });
    }
    const auth = request.headers.get('Authorization');
    if (!auth || !/^(ApiKey|Bearer) [\w.\-~+/=]+$/.test(auth)) return new Response('缺少金鑰', { status: 401, headers: cors });

    const upstream = await fetch(GARMIN + url.pathname + url.search, {
      method: request.method,
      headers: { Authorization: auth, Accept: request.headers.get('Accept') || 'application/json' },
      redirect: 'manual',
    });
    const headers = new Headers(cors);
    headers.set('Content-Type', upstream.headers.get('Content-Type') || 'text/plain; charset=utf-8');
    headers.set('Cache-Control', 'no-store');
    const ra = upstream.headers.get('Retry-After');
    if (ra) { headers.set('Retry-After', ra); headers.set('Access-Control-Expose-Headers', 'Retry-After'); }
    return new Response(upstream.body, { status: upstream.status, headers });
  },
};

async function ai(request, env, cors) {
  const text = (msg, status) => new Response(msg, { status, headers: { ...cors, 'Content-Type': 'text/plain; charset=utf-8' } });
  if (request.method !== 'POST') return text('不允許的方法', 405);
  if (!env || !env.AI) return text('網站主人還沒開啟 AI', 503);
  let body;
  try { body = await request.json(); } catch { return text('格式錯誤', 400); }
  const context = String(body.context || '').slice(0, 12000);
  let messages = (Array.isArray(body.messages) ? body.messages : []).slice(-10)
    .filter(m => (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string' && m.content.trim())
    .map(m => ({ role: m.role, content: m.content.slice(0, 2000) }));
  while (messages.length && messages[0].role !== 'user') messages.shift();
  if (!messages.length || messages[messages.length - 1].role !== 'user') return text('沒有問題內容', 400);
  let last = '';
  for (const model of MODELS) {
    const msgs = [{ role: 'system', content: SYSTEM + '\n\n以下是使用者目前的數據：\n' + context }, ...messages];
    if (model.includes('qwen3')) msgs[msgs.length - 1] = { ...msgs[msgs.length - 1], content: msgs[msgs.length - 1].content + ' /no_think' };
    try {
      const stream = await env.AI.run(model, { messages: msgs, stream: true, max_tokens: MAX_TOKENS });
      return new Response(stream, { status: 200, headers: { ...cors, 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-store' } });
    } catch (e) { last = String(e && e.message || e); }
  }
  return text(/limit|quota|4006|neuron/i.test(last) ? '今天的免費 AI 額度用完了，明天再試' : 'AI 暫時無法回應，請稍後再試', 502);
}
