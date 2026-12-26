import { mkdirSync, writeFileSync } from 'node:fs';
import { openBrowser, sleep } from './lib/cdp-client.mjs';

const base = 'http://127.0.0.1:4317';
const out = new URL('../artifacts/gate-auth-markets/', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');
mkdirSync(out, { recursive: true });
const b = await openBrowser({ port: 9477, width: 1440, height: 1000, profileName: 'gate-auth-markets' });
const errors = [];
const failed = [];
b.on('Runtime.consoleAPICalled', (p) => { if (p.type === 'error') errors.push('console: ' + (p.args || []).map((a) => a.value || a.description || '').join(' ')); });
b.on('Runtime.exceptionThrown', (p) => errors.push('exception: ' + (p.exceptionDetails?.exception?.description || p.exceptionDetails?.text)));
b.on('Network.responseReceived', (p) => {
  const expectedLoginProbe = p.response.status === 401 && p.response.url.endsWith('/api/auth/login');
  if (p.response.status >= 400 && !p.response.url.endsWith('/api/me') && !expectedLoginProbe) failed.push(`${p.response.status} ${p.response.url}`);
});
const checks = [];
function check(name, ok, detail = '') { checks.push({ name, ok: !!ok, detail }); console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ' :: ' + String(detail).slice(0, 260) : ''}`); }
const js = (code) => b.js(code);
async function waitFor(expression, label = 'condition', timeout = 15000) {
  const started = Date.now();
  while (Date.now() - started < timeout) {
    try { if (await js(expression)) return true; } catch { /* navigation still rendering */ }
    await sleep(130);
  }
  throw new Error(`Timed out waiting for ${label}`);
}
async function setField(selector, value) {
  const ok = await js(`(() => { const el = document.querySelector(${JSON.stringify(selector)}); if (!el) return false; el.value = ${JSON.stringify(value)}; el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); return true; })()`);
  if (!ok) throw new Error(`field not found: ${selector}`);
}

try {
  await b.goto(`${base}/?_s=gate-auth-start`, 1400);
  await waitFor(`!!document.querySelector('#landing-hero-title')`, 'landing');
  await js(`document.querySelector('[data-auth-open="login"]').click()`);
  await waitFor(`!!document.querySelector('.gate-auth') && !!document.querySelector('#login-form')`, 'gate auth modal');
  const first = await js(`({
    title: document.querySelector('.modal-auth h1')?.innerText.trim(),
    tabs: [...document.querySelectorAll('.gate-auth-channel')].map((e) => e.innerText.trim()),
    promo: getComputedStyle(document.querySelector('.gate-auth-promo')).display,
    width: document.querySelector('.modal-auth')?.getBoundingClientRect().width,
    viewport: innerWidth,
    overflow: document.documentElement.scrollWidth - innerWidth,
    mainHeight: document.querySelector('.modal-auth')?.getBoundingClientRect().height,
  })`);
  check('login opens as a full-screen Gate-style account sheet', first.title === '登录' && first.tabs.length === 3 && first.tabs.includes('邮箱/用户名') && first.tabs.includes('手机号') && first.tabs.includes('二维码'), JSON.stringify(first));
  check('desktop auth sheet covers the viewport without horizontal overflow', Math.abs(first.width - first.viewport) <= 1 && first.overflow <= 0, JSON.stringify(first));
  await sleep(420);
  await b.screenshot(out + 'login-desktop.png');

  await js(`document.querySelector('[data-auth-channel="qr"]').click()`);
  await waitFor(`!!document.querySelector('.gate-auth-qr-frame svg')`, 'qr panel');
  check('QR channel renders a scannable QR and explains its scope', await js(`document.querySelector('.gate-auth-qr-panel')?.innerText.includes('手机') && !!document.querySelector('.gate-auth-qr-frame svg')`));
  await b.screenshot(out + 'login-qr-desktop.png');
  await js(`document.querySelector('[data-auth-channel="email"]').click()`);
  await waitFor(`!!document.querySelector('#login-form')`, 'login form after QR');

  await setField('#auth-login-username', 'missing@example.com');
  await setField('#auth-login-password', 'WrongPassword1!');
  await js(`document.querySelector('#login-form').requestSubmit()`);
  await waitFor(`!!document.querySelector('[data-auth-error]:not([hidden])') && document.querySelector('[data-auth-error]').innerText.includes('不正确')`, 'invalid credentials message');
  check('invalid credentials are surfaced inline', true);

  await js(`document.querySelector('[data-auth-mode="register"]').click()`);
  await waitFor(`!!document.querySelector('#register-form')`, 'register form');
  const regMeta = await js(`({
    tabs: [...document.querySelectorAll('.gate-auth-channel')].map((e) => e.innerText.trim()),
    title: document.querySelector('.modal-auth h1')?.innerText.trim(),
    fields: [...document.querySelectorAll('#register-form input')].map((e) => e.id),
  })`);
  check('register mode exposes email and phone channels plus the original form field ids', regMeta.title === '注册' && regMeta.tabs.includes('邮箱注册') && regMeta.tabs.includes('手机号注册') && ['auth-register-username', 'auth-register-display', 'auth-register-password', 'auth-register-ref'].every((id) => regMeta.fields.includes(id)), JSON.stringify(regMeta));
  await setField('#auth-register-username', 'gate.qa@example.com');
  await setField('#auth-register-display', 'Gate QA');
  await setField('#auth-register-password', 'GateQaPass123!');
  await js(`document.querySelector('[data-password-toggle="auth-register-password"]').click()`);
  check('password visibility toggle works', await js(`document.querySelector('#auth-register-password').type === 'text'`));
  await js(`document.querySelector('[data-password-toggle="auth-register-password"]').click()`);
  await sleep(320);
  await b.screenshot(out + 'register-desktop.png');
  await js(`document.querySelector('#register-form').requestSubmit()`);
  await waitFor(`!!document.querySelector('.exchange-shell')`, 'register via email succeeds', 20000);
  const user = await js(`(async () => (await (await fetch('/api/me')).json()).data?.user)()`);
  check('email-style identifier can register and sign in as a user', user?.username === 'gate.qa@example.com' && user?.displayName === 'Gate QA', JSON.stringify(user));

  await b.goto(`${base}/?_s=gate-markets#/markets`, 1800);
  await waitFor(`!!document.querySelector('.gate-markets-page') && document.querySelectorAll('[data-market-row]').length >= 15`, 'Gate-style markets table');
  const market = await js(`({
    h1: document.querySelector('.gate-markets-title h1')?.innerText.trim(),
    rows: document.querySelectorAll('[data-market-row]').length,
    headers: [...document.querySelectorAll('.gate-market-table thead th')].map((e) => e.innerText.trim()).filter(Boolean),
    details: document.querySelectorAll('[data-market-detail]').length,
    trades: document.querySelectorAll('.gate-market-table .gate-market-trade').length,
    width: document.documentElement.scrollWidth,
    viewport: innerWidth,
    card: getComputedStyle(document.querySelector('.gate-market-panel')).backgroundColor,
  })`);
  check('market page is the Gate-style pair table', market.h1 === '币对行情' && market.rows >= 15 && market.headers.includes('最新价') && market.headers.includes('24H 涨跌幅') && market.headers.includes('24H 成交额') && market.headers.includes('市值') && market.headers.includes('操作'), JSON.stringify(market));
  check('every pair has detail and trade actions', market.details === market.rows && market.trades === market.rows, JSON.stringify(market));
  check('desktop market page does not overflow', market.width <= market.viewport, JSON.stringify(market));
  await b.screenshot(out + 'markets-desktop.png', { fullPage: true });

  await setField('#market-search', 'ETH/');
  await waitFor(`document.querySelectorAll('[data-market-row]').length >= 1 && [...document.querySelectorAll('[data-market-row]')].every((r) => r.innerText.includes('ETH/'))`, 'market search filter');
  check('search narrows the table to ETH pairs', await js(`document.querySelectorAll('[data-market-row]').length === 1`));
  await setField('#market-search', '');
  await waitFor(`document.querySelectorAll('[data-market-row]').length >= 15`, 'clear market search');

  await js(`document.querySelector('[data-market-detail]').click()`);
  await waitFor(`!!document.querySelector('.gate-market-info')`, 'market detail dialog');
  check('detail action opens a real market-detail dialog', await js(`document.querySelector('.modal h2')?.innerText.includes('市场详情') && document.querySelector('.gate-market-info')?.innerText.includes('24H 最高')`));
  await b.screenshot(out + 'market-detail-desktop.png');
  await js(`document.querySelector('.modal-close').click()`);
  await waitFor(`!document.querySelector('.gate-market-info')`, 'detail dialog closed');

  await js(`document.querySelector('[data-market-filter="gainers"]').click()`);
  await sleep(250);
  check('gainers tab still filters using semantic change classes', await js(`document.querySelectorAll('[data-market-row]').length > 0 && [...document.querySelectorAll('[data-market-row]')].every((r) => r.querySelector('[data-market-change]')?.classList.contains('positive'))`));
  await js(`document.querySelector('[data-market-filter="all"]').click()`);
  await sleep(200);

  // Phone registration and login are first-class paths too.
  await js(`fetch('/api/auth/logout', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' })`);
  await b.goto(`${base}/?_s=gate-register-phone`, 1400);
  await waitFor(`!!document.querySelector('#landing-hero-title')`, 'landing after logout');
  await js(`document.querySelector('[data-auth-open="register"]').click()`);
  await waitFor(`!!document.querySelector('#register-form')`, 'register modal for phone');
  await js(`document.querySelector('[data-auth-channel="phone"]').click()`);
  await waitFor(`document.querySelector('#auth-register-username')?.type === 'tel'`, 'phone register field');
  await setField('#auth-register-username', '13900139000');
  await setField('#auth-register-display', 'Phone QA');
  await setField('#auth-register-password', 'PhonePass123!');
  await js(`document.querySelector('#register-form').requestSubmit()`);
  await waitFor(`!!document.querySelector('.exchange-shell')`, 'register via phone succeeds', 20000);
  check('phone identifier registration works', true);

  await js(`fetch('/api/auth/logout', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' })`);
  await b.goto(`${base}/?_s=gate-login-phone`, 1400);
  await waitFor(`!!document.querySelector('#landing-hero-title')`, 'landing after phone logout');
  await js(`document.querySelector('[data-auth-open="login"]').click()`);
  await waitFor(`!!document.querySelector('#login-form')`, 'login modal for phone');
  await js(`document.querySelector('[data-auth-channel="phone"]').click()`);
  await waitFor(`document.querySelector('#auth-login-username')?.type === 'tel'`, 'phone login field');
  await setField('#auth-login-username', '13900139000');
  await setField('#auth-login-password', 'PhonePass123!');
  await js(`document.querySelector('#login-form').requestSubmit()`);
  await waitFor(`!!document.querySelector('.exchange-shell')`, 'phone login succeeds', 20000);
  check('phone identifier can log in through the UI', true);

  await b.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
  await b.goto(`${base}/?_s=gate-markets-mobile#/markets`, 1600);
  await waitFor(`!!document.querySelector('.gate-markets-page') && document.querySelectorAll('[data-market-row]').length >= 15`, 'mobile markets');
  const mobileMarket = await js(`({ width: document.documentElement.scrollWidth, inner: innerWidth, rows: document.querySelectorAll('[data-market-row]').length, table: document.querySelector('.gate-market-panel')?.getBoundingClientRect().width })`);
  check('mobile market list fits the 390px viewport', mobileMarket.width <= mobileMarket.inner && mobileMarket.rows >= 15, JSON.stringify(mobileMarket));
  await b.screenshot(out + 'markets-mobile.png', { fullPage: true });

  await js(`fetch('/api/auth/logout', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' })`);
  await b.goto(`${base}/?_s=gate-auth-mobile`, 1400);
  await waitFor(`!!document.querySelector('#landing-hero-title')`, 'landing mobile auth');
  await js(`document.querySelector('[data-auth-open="register"]').click()`);
  await waitFor(`!!document.querySelector('#register-form')`, 'mobile register modal');
  const mobileAuth = await js(`({ overflow: document.documentElement.scrollWidth - innerWidth, promo: getComputedStyle(document.querySelector('.gate-auth-promo')).display, width: document.querySelector('.modal-auth')?.getBoundingClientRect().width, title: document.querySelector('.modal-auth h1')?.innerText.trim() })`);
  check('mobile auth hides promo and fits the viewport', mobileAuth.overflow <= 1 && mobileAuth.promo === 'none' && mobileAuth.title === '注册' && mobileAuth.width === 390, JSON.stringify(mobileAuth));
  await b.screenshot(out + 'register-mobile.png');

  console.log('ERRORS', JSON.stringify(errors));
  console.log('FAILED_RESPONSES', JSON.stringify(failed));
  writeFileSync(out + 'report.json', JSON.stringify({ checks, errors, failed }, null, 2));
  console.log(`RESULT pass=${checks.filter((c) => c.ok).length} fail=${checks.filter((c) => !c.ok).length} consoleErrors=${errors.length} httpErrors=${failed.length}`);
  if (checks.some((c) => !c.ok) || errors.length || failed.length) process.exitCode = 1;
} catch (error) {
  console.error('FATAL', error.stack || error);
  console.log('ERRORS', JSON.stringify(errors));
  console.log('FAILED_RESPONSES', JSON.stringify(failed));
  writeFileSync(out + 'report.json', JSON.stringify({ checks, errors, failed, fatal: String(error.stack || error) }, null, 2));
  process.exitCode = 1;
} finally {
  await b.close();
}
