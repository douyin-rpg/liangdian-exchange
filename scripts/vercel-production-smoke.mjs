import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { openBrowser, sleep } from './lib/cdp-client.mjs';

const BASE = process.env.VERCEL_BASE || 'https://coupon-platform110.vercel.app';
const OUT = fileURLToPath(new URL('../artifacts/vercel-production/', import.meta.url));
mkdirSync(OUT, { recursive: true });
const checks = [];
const errors = [];
const badResponses = [];
function check(name, ok, detail = '') {
  checks.push({ name, ok: Boolean(ok), detail: String(detail).slice(0, 1200) });
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ' :: ' + String(detail).slice(0, 500) : ''}`);
}
async function waitFor(b, expression, label, timeout = 24000) {
  const start = Date.now();
  while (Date.now() - start < timeout) {
    try { if (await b.js(expression)) return true; } catch { /* page navigating */ }
    await sleep(300);
  }
  console.log('WAIT_TIMEOUT', label);
  return false;
}
function observe(b) {
  b.on('Runtime.exceptionThrown', (p) => errors.push(p.exceptionDetails?.exception?.description || p.exceptionDetails?.text || 'runtime exception'));
  b.on('Log.entryAdded', (p) => {
    const text = p.entry?.text || '';
    if (p.entry?.level === 'error' && !/401|favicon/i.test(text)) errors.push(text);
  });
  b.on('Network.responseReceived', (p) => {
    const status = p.response?.status || 0;
    if (status >= 400 && !/favicon|api\/me|api\/auth\/me/i.test(p.response?.url || '')) badResponses.push(`${status} ${p.response?.url}`);
  });
}

let d; let m;
try {
  const suffix = Date.now().toString(36).slice(-6);
  const username = `vc_${suffix}`;
  const password = 'VercelSmoke123!';
  const displayName = 'Production Smoke';

  d = await openBrowser({ port: 9630, width: 1440, height: 1000, profileName: 'vercel-production-d', localeSeed: 'zh-CN' });
  observe(d);
  await d.goto(`${BASE}/?vp=${Date.now()}`, 5200);
  const landing = await d.js(`(() => ({
    title: document.title,
    h1: document.querySelector('h1')?.innerText || '',
    text: (document.querySelector('#view')?.innerText || '').slice(0, 500),
    width: innerWidth, scroll: document.documentElement.scrollWidth,
    secure: isSecureContext, sw: !!navigator.serviceWorker,
  }))()`);
  check('Vercel landing renders the Lumen marketing page', /看清市场|open markets|Lumen/i.test(landing.h1 + landing.text) && landing.width === 1440, JSON.stringify(landing).slice(0, 500));
  check('landing is a secure context and has no horizontal overflow', landing.secure && landing.sw && landing.scroll === landing.width, JSON.stringify(landing));
  await d.screenshot(`${OUT}landing-desktop.png`);

  const api = await d.js(`(async () => {
    const h = await fetch('/api/health').then(r => r.json());
    const m = await fetch('/api/markets').then(r => r.json());
    return { ok: h.ok, mode: h.data?.mode, walletMode: h.data?.walletMode, marketCount: m.data?.length, first: m.data?.[0]?.symbol };
  })()`);
  check('health and 43-market catalog are served through the Vercel proxy', api.ok && api.marketCount === 43 && api.first === 'BTC/USDT', JSON.stringify(api));

  const reg = await d.js(`(async () => {
    const r = await fetch('/api/auth/register', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(${JSON.stringify({ username, displayName, password })} ) });
    const t = await r.text();
    let body = {}; try { body = JSON.parse(t); } catch { body = { raw: t.slice(0, 160) }; }
    return { status: r.status, body };
  })()`);
  check('same-origin register POST passes Origin validation and creates an account', reg.status === 201 && reg.body?.ok === true, JSON.stringify(reg).slice(0, 600));
  const account = await d.js(`fetch('/api/account/overview').then(r=>r.json())`);
  check('session cookie survives against Vercel and /api/account/overview is authorized', account?.ok === true && account?.data?.user?.username === username, JSON.stringify({ ok: account?.ok, user: account?.data?.user?.username, hasWallet: !!account?.data?.wallet }));
  const portfolio = await d.js(`fetch('/api/portfolio').then(r=>r.json())`);
  check('new account starts with zero funds (no seeded fake balance)', portfolio?.ok === true && portfolio?.data?.totalUsdt === 0 && portfolio?.data?.balances?.length === 0, JSON.stringify({ totalUsdt: portfolio?.data?.totalUsdt, balances: portfolio?.data?.balances?.length }));

  await d.goto(`${BASE}/?vp=${Date.now()}#/dashboard`, 3000);
  await waitFor(d, `!!document.querySelector('.dashboard-page, .dashboard, #view h1')`, 'dashboard after login');
  const dash = await d.js(`({ h1: document.querySelector('#view h1')?.innerText || '', text: (document.querySelector('#view')?.innerText || '').slice(0, 260), width: innerWidth, scroll: document.documentElement.scrollWidth })`);
  check('authenticated dashboard renders on Vercel', /下午好|Good (afternoon|evening|morning)|晚上好|早上好/.test(dash.h1) && dash.scroll === 1440, JSON.stringify(dash).slice(0, 500));
  await d.screenshot(`${OUT}dashboard-desktop.png`);

  await d.js(`location.hash = '#/trade?symbol=BTC%2FUSDT'`);
  const tradeReady = await waitFor(d, `!!document.querySelector('.gt-trade-workspace .pro-chart') || document.querySelectorAll('[data-trade-chart] svg').length >= 1`, 'live trade page after client route');
  const trade = await d.js(`({ h1: document.querySelector('#view h1')?.innerText || '', title: document.title, svg: document.querySelectorAll('#view svg').length, rows: document.querySelectorAll('.gt-ob-row').length, hasWriteError: /不接受跨站/.test(document.body.innerText), overflow: document.documentElement.scrollWidth - innerWidth })`);
  check('live spot trade terminal loads through Vercel client routing', tradeReady && /现货交易台|Spot trading/i.test(trade.h1), JSON.stringify(trade).slice(0, 500));
  await d.screenshot(`${OUT}trade-desktop.png`);

  m = await openBrowser({ port: 9631, width: 390, height: 844, profileName: 'vercel-production-m', localeSeed: 'zh-CN' });
  observe(m);
  await m.goto(`${BASE}/?vpm=${Date.now()}`, 4000);
  const ml = await m.js(`(async () => {
    const r = await fetch('/api/auth/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username: ${JSON.stringify(username)}, password: ${JSON.stringify(password)} }) });
    return { status: r.status, body: await r.text() };
  })()`);
  check('mobile browser can log in through Vercel', ml.status === 200, ml.status + ' ' + ml.body.slice(0, 160));
  await m.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
  await m.goto(`${BASE}/?vpm=${Date.now()}#/dashboard`, 3000);
  await waitFor(m, `!!document.querySelector('#view h1')`, 'mobile dashboard after login');
  const md = await m.js(`({ h1: document.querySelector('#view h1')?.innerText || '', inner: innerWidth, client: document.documentElement.clientWidth, scroll: document.documentElement.scrollWidth })`);
  check('mobile dashboard is fluid at 390px on Vercel', md.scroll === 390 && md.inner === 390, JSON.stringify(md));
  await m.screenshot(`${OUT}dashboard-mobile.png`);

  await m.screenshot(`${OUT}mobile-after-login.png`);
  writeFileSync(`${OUT}report.json`, JSON.stringify({ base: BASE, testedAt: new Date().toISOString(), username, checks, errors, badResponses, passed: checks.filter((c) => c.ok).length, failed: checks.filter((c) => !c.ok).length }, null, 2));
  console.log(`RESULT pass=${checks.filter((c) => c.ok).length} fail=${checks.filter((c) => !c.ok).length} errors=${errors.length} badResponses=${badResponses.length}`);
} catch (error) {
  console.log('ERROR', error.stack || String(error));
  writeFileSync(`${OUT}report.json`, JSON.stringify({ base: BASE, checks, errors, badResponses, fatal: String(error.stack || error) }, null, 2));
  process.exitCode = 1;
} finally {
  if (m) await m.close();
  if (d) await d.close();
}
