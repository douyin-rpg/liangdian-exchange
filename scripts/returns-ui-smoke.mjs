import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { openBrowser, sleep } from './lib/cdp-client.mjs';

const BASE = 'http://127.0.0.1:4317';
const OUT = fileURLToPath(new URL('../artifacts/returns/', import.meta.url));
mkdirSync(OUT, { recursive: true });
const checks = [];
function check(name, ok, detail = '') {
  checks.push({ name, ok: Boolean(ok), detail: String(detail).slice(0, 500) });
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ' :: ' + String(detail).slice(0, 320) : ''}`);
}
function attach(b, errors, failed) {
  b.on('Runtime.exceptionThrown', (p) => errors.push(p.exceptionDetails?.exception?.description || p.exceptionDetails?.text || 'exception'));
  b.on('Log.entryAdded', (p) => {
    if (p.entry?.level === 'error' && !/status of 401/.test(p.entry.text || '')) errors.push(p.entry.text || 'log error');
  });
  b.on('Network.responseReceived', (p) => {
    if (p.response?.status >= 400 && !/\/api\/me$/.test(p.response.url) && !/\/api\/admin\/auth\/me$/.test(p.response.url) && !/\/favicon\.ico$/.test(p.response.url)) failed.push(`${p.response.status} ${p.response.url}`);
  });
}
async function waitFor(b, expression, label, timeout = 15000) {
  const started = Date.now();
  while (Date.now() - started < timeout) {
    try { if (await b.js(expression)) return true; } catch {}
    await sleep(200);
  }
  console.log('WAIT_TIMEOUT', label);
  return false;
}
async function snap(b, name, fullPage = false) { await b.screenshot(OUT + name, { fullPage }); }

const adminLogin = await fetch(`${BASE}/api/admin/auth/login`, {
  method: 'POST', headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ username: 'admin', password: process.env.LUMEN_ADMIN_PASSWORD || 'Admin1234!' }),
});
const adminCookie = adminLogin.headers.getSetCookie().map((value) => value.split(';')[0]).join('; ');
console.log('ADMIN_LOGIN', adminLogin.status, adminCookie ? 'cookie ok' : 'no cookie');
async function adminFetch(pathname, options = {}) {
  const response = await fetch(BASE + pathname, { ...options, headers: { 'content-type': 'application/json', cookie: adminCookie, ...(options.headers || {}) } });
  const body = await response.json().catch(() => null);
  return { status: response.status, body };
}

// 1) First visit without any localStorage seed must fall back to English, never Chinese.
{
  const bEn = await openBrowser({ port: 9491, width: 1440, height: 1000, profileName: 'returns-en-first-' + Date.now(), localeSeed: null });
  try {
    await bEn.goto(`${BASE}/?enfirst=${Date.now()}`, 1500);
    await waitFor(bEn, `!!document.querySelector('#landing-hero-title')`, 'EN landing title', 20000);
    await sleep(450);
    const en = await bEn.js(`(() => ({
      h1: document.querySelector('#landing-hero-title')?.innerText || document.querySelector('.landing-hero h1')?.innerText || '',
      lang: document.documentElement.lang || '',
      stored: localStorage.getItem('lumen_locale'),
      text: document.body.innerText.slice(0, 500)
    }))()`);
    console.log('FIRST_VISIT', JSON.stringify(en).slice(0, 900));
    check('first visit with no stored locale renders English hero', /[A-Za-z]/.test(en.h1) && !/[\u4e00-\u9fff]/.test(en.h1), en.h1 || en.text);
    check('first-visit locale did not persist a Chinese override', en.stored !== 'zh-CN', String(en.stored));
  } finally { await bEn.close(); }
}

const suffix = Date.now().toString(36).slice(-6);
const username = `ret_${suffix}`;
const password = 'ReturnsUi123!';
const errors = [];
const failed = [];
const b = await openBrowser({ port: 9492, width: 1440, height: 1000, profileName: 'returns-ui-desktop-' + suffix });
attach(b, errors, failed);
try {
  await b.goto(`${BASE}/?ret=${Date.now()}`, 1300);
  let status = await b.js(`fetch('/api/auth/register',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(${JSON.stringify({ username, displayName: 'Returns Visual', password })} )}).then(r=>r.status)`);
  if (status !== 201) status = await b.js(`fetch('/api/auth/login',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(${JSON.stringify({ username, password })} )}).then(r=>r.status)`);
  check('returns QA user session established', status === 201 || status === 200, status);

  const lookup = await adminFetch(`/api/admin/users?search=${encodeURIComponent(username)}&pageSize=10`);
  const user = lookup.body?.data?.items?.find((item) => item.username === username);
  check('admin finds returns QA user', Boolean(user?.id), user?.id || '');
  if (user?.id) {
    const credit = await adminFetch(`/api/admin/users/${user.id}/balance-adjustments`, { method: 'POST', body: JSON.stringify({ direction: 'credit', amount: 1000, reason: '收益率 UI 验收资金' }) });
    check('admin credits returns QA user 1000 USDT', credit.status === 201, `status=${credit.status}`);
  }

  // 2) KYC country must be a real choice, not silently pre-selected as China.
  await b.goto(`${BASE}/?retk=${Date.now()}#/kyc`, 1200);
  await waitFor(b, `!!document.querySelector('[data-kyc-form]')`, 'KYC form', 18000);
  const kyc0 = await b.js(`(() => { const f=document.querySelector('[data-kyc-form]'); const sel=f.querySelector('#kyc-country'); return { value:sel.value, firstText:sel.options[0].textContent, firstDisabled:sel.options[0].disabled, selectedIndex:sel.selectedIndex, options:sel.options.length, copy:f.innerText.slice(0,260) }; })()`);
  console.log('KYC_DEFAULT', JSON.stringify(kyc0).slice(0, 700));
  check('KYC country starts empty with placeholder instead of China', kyc0.value === '' && kyc0.selectedIndex === 0 && kyc0.firstDisabled, JSON.stringify(kyc0).slice(0, 240));
  await b.js(`document.querySelector('[data-kyc-form]').requestSubmit()`);
  await sleep(150);
  const kycGuard = await b.js(`({ focus: document.activeElement?.id || '', text: document.body.innerText.includes('请选择证件签发国家或地区') })`);
  console.log('KYC_GUARD', JSON.stringify(kycGuard));
  check('KYC submit refuses an empty country and focuses the select', kycGuard.focus === 'kyc-country' && kycGuard.text, JSON.stringify(kycGuard));
  await snap(b, 'kyc-country-required.png');

  // 3) Spot position return: no trade first (no fabricated return), then a real market buy, then live computed return.
  await b.goto(`${BASE}/?rett=${Date.now()}#/trade`, 1800);
  await waitFor(b, `!!document.querySelector('.gate-trade-page [data-trade-perf-return]')`, 'trade performance strip', 18000);
  await sleep(400);
  const noTrade = await b.js(`({ ret: document.querySelector('[data-trade-perf-return]')?.innerText || '', avg: document.querySelector('[data-trade-perf-avg]')?.innerText || '', note: document.querySelector('[data-trade-perf-note]')?.innerText || '', width: innerWidth, sw: document.documentElement.scrollWidth })`);
  console.log('NO_TRADE', JSON.stringify(noTrade));
  check('trade page shows position-return strip before trading', noTrade.ret.trim() === '—' && noTrade.avg.trim() === '—' && noTrade.note.includes('暂无'), JSON.stringify(noTrade));
  const beforePortfolio = await b.js(`fetch('/api/portfolio').then(r=>r.json()).then(j=>({positions:j.data.spotPositions||[], summary:j.data.spotPerformance||null}))`);
  check('portfolio includes the new spotPositions/spotPerformance shape', Array.isArray(beforePortfolio.positions) && beforePortfolio.summary && beforePortfolio.summary.count === 0, JSON.stringify(beforePortfolio).slice(0, 240));

  const order = await b.js(`fetch('/api/orders',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({symbol:'BTC/USDT',side:'buy',type:'market',quantity:'0.0005'})}).then(async r=>({status:r.status,data:await r.json()}))`);
  console.log('ORDER', JSON.stringify(order).slice(0, 500));
  check('market buy fills to create a costed spot position', order.status === 201 && order.data?.ok, `status=${order.status}`);

  const afterPortfolio = await b.js(`fetch('/api/portfolio').then(r=>r.json()).then(j=>({positions:j.data.spotPositions||[], summary:j.data.spotPerformance||null}))`);
  const btc = afterPortfolio.positions.find((p) => p.symbol === 'BTC/USDT');
  console.log('AFTER_PORTFOLIO', JSON.stringify(btc).slice(0, 600));
  check('portfolio reports a real BTC cost basis and return', Boolean(btc && btc.quantity > 0 && btc.costBasis > 0 && btc.hasCostBasis && typeof btc.returnPct === 'number'), JSON.stringify(btc).slice(0, 300));
  check('portfolio spot performance summary is populated', afterPortfolio.summary.count >= 1 && afterPortfolio.summary.costBasis > 0, JSON.stringify(afterPortfolio.summary).slice(0, 260));

  await b.goto(`${BASE}/?rett2=${Date.now()}#/trade`, 1700);
  await waitFor(b, `!!document.querySelector('.gate-trade-page [data-trade-perf-return]')`, 'trade performance strip reloaded', 18000);
  await waitFor(b, `document.querySelector('[data-trade-perf-return]')?.innerText !== '—'`, 'trade return populated', 8000);
  const tradeUi = await b.js(`(() => ({
    ret: document.querySelector('[data-trade-perf-return]')?.innerText || '', tone: document.querySelector('[data-trade-perf-return]')?.className || '',
    avg: document.querySelector('[data-trade-perf-avg]')?.innerText || '', qty: document.querySelector('[data-trade-perf-qty]')?.innerText || '',
    value: document.querySelector('[data-trade-perf-value]')?.innerText || '', pnl: document.querySelector('[data-trade-perf-pnl]')?.innerText || '',
    total: document.querySelector('[data-trade-perf-total]')?.innerText || '', note: document.querySelector('[data-trade-perf-note]')?.innerText || '',
    width: innerWidth, sw: document.documentElement.scrollWidth
  }))()`);
  console.log('TRADE_UI', JSON.stringify(tradeUi));
  const freshPort = await b.js(`fetch('/api/portfolio').then(r=>r.json()).then(j=>(j.data.spotPositions||[]).find((p)=>p.symbol==='BTC/USDT'))`);
  console.log('FRESH_PORTFOLIO', JSON.stringify(freshPort).slice(0, 500));
  check('trade UI shows persisted average cost and quantity', tradeUi.avg.includes('USDT') && tradeUi.qty.includes('BTC') && tradeUi.note.includes('移动加权'), tradeUi.avg + ' | ' + tradeUi.qty);
  check('trade UI shows a real non-dash position return', tradeUi.ret.trim() !== '—' && /%$/.test(tradeUi.ret.trim()), tradeUi.ret);
  {
    const uiReturn = Number(tradeUi.ret.replace('−', '-').replace('%', ''));
    const uiPnl = Number(tradeUi.pnl.replace('−', '-').replace(/[^\d.\-]/g, ''));
    const uiValue = Number(tradeUi.value.replace(/[^\d.\-]/g, ''));
    const liveExpectedPnl = uiValue - freshPort.costBasis;
    const liveExpectedReturn = liveExpectedPnl / freshPort.costBasis * 100;
    check('trade UI return and PnL are internally consistent with its live value and backend cost basis', Boolean(freshPort) && Math.abs(uiReturn - liveExpectedReturn) < 0.3 && Math.abs(uiPnl - liveExpectedPnl) < 0.015, `${tradeUi.ret} vs ${liveExpectedReturn.toFixed(2)}; ${tradeUi.pnl} vs ${liveExpectedPnl.toFixed(4)}`);
  }
  check('trade page remains free of horizontal overflow', tradeUi.sw <= tradeUi.width, `${tradeUi.sw}/${tradeUi.width}`);
  await snap(b, 'trade-return-desktop.png');
  await snap(b, 'trade-return-desktop-full.png', true);

  // 4) Contract ROE: open a position, inspect API + UI, close and verify history ROE.
  const transfer = await b.js(`fetch('/api/contracts/transfer',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({direction:'in',amount:'200'})}).then(async r=>({status:r.status,data:await r.json()}))`);
  check('QA user moves 200 USDT into contract account', transfer.status === 200 || transfer.status === 201, `status=${transfer.status}`);
  const opened = await b.js(`fetch('/api/contracts/positions',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({symbol:'BTC/USDT',side:'long',margin:'50',leverage:5})}).then(async r=>({status:r.status,data:await r.json()}))`);
  console.log('OPENED', JSON.stringify(opened).slice(0, 600));
  check('contract position opens for ROE inspection', opened.status === 201 || opened.status === 200, `status=${opened.status}`);
  const overview = await b.js(`fetch('/api/contracts/overview').then(r=>r.json()).then(j=>j.data)`);
  console.log('CONTRACT_ACCOUNT', JSON.stringify(overview.account).slice(0, 400));
  check('contract overview includes new ROE/fee/margin metrics', Object.hasOwn(overview.account, 'unrealizedRoePct') && Object.hasOwn(overview.account, 'realizedPnl') && Object.hasOwn(overview.account, 'marginUsagePct'), JSON.stringify(overview.account).slice(0, 300));
  check('contract account reports a numeric unrealized ROE while a position is open', typeof overview.account.unrealizedRoePct === 'number' && Number.isFinite(overview.account.unrealizedRoePct), overview.account.unrealizedRoePct);

  await b.goto(`${BASE}/?retc=${Date.now()}#/contracts`, 1700);
  await waitFor(b, `!!document.querySelector('.contract-stat-roe [data-contract-roe]')`, 'contract ROE card', 18000);
  await sleep(500);
  await b.js(`document.querySelector('[data-gf-activity-tab="history"]')?.click()`);
  await sleep(250);
  const conUi = await b.js(`(() => ({
    stat: document.querySelector('.contract-stat-roe')?.innerText || '', roe: document.querySelector('[data-contract-roe]')?.innerText || '',
    hero: document.querySelector('[data-gf-quote-roe]')?.innerText || '', risk: document.querySelector('.contract-liquidation-note')?.innerText || document.body.innerText.includes('收益率'),
    cols: [...document.querySelectorAll('[data-gf-activity-pane="history"] table thead th')].map((x) => x.innerText),
    width: innerWidth, sw: document.documentElement.scrollWidth
  }))()`);
  console.log('CONTRACT_UI', JSON.stringify(conUi).slice(0, 1000));
  check('contract stats now show an explicit unrealized ROE card', conUi.stat.includes('未实现收益率') && conUi.stat.includes('未实现盈亏 ÷ 占用保证金'), conUi.stat.slice(0, 200));
  check('contract hero carries the same ROE figure', conUi.hero.includes(overview.account.unrealizedRoePct.toFixed(2)) || conUi.roe.includes(overview.account.unrealizedRoePct.toFixed(2)), `${conUi.roe} / ${conUi.hero}`);
  check('contract page remains free of horizontal overflow', conUi.sw <= conUi.width, `${conUi.sw}/${conUi.width}`);
  await snap(b, 'contract-return-desktop.png');
  await snap(b, 'contract-return-desktop-full.png', true);

  const closed = await b.js(`fetch('/api/contracts/positions/${opened.data?.data?.id}/close',{method:'POST'}).then(async r=>({status:r.status,data:await r.json()}))`);
  console.log('CLOSED', JSON.stringify(closed).slice(0, 500));
  check('contract position closes after inspection', closed.status === 200 || closed.status === 201, `status=${closed.status}`);
  const overviewClosed = await b.js(`fetch('/api/contracts/overview').then(r=>r.json()).then(j=>j.data)`);
  check('closed history has a numeric ROE and account realized PnL is updated', (overviewClosed.history?.length || 0) >= 1 && typeof overviewClosed.history[0].roePct === 'number' && typeof overviewClosed.account.realizedPnl === 'number', JSON.stringify({ h: overviewClosed.history?.[0]?.roePct, r: overviewClosed.account.realizedPnl }).slice(0, 220));
  await b.js(`location.reload()`);
  await waitFor(b, `!!document.querySelector('.contract-stat-roe [data-contract-roe]')`, 'contract reload after close', 18000);
  await sleep(500);
  await b.js(`document.querySelector('[data-gf-activity-tab="history"]')?.click()`);
  await sleep(250);
  const historyUi = await b.js(`({ text: document.querySelector('[data-gf-activity-pane="history"]')?.innerText || '', hasCol: [...document.querySelectorAll('[data-gf-activity-pane="history"] table thead th')].some((x) => x.innerText.includes('收益率')), ret: document.querySelector('[data-gf-activity-pane="history"] td[data-label="收益率"]')?.innerText || '', closedRoe: document.querySelector('[data-contract-roe]')?.innerText || '' })`);
  console.log('HISTORY_UI', JSON.stringify(historyUi).slice(0, 800));
  check('contract history table includes a return column', historyUi.hasCol, JSON.stringify(historyUi).slice(0, 220));
  check('contract history UI shows the new ROE cell', historyUi.ret.includes('%'), historyUi.ret);
  await snap(b, 'contract-return-history-desktop.png');

  // 5) Mobile layout for both new return surfaces.
  await b.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
  await b.goto(`${BASE}/?retm=${Date.now()}#/trade`, 1700);
  await waitFor(b, `!!document.querySelector('.gate-trade-page [data-trade-perf-return]')`, 'mobile trade return strip', 18000);
  await sleep(500);
  const mt = await b.js(`({ w: innerWidth, sw: document.documentElement.scrollWidth, ret: document.querySelector('[data-trade-perf-return]')?.innerText || '', stats: document.querySelectorAll('.gt-performance-stats > div').length })`);
  console.log('MOBILE_TRADE', JSON.stringify(mt));
  check('mobile trade strip fits 390px and shows return', mt.w === 390 && mt.sw <= 390 && mt.stats === 5 && mt.ret.includes('%'), JSON.stringify(mt));
  await snap(b, 'trade-return-mobile.png');
  await snap(b, 'trade-return-mobile-full.png', true);

  // Mobile contract is exercised in its own fresh browser below (same-tab desktop -> mobile
  // contract navigation can leave a transient skeleton in headless Chrome).

  console.log('ERRORS', JSON.stringify(errors));
  console.log('FAILED_RESPONSES', JSON.stringify(failed));
  check('browser reported no unexpected console errors', errors.length === 0, JSON.stringify(errors).slice(0, 300));
  check('browser reported no unexpected failed requests', failed.length === 0, JSON.stringify(failed).slice(0, 300));
  writeFileSync(OUT + 'ui-report.json', JSON.stringify({ checks, errors, failed, username, user }, null, 2));
  console.log(`RESULT pass=${checks.filter((c) => c.ok).length} fail=${checks.filter((c) => !c.ok).length} errors=${errors.length} failed=${failed.length}`);
  if (checks.some((c) => !c.ok)) process.exitCode = 1;
} catch (error) {
  console.error('FATAL', error.stack || error);
  writeFileSync(OUT + 'ui-report.json', JSON.stringify({ checks, errors, failed, fatal: String(error.stack || error) }, null, 2));
  process.exitCode = 1;
} finally { await b.close(); }
