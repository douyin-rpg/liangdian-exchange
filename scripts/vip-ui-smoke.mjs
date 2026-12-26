import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { openBrowser, sleep } from './lib/cdp-client.mjs';

const BASE = 'http://127.0.0.1:4317';
const OUT = fileURLToPath(new URL('../artifacts/vip-ui/', import.meta.url));
mkdirSync(OUT, { recursive: true });
const checks = [];
const errors = [];
const failedResponses = [];
function check(name, ok, detail = '') {
  checks.push({ name, ok: Boolean(ok), detail: String(detail).slice(0, 1000) });
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ' :: ' + String(detail).slice(0, 900) : ''}`);
}
async function waitFor(b, expression, label, timeout = 18000) {
  const start = Date.now();
  while (Date.now() - start < timeout) {
    try { if (await b.js(expression)) return true; } catch {}
    await sleep(250);
  }
  console.log('WAIT_TIMEOUT', label);
  return false;
}
async function adminAdjust(userId) {
  const login = await fetch(`${BASE}/api/admin/auth/login`, {
    method: 'POST', headers: { 'content-type': 'application/json', origin: BASE },
    body: JSON.stringify({ username: 'admin', password: 'LumenDemo-9xK7pQ2m' }),
  });
  const loginText = await login.text();
  if (!login.ok) throw new Error(`admin login ${login.status}: ${loginText.slice(0, 300)}`);
  const cookies = login.headers.getSetCookie ? login.headers.getSetCookie() : [login.headers.get('set-cookie')];
  const cookie = cookies.filter(Boolean).map((s) => s.split(';')[0]).join('; ');
  const adjust = await fetch(`${BASE}/api/admin/users/${userId}/balance-adjustments`, {
    method: 'POST', headers: { 'content-type': 'application/json', origin: BASE, cookie },
    body: JSON.stringify({ direction: 'credit', amount: '50000', reason: 'VIP UI smoke funding' }),
  });
  const adjustText = await adjust.text();
  if (!adjust.ok) throw new Error(`admin adjust ${adjust.status}: ${adjustText.slice(0, 300)}`);
  return { adminCookie: cookie, status: adjust.status };
}

let b;
try {
  b = await openBrowser({ port: 9551, width: 1440, height: 1000, profileName: 'vip-ui', localeSeed: 'zh-CN' });
  b.on('Runtime.exceptionThrown', (p) => {
    const text = p.exceptionDetails?.exception?.description || p.exceptionDetails?.text || 'exception';
    errors.push(text);
  });
  b.on('Network.responseReceived', (p) => { if (p.response?.status >= 400) failedResponses.push(`${p.response.status} ${p.response.url}`); });
  await b.goto(`${BASE}/?vipui=1`, 1500);
  const suffix = Date.now().toString(36).slice(-6);
  const user = { username: `vipu_${suffix}`, displayName: 'VIP UI', password: 'VipUi123!', email: `vipu_${suffix}@example.com` };
  const reg = await b.js(`fetch('/api/auth/register', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(${JSON.stringify(user)}) }).then(async r => ({ status: r.status, body: await r.json() }))`);
  check('register VIP UI user', reg.status === 201 && !!reg.body?.data?.user?.id, `${reg.status} ${JSON.stringify(reg.body).slice(0, 300)}`);
  const userId = reg.body?.data?.user?.id;
  const funding = await adminAdjust(userId);
  check('admin credits test account for VIP volume', funding.status === 201, `admin adjust ${funding.status}`);

  await b.goto(`${BASE}/?vipui=2#/account`, 2200);
  await waitFor(b, `!!document.querySelector('#acct2-vip')`, 'VIP card');
  const before = await b.js(`(() => {
    const view = document.querySelector('.exchange-view') || document.body;
    const card = document.querySelector('#acct2-vip');
    const api = document.querySelector('.topbar-avatar');
    const side = document.querySelector('.sidebar-avatar');
    return {
      hash: location.hash,
      badge: document.querySelector('.acct2-vip-badge')?.innerText || '',
      card: !!card,
      cardText: card?.innerText.slice(0, 2200) || '',
      tableRows: card ? card.querySelectorAll('.vip-tier-table tbody tr').length : 0,
      currentRows: card ? card.querySelectorAll('.vip-tier-table tr.is-current').length : 0,
      sinceCount: document.querySelectorAll('.acct2-since').length,
      topHref: api?.getAttribute('href') || '',
      sideHref: side?.getAttribute('href') || '',
      bodyScroll: document.documentElement.scrollWidth,
      innerWidth: innerWidth,
      bg: getComputedStyle(card || view).backgroundColor,
      color: getComputedStyle(card || view).color,
    };
  })()`);
  check('account shows VIP card and replaces join-date row', before.card && before.tableRows === 6 && before.currentRows === 1 && before.sinceCount === 0, JSON.stringify(before).slice(0, 800));
  check('VIP0 card shows base fee and withdrawal cap', /VIP 0/.test(before.badge) && /0\.10%/.test(before.badge) && /100,000/.test(before.cardText), `${before.badge} :: ${before.cardText.slice(0, 240)}`);
  check('avatar links point to account center', before.topHref === '#/account' && before.sideHref === '#/account', `${before.topHref} / ${before.sideHref}`);
  check('account desktop has no horizontal overflow', before.bodyScroll <= before.innerWidth, `${before.bodyScroll}/${before.innerWidth}`);
  await b.screenshot(`${OUT}account-vip0-desktop.png`);
  await b.js(`document.querySelector('[data-vip-jump]')?.click()`); await sleep(600);
  const afterJump = await b.js(`({ top: Math.round(document.querySelector('#acct2-vip').getBoundingClientRect().top), y: Math.round(scrollY) })`);
  check('VIP badge scrolls to VIP card', afterJump.y > 100 && afterJump.top >= 0 && afterJump.top < 400, JSON.stringify(afterJump));
  await b.js(`scrollTo(0, 0)`); await sleep(250);
  await b.screenshot(`${OUT}account-vip0-desktop-full.png`, { fullPage: true });

  await b.goto(`${BASE}/?vipui=3#/trade?symbol=BTC%2FUSDT`, 2300);
  await waitFor(b, `!!document.querySelector('#order-qty')`, 'trade loaded');
  const tradeStart = await b.js(`({ fee: document.querySelector('[data-trade-fee-rate]')?.innerText || '', text: document.querySelector('.gate-order-ticket')?.innerText.slice(0, 500) || '' })`);
  check('VIP0 trade ticket shows base 0.10% fee', tradeStart.fee.includes('0.10%'), JSON.stringify(tradeStart));
  // Market buy 0.3 BTC: ~15,000 USDT of 30-day volume -> VIP 1.
  await b.js(`(() => { const q = document.querySelector('#order-qty'); q.value = '0.3'; q.dispatchEvent(new Event('input', { bubbles: true })); q.dispatchEvent(new Event('change', { bubbles: true })); document.querySelector('#order-form')?.requestSubmit(); })()`);
  const filled = await waitFor(b, `document.querySelector('.toast') && /已成交/.test(document.querySelector('.toast').innerText)`, 'market order filled', 12000);
  check('market buy for VIP volume succeeds', filled, await b.js(`document.querySelector('.toast')?.innerText || ''`));
  await sleep(700);
  await b.goto(`${BASE}/?vipui=4#/account`, 2600);
  await waitFor(b, `!!document.querySelector('#acct2-vip')`, 'VIP card after trade');
  const after = await b.js(`(() => {
    const c = document.querySelector('#acct2-vip');
    return { badge: document.querySelector('.acct2-vip-badge')?.innerText || '', text: c?.innerText.slice(0, 2000) || '', api: null };
  })()`);
  const apiAfter = await b.js(`fetch('/api/portfolio').then(r => r.json())`);
  check('portfolio VIP becomes level 1 after 30-day volume', apiAfter?.data?.vip?.level === 1 && apiAfter?.data?.vip?.feeBps === 8, JSON.stringify(apiAfter?.data?.vip).slice(0, 650));
  check('account VIP badge/card reflect VIP 1 fee and cap', /VIP 1/.test(after.badge) && /0\.08%/.test(after.badge) && /150,000/.test(after.text), `${after.badge} :: ${after.text.slice(0, 250)}`);
  await b.screenshot(`${OUT}account-vip1-desktop.png`);
  await b.screenshot(`${OUT}account-vip1-desktop-full.png`, { fullPage: true });
  await b.js(`document.querySelector('.topbar-avatar').click()`); await sleep(700);
  const clicked = await b.js(`({ hash: location.hash, h1: document.querySelector('.exchange-view h1')?.innerText || '' })`);
  check('top-right avatar click lands on account center', clicked.hash.startsWith('#/account') && /我的|Account/.test(clicked.h1), JSON.stringify(clicked));

  await b.goto(`${BASE}/?vipui=5#/trade?symbol=BTC%2FUSDT`, 2400);
  await waitFor(b, `!!document.querySelector('#order-qty')`, 'trade reloaded');
  const tradeAfter = await b.js(`(() => { const q = document.querySelector('#order-qty'); q.value='0.1'; q.dispatchEvent(new Event('input',{bubbles:true})); q.dispatchEvent(new Event('change',{bubbles:true})); return { fee: document.querySelector('[data-trade-fee-rate]')?.innerText || '', est: document.querySelector('[data-est-fee]')?.innerText || '' }; })()`);
  check('trade ticket shows VIP1 0.08% fee', tradeAfter.fee.includes('0.08%'), JSON.stringify(tradeAfter));
  await b.screenshot(`${OUT}trade-vip1-desktop.png`);

  await b.js(`document.querySelector('.topbar-avatar').click()`); await sleep(600);
  await b.goto(`${BASE}/?vipui=6#/wallet?tab=withdraw`, 2600);
  await waitFor(b, `!!document.querySelector('.exchange-view')`, 'wallet loaded');
  const walletInfo = await b.js(`fetch('/api/wallet/overview').then(r => r.json())`);
  check('wallet overview returns VIP limit and enforces it in rules', walletInfo?.data?.vip?.level === 1 && Number(walletInfo?.data?.rules?.withdrawalMax) === 150000, JSON.stringify(walletInfo?.data?.rules || {}).slice(0, 500));
  const walletText = await b.js(`document.querySelector('.exchange-view')?.innerText || ''`);
  check('wallet withdraw view reflects VIP cap if KYC lets it render', /VIP 1/.test(walletText) ? /150,000/.test(walletText) : /完成.*认证|基础身份认证/.test(walletText), walletText.slice(0, 500));
  await b.screenshot(`${OUT}wallet-withdraw-vip1-desktop.png`);
  if (errors.length) check('no uncaught runtime exceptions', false, errors.join(' | ').slice(0, 900));
  else check('no uncaught runtime exceptions', true);
  const bad401 = failedResponses.filter((x) => !/\/api\/(?:admin\/)?me.*401|401 .*\/api\/(?:admin\/)?me/.test(x));
  if (bad401.length) check('no unexpected failed responses', false, bad401.join(' | ').slice(0, 900));
  else check('no unexpected failed responses', true);
} catch (error) {
  errors.push(String(error?.stack || error));
  console.error(error);
  if (b) { try { await b.screenshot(`${OUT}failure.png`, { fullPage: true }); } catch {} }
} finally {
  const passed = checks.filter((c) => c.ok).length;
  const failed = checks.length - passed;
  writeFileSync(`${OUT}report.json`, JSON.stringify({ checks, errors, failedResponses, passed, failed }, null, 2));
  console.log(`\nRESULT ${passed}/${checks.length} checks passed; ${failed} failed; ${errors.length} exceptions`);
  if (b) { try { await b.close(); } catch {} }
  process.exit(failed || errors.length ? 1 : 0);
}
