import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { openBrowser, sleep } from './lib/cdp-client.mjs';

const BASE = 'http://127.0.0.1:4317';
const OUT = fileURLToPath(new URL('../artifacts/analytics/', import.meta.url));
mkdirSync(OUT, { recursive: true });
const checks = [];
function check(name, ok, detail = '') {
  checks.push({ name, ok: Boolean(ok), detail: String(detail).slice(0, 420) });
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ' :: ' + String(detail).slice(0, 240) : ''}`);
}
function attach(b, errors, failed) {
  b.on('Runtime.exceptionThrown', (p) => errors.push(p.exceptionDetails?.exception?.description || p.exceptionDetails?.text || 'exception'));
  b.on('Log.entryAdded', (p) => {
    if (p.entry?.level === 'error' && !/status of 401/.test(p.entry.text || '')) errors.push(p.entry.text || 'log error');
  });
  b.on('Network.responseReceived', (p) => {
    if (p.response?.status >= 400 && !/\/api\/me$/.test(p.response.url) && !/\/favicon\.ico$/.test(p.response.url)) {
      failed.push(`${p.response.status} ${p.response.url}`);
    }
  });
}
async function waitFor(b, expression, label, timeout = 15000) {
  const started = Date.now();
  while (Date.now() - started < timeout) {
    if (await b.js(expression)) return true;
    await sleep(200);
  }
  console.log('WAIT_TIMEOUT', label);
  return false;
}
async function snap(b, name, fullPage = false) {
  await b.screenshot(OUT + name, { fullPage });
}

const suffix = Date.now().toString(36).slice(-6);
const username = `anui_${suffix}`;
const password = 'AnalyticsUi123!';
const errors = [];
const failed = [];

// Admin session is used only to add a realistic test balance to the new QA user.
const adminLogin = await fetch(`${BASE}/api/admin/auth/login`, {
  method: 'POST', headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ username: 'admin', password: process.env.LUMEN_ADMIN_PASSWORD || 'Admin1234!' }),
});
const adminCookie = adminLogin.headers.getSetCookie().map((value) => value.split(';')[0]).join('; ');
console.log('ADMIN_LOGIN', adminLogin.status, adminCookie ? 'cookie ok' : 'no cookie');
async function adminFetch(pathname, options = {}) {
  const response = await fetch(BASE + pathname, {
    ...options,
    headers: { 'content-type': 'application/json', cookie: adminCookie, ...(options.headers || {}) },
  });
  const body = await response.json().catch(() => null);
  return { status: response.status, body };
}

const b = await openBrowser({ port: 9495, width: 1440, height: 1000, profileName: 'analytics-ui-desktop' });
attach(b, errors, failed);
try {
  await b.goto(`${BASE}/?anui=${Date.now()}`, 1300);
  let status = await b.js(`fetch('/api/auth/register',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(${JSON.stringify({ username, displayName: 'Analytics Visual', password })} )}).then(r=>r.status)`);
  if (status !== 201) status = await b.js(`fetch('/api/auth/login',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(${JSON.stringify({ username, password })} )}).then(r=>r.status)`);
  check('analytics test user session established', status === 201 || status === 200, status);

  // Establish a zero opening snapshot first, as a real user visiting their
  // portfolio before the first deposit would. The later report can then
  // separate the deposit from the trading result.
  const opening = await b.js(`fetch('/api/analytics/overview').then(r=>r.json())`);
  check('first overview establishes zero opening baseline', opening?.ok && opening.data.totalAssets === 0 && opening.data.totalReturnPct === null, JSON.stringify(opening?.data || null).slice(0, 180));

  const lookup = await adminFetch(`/api/admin/users?search=${encodeURIComponent(username)}&pageSize=10`);
  const user = lookup.body?.data?.items?.find((item) => item.username === username);
  console.log('LOOKUP', lookup.status, JSON.stringify(lookup.body?.data?.items?.map((item) => ({ id: item.id, username: item.username, keys: Object.keys(item) }))).slice(0, 500));
  check('admin can locate analytics QA user', Boolean(user?.id), `user id ${user?.id}`);
  if (user?.id) {
    const credit = await adminFetch(`/api/admin/users/${user.id}/balance-adjustments`, {
      method: 'POST', body: JSON.stringify({ direction: 'credit', amount: 1000, reason: '资产分析 UI 验收资金' }),
    });
    console.log('CREDIT', credit.status, JSON.stringify(credit.body).slice(0, 280));
    check('admin credits QA user 1000 USDT', credit.status === 201, credit.status);
  }

  const swap = await b.js(`fetch('/api/swap',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({fromAsset:'USDT',toAsset:'BTC',amount:100})}).then(async r=>({status:r.status,data:await r.json()}))`);
  console.log('SWAP', JSON.stringify(swap).slice(0, 350));
  check('QA user performs a 100 USDT swap to create real PnL', swap.status === 201, swap.status);

  await b.goto(`${BASE}/?anui=${Date.now()}#/analytics`, 1800);
  let ready = await waitFor(b, `!!document.querySelector('.analytics-page h1') && !document.querySelector('.skeleton-shimmer')`, 'analytics page ready', 20000);
  check('analytics page renders', ready, await b.js(`document.querySelector('.exchange-view h1')?.innerText || ''`));
  await sleep(600);
  const initial = await b.js(`(() => {
    const page = document.querySelector('.analytics-page');
    const overview = window.__anOverview = null;
    const pick = (sel) => [...document.querySelectorAll(sel)].map((el) => el.innerText.replace(/\\s+/g,' ').trim());
    return {
      h1: document.querySelector('.exchange-view h1')?.innerText || '',
      kpis: pick('.an-kpi'),
      rangeButtons: pick('.an-range-btn'),
      activeRange: document.querySelector('.an-range-btn.is-active')?.dataset.anRange || '',
      chip: document.querySelector('.an-range-chip')?.innerText || '',
      change: document.querySelector('[data-an-change]')?.innerText || '',
      chartSvg: !!document.querySelector('[data-an-chart] svg'),
      chartCircles: document.querySelectorAll('[data-an-chart] circle').length,
      components: pick('.an-composition-row'),
      trading: document.querySelector('.an-detail-card')?.innerText?.replace(/\\s+/g,' ').slice(0, 240) || '',
      method: page?.innerText.includes('报告口径') || false,
      width: innerWidth, scrollWidth: document.documentElement.scrollWidth,
      height: document.documentElement.scrollHeight,
      nav: [...document.querySelectorAll('.top-nav a, .desktop-nav a, a')].filter((a) => a.getAttribute('href') === '#/analytics').length,
    };
  })()`);
  console.log('INITIAL', JSON.stringify(initial).slice(0, 1800));
  check('analytics h1 and summary copy are present', initial.h1 === '资产分析报告' && initial.method, initial.h1);
  check('analytics shows 4 KPI cards and 7 range buttons', initial.kpis.length === 4 && initial.rangeButtons.length === 7, `${initial.kpis.length}/${initial.rangeButtons.length}`);
  check('analytics defaults to 7d with a real non-zero report', initial.activeRange === '7d' && initial.chip.includes('近 7 天') && Number(initial.change.replace(/[^0-9.-]/g, '')) > 900, `${initial.activeRange} / ${initial.change}`);
  check('analytics renders chart SVG and composition bars', initial.chartSvg && initial.chartCircles >= 1 && initial.components.length === 4, `${initial.chartSvg}/${initial.chartCircles}/${initial.components.length}`);
  check('analytics desktop has no horizontal overflow', initial.width === initial.scrollWidth, `${initial.scrollWidth}/${initial.width}`);
  check('analytics is linked from navigation', initial.nav >= 1, initial.nav);
  await snap(b, 'analytics-desktop.png');
  await snap(b, 'analytics-desktop-full.png', true);

  // 30 day period: request is real, UI must replace chip and rebuild the chart.
  await b.js(`document.querySelector('[data-an-range="30d"]').click()`);
  const switched = await waitFor(b, `document.querySelector('.an-range-btn.is-active')?.dataset.anRange === '30d' && document.querySelector('.an-range-chip')?.innerText.includes('近 30 天')`, '30d range applied');
  const afterSwitch = await b.js(`({ chip:document.querySelector('.an-range-chip')?.innerText, active:document.querySelector('.an-range-btn.is-active')?.dataset.anRange, chart:!!document.querySelector('[data-an-chart] svg'), hash:location.hash })`);
  console.log('SWITCH30', JSON.stringify(afterSwitch));
  check('30d range switch updates report and chart', switched && afterSwitch.active === '30d' && afterSwitch.chart, JSON.stringify(afterSwitch).slice(0, 220));

  // Custom range: form appears, submit triggers custom report and fills date label.
  await b.js(`document.querySelector('[data-an-range="custom"]').click()`);
  const customVisible = await waitFor(b, `!document.querySelector('[data-an-custom-form]').hidden`, 'custom form shown');
  const start = new Date(Date.now() - 6 * 86400000).toISOString().slice(0, 10);
  const end = new Date().toISOString().slice(0, 10);
  const customBits = await b.js(`(() => { const f=document.querySelector('[data-an-custom-form]'); f.elements.start.value=${JSON.stringify(start)}; f.elements.end.value=${JSON.stringify(end)}; f.dispatchEvent(new Event('submit',{bubbles:true,cancelable:true})); return true; })()`);
  const customApplied = await waitFor(b, `document.querySelector('.an-range-btn.is-active')?.dataset.anRange === 'custom' && location.hash.includes('range=custom') && !!document.querySelector('.an-custom-dates')?.innerText.trim()`, 'custom range applied');
  const afterCustom = await b.js(`({ chip:document.querySelector('.an-range-chip')?.innerText, dates:document.querySelector('.an-custom-dates')?.innerText, hash:location.hash, active:document.querySelector('.an-range-btn.is-active')?.dataset.anRange })`);
  console.log('CUSTOM', JSON.stringify(afterCustom));
  check('custom date range reports and reflects in URL', customVisible && customApplied && afterCustom.active === 'custom' && afterCustom.chip.length > 0, JSON.stringify(afterCustom).slice(0, 220));

  // Refresh action should show the success toast and keep the active tab.
  await b.js(`document.querySelector('[data-an-refresh]').click()`);
  const refreshed = await waitFor(b, `[...document.querySelectorAll('.toast')].some(x => x.innerText.includes('资产报告已刷新'))`, 'refresh toast');
  const afterRefresh = await b.js(`({ active:document.querySelector('.an-range-btn.is-active')?.dataset.anRange, chart:!!document.querySelector('[data-an-chart] svg'), pending:document.querySelector('[data-an-refresh]')?.disabled })`);
  console.log('REFRESH', JSON.stringify(afterRefresh));
  check('refresh report succeeds without losing selected range', refreshed && afterRefresh.active === 'custom' && afterRefresh.chart && !afterRefresh.pending, JSON.stringify(afterRefresh).slice(0, 200));

  // Portfolio overview: the new personal performance strip must use analytics overview.
  await b.goto(`${BASE}/?anui=${Date.now()}#/portfolio`, 1800);
  const pReady = await waitFor(b, `!!document.querySelector('.portfolio-perf') && !document.querySelector('.skeleton-shimmer')`, 'portfolio performance ready', 20000);
  await sleep(700);
  const portfolio = await b.js(`(() => ({
    h1: document.querySelector('.exchange-view h1')?.innerText || '',
    perf: [...document.querySelectorAll('.pf-perf-item')].map((el) => el.innerText.replace(/\\s+/g,' ').trim()),
    link: document.querySelector('.portfolio-perf-link')?.getAttribute('href') || '',
    equity: document.querySelector('[data-equity-total]')?.innerText?.trim() || '',
    width: innerWidth, scrollWidth: document.documentElement.scrollWidth,
  }))()`);
  console.log('PORTFOLIO', JSON.stringify(portfolio).slice(0, 1400));
  check('portfolio shows the personal return / P&L analytics strip', pReady && portfolio.perf.length === 4 && portfolio.perf[0].includes('累计收益率'), portfolio.perf[0]);
  check('portfolio equity uses all-account overview and has analytics link', Number(portfolio.equity.replace(/[^0-9.-]/g, '')) > 990 && portfolio.link === '#/analytics', `${portfolio.equity} -> ${portfolio.link}`);
  check('portfolio desktop has no horizontal overflow after strip', portfolio.width === portfolio.scrollWidth, `${portfolio.scrollWidth}/${portfolio.width}`);
  await snap(b, 'portfolio-with-performance-desktop.png');
  await snap(b, 'portfolio-with-performance-desktop-full.png', true);

  await b.js(`document.querySelector('.portfolio-perf-link').click()`);
  const viaLink = await waitFor(b, `location.hash.startsWith('#/analytics') && !!document.querySelector('.analytics-page h1')`, 'portfolio link opens analytics', 16000);
  check('portfolio analytics link navigates to analytics page', viaLink, await b.js(`location.hash`));
} catch (error) {
  check('desktop analytics UI test exception', false, error.stack || error.message);
}
await b.close();

const mobileErrors = [];
const mobileFailed = [];
const m = await openBrowser({ port: 9496, width: 390, height: 844, profileName: 'analytics-ui-mobile' });
attach(m, mobileErrors, mobileFailed);
try {
  await m.goto(`${BASE}/?anui=${Date.now()}`, 1300);
  let loginStatus = await m.js(`fetch('/api/auth/login',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(${JSON.stringify({ username, password })} )}).then(r=>r.status)`);
  check('mobile analytics session login', loginStatus === 200, loginStatus);
  await m.goto(`${BASE}/?anui=${Date.now()}#/analytics`, 1800);
  const mReady = await waitFor(m, `!!document.querySelector('.analytics-page h1') && !document.querySelector('.skeleton-shimmer')`, 'mobile analytics ready', 20000);
  await sleep(600);
  const mobile = await m.js(`(() => ({
    h1: document.querySelector('.exchange-view h1')?.innerText || '',
    kpiCount: document.querySelectorAll('.an-kpi').length,
    rangeCount: document.querySelectorAll('.an-range-btn').length,
    active: document.querySelector('.an-range-btn.is-active')?.dataset.anRange,
    change: document.querySelector('[data-an-change]')?.innerText || '',
    chart: !!document.querySelector('[data-an-chart] svg'),
    width: innerWidth, scrollWidth: document.documentElement.scrollWidth,
    height: document.documentElement.scrollHeight,
    bodyText: document.querySelector('.analytics-page')?.innerText?.replace(/\\s+/g,' ').slice(0, 320) || '',
  }))()`);
  console.log('MOBILE', JSON.stringify(mobile).slice(0, 1300));
  check('mobile 390 analytics renders with KPIs and chart', mReady && mobile.kpiCount === 4 && mobile.chart && mobile.active === '7d', `${mobile.kpiCount}/${mobile.chart}/${mobile.active}`);
  check('mobile analytics fits 390 without horizontal overflow', mobile.width === 390 && mobile.scrollWidth === mobile.width, `${mobile.scrollWidth}/${mobile.width}`);
  await snap(m, 'analytics-mobile.png');
  await snap(m, 'analytics-mobile-full.png', true);
  await m.js(`document.querySelector('[data-an-range="30d"]').click()`);
  const mSwitch = await waitFor(m, `document.querySelector('.an-range-btn.is-active')?.dataset.anRange === '30d'`, 'mobile range switch');
  check('mobile range switch works', mSwitch, await m.js(`document.querySelector('.an-range-chip')?.innerText || ''`));
  await m.goto(`${BASE}/?anui=${Date.now()}#/portfolio`, 1800);
  const pmReady = await waitFor(m, `!!document.querySelector('.portfolio-perf') && !document.querySelector('.skeleton-shimmer')`, 'mobile portfolio performance ready', 20000);
  await sleep(500);
  const mobilePortfolio = await m.js(`(() => ({
    perf: document.querySelectorAll('.pf-perf-item').length,
    link: document.querySelector('.portfolio-perf-link')?.getAttribute('href') || '',
    width: innerWidth, scrollWidth: document.documentElement.scrollWidth,
  }))()`);
  console.log('MOBILE_PORTFOLIO', JSON.stringify(mobilePortfolio));
  check('mobile portfolio performance and link render', pmReady && mobilePortfolio.perf === 4 && mobilePortfolio.link === '#/analytics', JSON.stringify(mobilePortfolio));
  check('mobile portfolio fits 390 after adding performance', mobilePortfolio.width === 390 && mobilePortfolio.scrollWidth === mobilePortfolio.width, `${mobilePortfolio.scrollWidth}/${mobilePortfolio.width}`);
  await snap(m, 'portfolio-with-performance-mobile.png');
  await snap(m, 'portfolio-with-performance-mobile-full.png', true);
} catch (error) {
  check('mobile analytics UI test exception', false, error.stack || error.message);
}
await m.close();

const errorsAll = [...errors, ...mobileErrors];
const failedAll = [...failed, ...mobileFailed];
check('no unexpected browser exceptions or failed requests', errorsAll.length === 0 && failedAll.length === 0, JSON.stringify({ errorsAll, failedAll }).slice(0, 500));
const failedChecks = checks.filter((item) => !item.ok);
const report = { ok: failedChecks.length === 0, username, passed: checks.length - failedChecks.length, total: checks.length, checks, errors: errorsAll, failedRequests: failedAll };
writeFileSync(OUT + 'ui-report.json', JSON.stringify(report, null, 2));
console.log(`ANALYTICS_UI ${report.passed}/${report.total} ${report.ok ? 'PASS' : 'FAIL'}`);
if (!report.ok) process.exitCode = 1;
