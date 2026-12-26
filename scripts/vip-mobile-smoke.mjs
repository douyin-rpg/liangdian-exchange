import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { openBrowser, sleep } from './lib/cdp-client.mjs';
const BASE = 'http://127.0.0.1:4317';
const OUT = fileURLToPath(new URL('../artifacts/vip-ui/', import.meta.url));
mkdirSync(OUT, { recursive: true });
const checks = [];
const errors = [];
function check(name, ok, detail = '') { checks.push({ name, ok: Boolean(ok), detail: String(detail).slice(0, 1000) }); console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ' :: ' + String(detail).slice(0, 500) : ''}`); }
async function waitFor(b, expression, label, timeout = 18000) { const start = Date.now(); while (Date.now() - start < timeout) { try { if (await b.js(expression)) return true; } catch {} await sleep(250); } console.log('WAIT_TIMEOUT', label); return false; }
let b;
try {
  b = await openBrowser({ port: 9553, width: 390, height: 844, profileName: 'vip-ui-mobile', localeSeed: 'zh-CN' });
  b.on('Runtime.exceptionThrown', (p) => errors.push(p.exceptionDetails?.exception?.description || p.exceptionDetails?.text || 'exception'));
  await b.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
  await b.goto(`${BASE}/?vipm=1`, 1500);
  const login = await b.js(`fetch('/api/auth/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username: 'vipu_43f919', password: 'VipUi123!' }) }).then(async r => ({ status: r.status, body: await r.text() }))`);
  check('mobile user login', login.status === 200, login.status);
  await b.goto(`${BASE}/?vipm=2#/account`, 2600);
  await waitFor(b, `!!document.querySelector('#acct2-vip')`, 'mobile account VIP');
  const info = await b.js(`(() => {
    const root = document.documentElement;
    const card = document.querySelector('#acct2-vip');
    const tableWrap = document.querySelector('.vip-table-wrap');
    const over = [...document.querySelectorAll('.exchange-view *')].filter((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.right > innerWidth + 1; }).slice(0, 12).map((e) => e.className && typeof e.className === 'string' ? e.className.slice(0, 80) : e.tagName);
    return { scroll: root.scrollWidth, inner: innerWidth, bodyScroll: document.body.scrollWidth, card: card?.innerText.slice(0, 800) || '', tableClient: tableWrap?.clientWidth || 0, tableScroll: tableWrap?.scrollWidth || 0, over, badge: document.querySelector('.acct2-vip-badge')?.innerText || '', topbar: document.querySelector('.topbar-avatar')?.href || '' };
  })()`);
  check('mobile VIP account no horizontal overflow', info.scroll <= info.inner && info.inner === 390, JSON.stringify(info).slice(0, 500));
  check('mobile VIP1 card shows fee/cap', /VIP 1/.test(info.badge) && /0\.08%/.test(info.badge) && /150,000/.test(info.card), `${info.badge}`);
  check('mobile VIP tier table is locally scrollable not page-clipped', info.tableScroll > info.tableClient && info.tableClient > 250, `${info.tableClient}/${info.tableScroll}`);
  await b.screenshot(`${OUT}account-vip1-mobile.png`);
  await b.screenshot(`${OUT}account-vip1-mobile-full.png`, { fullPage: true });
  const av = await b.js(`document.querySelector('.topbar-avatar')?.click(); location.hash`);
  await sleep(700);
  check('mobile topbar avatar routes to account center', String(av).startsWith('#/account'), String(av));
  await b.goto(`${BASE}/?vipm=3#/trade?symbol=BTC%2FUSDT`, 2500);
  await waitFor(b, `!!document.querySelector('[data-trade-fee-rate]')`, 'mobile trade loaded');
  const tf = await b.js(`({ fee: document.querySelector('[data-trade-fee-rate]')?.innerText || '', scroll: document.documentElement.scrollWidth, inner: innerWidth })`);
  check('mobile trade displays VIP1 fee and stays within viewport', tf.fee.includes('0.08%') && tf.scroll <= tf.inner, JSON.stringify(tf));
  await b.screenshot(`${OUT}trade-vip1-mobile.png`);
  check('no runtime exceptions', errors.length === 0, errors.join(' | '));
} catch (error) {
  errors.push(String(error?.stack || error)); console.error(error);
  try { await b.screenshot(`${OUT}vip-mobile-failure.png`, { fullPage: true }); } catch {}
} finally {
  const passed = checks.filter((c) => c.ok).length;
  writeFileSync(`${OUT}mobile-report.json`, JSON.stringify({ checks, errors, passed, failed: checks.length - passed }, null, 2));
  console.log(`RESULT ${passed}/${checks.length}`);
  if (b) { try { await b.close(); } catch {} }
  process.exit(passed === checks.length && !errors.length ? 0 : 1);
}
