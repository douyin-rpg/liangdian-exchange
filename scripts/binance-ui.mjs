import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { openBrowser, sleep } from './lib/cdp-client.mjs';

const BASE = 'http://127.0.0.1:4317';
const OUT = fileURLToPath(new URL('../artifacts/binance-redesign/', import.meta.url));
mkdirSync(OUT, { recursive: true });
const checks = [];
function check(name, ok, detail = '') {
  checks.push({ name, ok: Boolean(ok), detail: String(detail).slice(0, 600) });
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ' :: ' + String(detail).slice(0, 330) : ''}`);
}
async function waitFor(b, expression, label, timeout = 18000) {
  const started = Date.now();
  while (Date.now() - started < timeout) {
    try { if (await b.js(expression)) return true; } catch {}
    await sleep(200);
  }
  console.log('WAIT_TIMEOUT', label);
  return false;
}

async function adminLogin() {
  const r = await fetch(`${BASE}/api/admin/auth/login`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ username: 'admin', password: process.env.LUMEN_ADMIN_PASSWORD || 'Admin1234!' }),
  });
  return r.headers.getSetCookie().map((v) => v.split(';')[0]).join('; ');
}

const adminCookie = await adminLogin();
console.log('ADMIN_COOKIE', adminCookie ? 'ok' : 'missing');
async function adminFetch(path, options = {}) {
  const r = await fetch(BASE + path, { ...options, headers: { 'content-type': 'application/json', cookie: adminCookie, ...(options.headers || {}) } });
  return { status: r.status, body: await r.json().catch(() => null) };
}

const suffix = Date.now().toString(36).slice(-6);
const username = `binui_${suffix}`;
const password = 'BinanceUi123!';
const displayName = 'Lumen Trader';

async function readTicker(b) {
  return b.js(`(() => {
    const track = document.querySelector('.ribbon-track');
    const style = track ? getComputedStyle(track) : null;
    const links = [...document.querySelectorAll('.ribbon-quote-link')];
    const scripts = [...document.scripts].map((s) => s.src).filter(Boolean);
    return {
      hasExternalMarquee: Boolean(document.querySelector('cs-price-marquee')),
      groups: document.querySelectorAll('.ribbon-track .ribbon-group').length,
      links: links.length,
      hrefs: links.slice(0, 4).map((a) => a.getAttribute('href')),
      allInternal: links.every((a) => (a.getAttribute('href') || '').startsWith('#/trade?symbol=')),
      animationName: style?.animationName || '',
      animationDuration: style?.animationDuration || '',
      animationState: style?.animationPlayState || '',
      rect: track ? track.getBoundingClientRect().toJSON() : null,
      externalScripts: scripts.filter((s) => { try { return new URL(s).origin !== location.origin; } catch { return true; } }),
      bodyText: document.querySelector('.market-ribbon')?.innerText.slice(0, 180) || '',
    };
  })()`);
}

// Desktop first visit in the default (Chinese) locale.
const b = await openBrowser({ port: 9501, width: 1440, height: 1000, profileName: `binance-ui-${suffix}` });
try {
  await b.goto(`${BASE}/?binui=${Date.now()}`, 1500);
  let status = await b.js(`fetch('/api/auth/register',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(${JSON.stringify({ username, displayName, password })})}).then(r=>r.status)`);
  check('desktop QA user can register', status === 201, status);
  const lookup = await adminFetch(`/api/admin/users?search=${encodeURIComponent(username)}&pageSize=10`);
  const user = lookup.body?.data?.items?.find((u) => u.username === username);
  check('admin finds new account', Boolean(user?.id), user?.id || '');
  if (user?.id) {
    const credit = await adminFetch(`/api/admin/users/${user.id}/balance-adjustments`, { method: 'POST', body: JSON.stringify({ direction: 'credit', amount: 1000, reason: 'Binance-style account UI QA' }) });
    check('admin credits 1000 USDT for rich state', credit.status === 201, credit.status);
  }

  // First visit should be Chinese on desktop.
  if (status !== 201) await b.js(`fetch('/api/auth/login',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(${JSON.stringify({ username, password })})}).then(r=>r.status)`);
  await b.goto(`${BASE}/?binui=${Date.now()}#/account`, 1500);
  await waitFor(b, `!!document.querySelector('.acct2-page')`, 'account desktop');
  await waitFor(b, `document.querySelectorAll('.ribbon-quote-link').length >= 12`, 'desktop ticker');
  await sleep(350);
  const t1 = await readTicker(b);
  await sleep(550);
  const t2 = await readTicker(b);
  console.log('TICKER1', JSON.stringify(t1).slice(0, 900));
  check('owned ticker: external CoinStats widget is gone', !t1.hasExternalMarquee);
  check('owned ticker: no external scripts are loaded', t1.externalScripts.length === 0, JSON.stringify(t1.externalScripts));
  check('owned ticker: has two duplicate groups with live quotes', t1.groups === 2 && t1.links >= 20, `groups=${t1.groups} links=${t1.links}`);
  check('owned ticker: all links point to Lumen trade routes', t1.allInternal, JSON.stringify(t1.hrefs));
  check('owned ticker: CSS marquee animation is active', t1.animationName.includes('lumen-tape-scroll') && t1.animationState === 'running', `${t1.animationName} ${t1.animationDuration} ${t1.animationState}`);
  check('owned ticker: track is actually moving', t1.rect && t2.rect && Math.abs(t1.rect.x - t2.rect.x) > 1, `${t1.rect?.x} -> ${t2.rect?.x}`);
  await b.screenshot(OUT + 'ticker-desktop.png');

  const acct = await b.js(`(() => {
    const page = document.querySelector('.acct2-page');
    const rect = page.getBoundingClientRect();
    const total = page.querySelector('.acct2-total > strong')?.innerText || '';
    const statCount = page.querySelectorAll('.acct2-hero-stat').length;
    const navLinks = [...page.querySelectorAll('.acct2-nav-link')];
    const quick = [...page.querySelectorAll('.acct2-quick-link')];
    const hero = page.querySelector('.acct2-hero');
    return {
      h1: page.querySelector('h1')?.innerText || '',
      total, statCount, navCount: navLinks.length,
      activeNav: page.querySelector('.acct2-nav-link.is-active')?.innerText.trim() || '',
      quickCount: quick.length,
      heroBg: hero ? getComputedStyle(hero).backgroundImage.slice(0, 120) : '',
      heroColor: hero ? getComputedStyle(hero).color : '',
      columns: getComputedStyle(page.querySelector('.acct2-columns')).gridTemplateColumns,
      bodyW: document.documentElement.scrollWidth, vw: innerWidth,
      pageRect: { x: rect.x, width: rect.width },
      copyButtons: [...page.querySelectorAll('[data-copy]')].filter((el) => el.offsetParent !== null).length,
      logout: Boolean(page.querySelector('[data-account-logout]')),
      topLinks: [...page.querySelectorAll('.acct2-head-actions a')].map((a) => a.getAttribute('href')),
      orderRows: page.querySelectorAll('.acct2-order-row').length,
      marketRows: page.querySelectorAll('.acct2-market-row').length,
      text: page.innerText.slice(0, 260),
    };
  })()`);
  console.log('ACCOUNT_DESKTOP', JSON.stringify(acct).slice(0, 1100));
  const analytics = await b.js(`fetch('/api/analytics/overview').then(r=>r.json())`);
  const totalNum = Number(String(acct.total).replace(/[^0-9.-]/g, ''));
  check('account redesign renders desktop shell with h1 我的', acct.h1 === '我的', acct.h1);
  check('account hero has dark branded surface and readable light text', acct.heroBg.includes('gradient') && acct.heroColor === 'rgb(237, 244, 255)', acct.heroColor);
  check('account overview shows real analytics total and four hero stats', Math.abs(totalNum - Number(analytics.data?.totalAssets ?? analytics.totalAssets)) < 0.02 && acct.statCount === 4, `${acct.total} vs ${analytics.totalAssets}`);
  check('account sidebar/nav and quick grid are populated', acct.navCount >= 12 && acct.quickCount >= 7 && acct.activeNav.includes('总览'), `${acct.navCount}/${acct.quickCount}/${acct.activeNav}`);
  check('account actions keep internal hash links and login controls', acct.topLinks.every((h) => h.startsWith('#/')) && acct.copyButtons >= 1 && acct.logout, JSON.stringify(acct.topLinks));
  check('account page has no horizontal overflow on 1440', acct.bodyW <= acct.vw, `${acct.bodyW}/${acct.vw}`);
  await b.screenshot(OUT + 'account-desktop.png');
  await b.screenshot(OUT + 'account-desktop-full.png', { fullPage: true });

  const hrefBefore = await b.js('location.href');
  await b.js(`document.querySelector('.ribbon-quote-link').click()`);
  await waitFor(b, `!!document.querySelector('.gate-trade-page')`, 'trade from ticker', 18000);
  await sleep(900);
  const afterClick = await b.js(`({ href: location.href, h1: document.querySelector('.gate-trade-page h1')?.innerText || document.querySelector('#view h1')?.innerText || '', hasChart: Boolean(document.querySelector('[data-trade-chart]')), hasBook: Boolean(document.querySelector('.gt-orderbook-panel')) })`);
  console.log('TICKER_CLICK', JSON.stringify(afterClick).slice(0, 500));
  check('clicking a ticker item opens Lumen trade page in the same tab', afterClick.href.startsWith(`${BASE}/`) && afterClick.href.includes('#/trade?symbol=') && /现货交易台|Trade/.test(afterClick.h1), afterClick.href);
  check('ticker-clicked trade page rendered its chart and orderbook', afterClick.hasChart && afterClick.hasBook, JSON.stringify(afterClick));
  await b.screenshot(OUT + 'trade-from-ticker-desktop.png');
  await b.screenshot(OUT + 'trade-from-ticker-desktop-full.png', { fullPage: true });
} finally {
  await b.close();
}

// Mobile 390 account centre.
const m = await openBrowser({ port: 9502, width: 390, height: 844, profileName: `binance-ui-mobile-${suffix}`, mobile: true });
try {
  await m.goto(`${BASE}/?binui=${Date.now()}`, 1500);
  const loginStatus = await m.js(`fetch('/api/auth/login',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(${JSON.stringify({ username, password })})}).then(r=>r.status)`);
  check('mobile browser logs into the same QA account', loginStatus === 200, loginStatus);
  await m.goto(`${BASE}/?binui=${Date.now()}#/account`, 1500);
  await waitFor(m, `!!document.querySelector('.acct2-page')`, 'account mobile');
  await sleep(900);
  const ma = await m.js(`(() => {
    const page = document.querySelector('.acct2-page');
    const hero = page.querySelector('.acct2-hero');
    const nav = page.querySelector('.acct2-nav');
    const r = hero.getBoundingClientRect();
    return { h1: page.querySelector('h1')?.innerText || '', vw: innerWidth, sw: document.documentElement.scrollWidth,
      hero: {x:r.x,w:r.width,h:r.height}, heroBg:getComputedStyle(hero).backgroundImage.slice(0,80), heroColor:getComputedStyle(hero).color,
      navDirection:getComputedStyle(nav).flexDirection, navScroll:[nav.clientWidth,nav.scrollWidth],
      stats:getComputedStyle(page.querySelector('.acct2-hero-stats')).gridTemplateColumns,
      cols:getComputedStyle(page.querySelector('.acct2-columns')).gridTemplateColumns,
      quickCols:getComputedStyle(page.querySelector('.acct2-quick-grid')).gridTemplateColumns,
      fastFont:getComputedStyle(page.querySelector('.acct2-quick-link strong')).fontSize,
      text:page.innerText.slice(0,200) };
  })()`);
  console.log('ACCOUNT_MOBILE', JSON.stringify(ma).slice(0, 800));
  check('mobile account page fits 390 with no horizontal overflow', ma.vw === 390 && ma.sw <= 390 && ma.h1 === '我的', `${ma.vw}/${ma.sw}/${ma.h1}`);
  check('mobile account hero fits and retains readable text', ma.hero.w <= 390 && ma.hero.x >= 0 && ma.heroBg.includes('gradient') && ma.heroColor === 'rgb(237, 244, 255)', JSON.stringify(ma.hero));
  check('mobile navigation becomes one horizontal strip', ma.navDirection === 'row' && ma.navScroll[1] >= ma.navScroll[0], JSON.stringify(ma.navScroll));
  check('mobile hero stats and content collapse into readable grids', ma.stats.split(' ').length === 2 && ma.cols.split(' ').length === 1 && ma.quickCols.split(' ').length === 2, `${ma.stats} | ${ma.cols} | ${ma.quickCols}`);
  await m.screenshot(OUT + 'account-mobile.png');
  await m.screenshot(OUT + 'account-mobile-full.png', { fullPage: true });

  // Open account sub-pages through the sidebar / card links to make sure old pages still render with the new header.
  await m.js(`document.querySelectorAll('.acct2-nav-link')[4].click()`);
  await waitFor(m, `location.hash.includes('/wallet') && !document.querySelector('.acct2-page')`, 'wallet from nav');
  await sleep(950);
  const wallet = await m.js(`({ h1: document.querySelector('#view h1, .exchange-view h1')?.innerText || '', sw: document.documentElement.scrollWidth, vw: innerWidth, body: document.querySelector('#view')?.innerText.slice(0,120) || '' })`);
  check('mobile sidebar link opens wallet without overflow', wallet.sw <= wallet.vw && /钱包|Wallet/.test(wallet.h1), JSON.stringify(wallet).slice(0, 320));
} finally {
  await m.close();
}

const failed = checks.filter((c) => !c.ok);
const report = { ok: failed.length === 0, total: checks.length, passed: checks.length - failed.length, failed: failed.length, checks, at: new Date().toISOString() };
writeFileSync(OUT + 'ui-report.json', JSON.stringify(report, null, 2));
console.log(`BINANCE_UI total=${checks.length} passed=${report.passed} failed=${report.failed}`);
process.exit(report.ok ? 0 : 1);
