// Run after scripts/trading-smoke.mjs (same clean database, with trade_smoke + PEPE/USDT).
import { mkdirSync, writeFileSync } from 'node:fs';
import { openBrowser, sleep } from './lib/cdp-client.mjs';

const base = 'http://127.0.0.1:4317';
const ADMIN_PASSWORD = process.env.LUMEN_ADMIN_PASSWORD || 'Admin1234!';
const out = new URL('../artifacts/contract-live/', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');
mkdirSync(out, { recursive: true });
const b = await openBrowser({ port: 9473, width: 1440, height: 1000, profileName: 'contract-live' });
const errors = [];
const failed = [];
const historyCalls = [];
const bookCalls = [];
let historyUrl = '';
const checks = [];
function check(name, ok, detail = '') {
  checks.push({ name, ok: !!ok, detail: String(detail).slice(0, 500) });
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ' :: ' + String(detail).slice(0, 260) : ''}`);
}
b.on('Runtime.consoleAPICalled', (p) => { if (p.type === 'error') errors.push('console: ' + (p.args || []).map((a) => a.value || a.description || '').join(' ')); });
b.on('Runtime.exceptionThrown', (p) => errors.push('exception: ' + (p.exceptionDetails?.exception?.description || p.exceptionDetails?.text)));
  b.on('Network.responseReceived', (p) => {
    if (p.response.status < 400 || p.response.url.endsWith('/api/me')) return;
    // The built-in protection assertion deliberately PATCHes BTC and expects 400.
    if (p.response.status === 400 && /\/api\/admin\/coins\/BTC$/.test(new URL(p.response.url).pathname)) return;
    failed.push(`${p.response.status} ${p.response.url}`);
  });
b.on('Network.requestWillBeSent', (p) => {
  const url = p.request.url;
  if (url.includes('/api/markets/') && url.includes('/history')) historyCalls.push({ url, at: Date.now() });
  if (url.includes('/orderbook')) bookCalls.push({ url, at: Date.now() });
  if (!historyUrl && url.includes('/api/markets/BTC')) historyUrl = url;
});
const js = (code) => b.js(code);
const sleepMs = sleep;
async function waitFor(expression, label, timeout = 12000) {
  const start = Date.now();
  while (Date.now() - start < timeout) {
    try { if (await js(expression)) return true; } catch { /* still rendering */ }
    await sleepMs(120);
  }
  throw new Error('timeout: ' + label);
}

try {
  await b.goto(base + '/', 1000);
  const login = await js(`fetch('/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: 'trade_smoke', password: 'TradePass123!' }) }).then(r => r.status)`);
  check('trade_smoke session available (run trading smoke first)', login === 200, login);
  await b.goto(base + '/?_s=contract-live#/contracts', 1400);
  await waitFor(`!!document.querySelector('.contracts-page-pro [data-contract-chart] .pro-chart-svg')`, 'contract live chart');
  await sleepMs(700);

  const first = await js(`({
    chart: !!document.querySelector('.contracts-page-pro .pro-chart'),
    candles: document.querySelectorAll('.contracts-page-pro .pro-body').length,
    volumes: document.querySelectorAll('.contracts-page-pro .pro-volume').length,
    caption: document.querySelector('[data-contract-chart-caption]')?.textContent || '',
    source: document.querySelector('[data-contract-chart-source]')?.textContent || '',
    liveClass: document.querySelector('[data-contract-chart-live]')?.classList.contains('is-live') || false,
    volumeText: document.querySelector('[data-contract-volume]')?.textContent || '',
    highText: document.querySelector('[data-contract-high]')?.textContent || '',
    lowText: document.querySelector('[data-contract-low]')?.textContent || '',
    priceText: document.querySelector('[data-contract-price]')?.textContent || '',
    orderRows: document.querySelectorAll('.contract-book-row').length,
    asks: document.querySelectorAll('.contract-book-row.ask').length,
    bids: document.querySelectorAll('.contract-book-row.bid').length,
    mid: document.querySelector('.contract-book-mid b')?.textContent || '',
    ratio: document.querySelector('.contract-book-ratio')?.innerText || '',
    width: document.documentElement.scrollWidth,
    view: innerWidth,
  })`);
  console.log('INITIAL', JSON.stringify(first));
  check('contract page renders professional live chart', first.chart && first.candles >= 60 && first.volumes >= 60, JSON.stringify({ candles: first.candles, volumes: first.volumes }));
  check('built-in chart is labeled as Gate real-time data', first.caption.includes('实时同步中') && first.source.includes('Gate.io'), first.caption + ' / ' + first.source);
  check('built-in 24h turnover / high / low are populated', first.volumeText !== '—' && first.highText !== '—' && first.lowText !== '—', `${first.volumeText} ${first.highText} ${first.lowText}`);
  check('order book renders both sides with depth bars', first.orderRows >= 12 && first.asks > 0 && first.bids > 0 && /%/.test(first.ratio), JSON.stringify({ rows: first.orderRows, asks: first.asks, bids: first.bids, ratio: first.ratio }));
  check('desktop contract page has no horizontal overflow', first.width === 1440, JSON.stringify({ width: first.width, view: first.view }));
  await b.screenshot(out + 'contract-live-desktop.png', { fullPage: true });

  const meta = await js(`(async () => {
    const r = await fetch('/api/markets/BTC%2FUSDT/history?points=120&interval=15&fresh=1');
    const j = await r.json();
    const o = (await (await fetch('/api/contracts/overview')).json()).data;
    return { status: r.status, j: j.data, market: o.markets.find(m => m.symbol === 'BTC/USDT') };
  })()`);
  console.log('META', JSON.stringify({ status: meta.status, source: meta.j?.candleSource, isLive: meta.j?.isLive, interval: meta.j?.interval, count: meta.j?.candleCount, updatedAt: meta.j?.updatedAt, market: meta.market }).slice(0, 1000));
  check('history API returns live Gate candles with fresh timestamp', meta.status === 200 && meta.j?.isLive === true && meta.j?.candleSource === 'gate' && meta.j?.candleCount === 120 && Date.now() - Number(meta.j?.updatedAt) < 30000, JSON.stringify({ updatedAt: meta.j?.updatedAt, now: Date.now(), candleCount: meta.j?.candleCount }));
  const lastCandle = meta.j?.candles?.at(-1);
  check('latest live candle closes close to the contract mark price', lastCandle && Math.abs(lastCandle.close - meta.market.price) / meta.market.price < 0.01, JSON.stringify({ close: lastCandle?.close, mark: meta.market?.price }));
  check('contract overview exposes live volume + high/low for chart header', meta.market?.dataSource === 'gate' && meta.market?.volume24 > 1000000 && meta.market?.high24 > 0 && meta.market?.low24 > 0, JSON.stringify(meta.market).slice(0, 380));

  const beforeRealtime = {
    history: historyCalls.length,
    book: bookCalls.length,
    snapshot: await js(`({ caption: document.querySelector('[data-contract-chart-caption]')?.textContent || '', price: document.querySelector('[data-contract-price]')?.textContent || '', volume: document.querySelector('[data-contract-volume]')?.textContent || '', last: document.querySelector('.contracts-page-pro .pro-last-tag-text')?.textContent || '', mid: document.querySelector('.contract-book-mid b')?.textContent || '', legend: document.querySelector('[data-pro-legend]')?.textContent || '' })`),
  };
  await waitFor(`(() => { const before = ${JSON.stringify(beforeRealtime.snapshot)}; const now = { caption: document.querySelector('[data-contract-chart-caption]')?.textContent || '', price: document.querySelector('[data-contract-price]')?.textContent || '', volume: document.querySelector('[data-contract-volume]')?.textContent || '', last: document.querySelector('.contracts-page-pro .pro-last-tag-text')?.textContent || '', mid: document.querySelector('.contract-book-mid b')?.textContent || '', legend: document.querySelector('[data-pro-legend]')?.textContent || '' }; return Object.keys(before).some(k => before[k] !== now[k]); })()`, 'live ticker/chart refresh', 13000);
  const timerDeadline = Date.now() + 14000;
  while (Date.now() < timerDeadline && (historyCalls.length <= beforeRealtime.history || bookCalls.length <= beforeRealtime.book)) await sleepMs(200);
  const afterRealtime = await js(`({ historyCalls: ${historyCalls.length}, bookCalls: ${bookCalls.length}, snapshot: { caption: document.querySelector('[data-contract-chart-caption]')?.textContent || '', price: document.querySelector('[data-contract-price]')?.textContent || '', volume: document.querySelector('[data-contract-volume]')?.textContent || '', last: document.querySelector('.contracts-page-pro .pro-last-tag-text')?.textContent || '', mid: document.querySelector('.contract-book-mid b')?.textContent || '', legend: document.querySelector('[data-pro-legend]')?.textContent || '' } })`);
  console.log('LIVE_AFTER', JSON.stringify(afterRealtime));
  check('chart refreshes on a timer (history request with fresh=1)', historyCalls.length > beforeRealtime.history && historyCalls.slice(-1)[0].url.includes('fresh=1'), JSON.stringify(historyCalls.map(x => x.url.split('/api')[1]).slice(-4)));
  check('order book refreshes on a timer', bookCalls.length > beforeRealtime.book, JSON.stringify(bookCalls.slice(-2).map(x => x.url.split('/api')[1])));
  check('visible price, K-line or 24h turnover changes live', Object.keys(beforeRealtime.snapshot).some((key) => beforeRealtime.snapshot[key] !== afterRealtime.snapshot[key]), JSON.stringify({ before: beforeRealtime.snapshot, after: afterRealtime.snapshot }).slice(0, 650));

  await js(`document.querySelector('[data-contract-pick="ETH/USDT"]').click()`);
  await waitFor(`document.querySelector('[data-contract-symbol]').value === 'ETH/USDT' && document.querySelector('[data-contract-chart-symbol]')?.textContent === 'ETH/USDT' && Number(document.querySelector('.contract-book-mid b')?.textContent.replace(/,/g, '')) < 10000`, 'ETH chart + order book switch', 15000);
  const switched = await js(`({ selected: document.querySelector('[data-contract-symbol]').value, chartSymbol: document.querySelector('[data-contract-chart-symbol]')?.textContent || '', caption: document.querySelector('[data-contract-chart-caption]')?.textContent || '', source: document.querySelector('[data-contract-chart-source]')?.textContent || '', limit: document.querySelector('[data-contract-volume]')?.textContent || '', mid: document.querySelector('.contract-book-mid b')?.textContent || '' })`);
  check('switching contract drives chart + order book to ETH', switched.selected === 'ETH/USDT' && switched.chartSymbol === 'ETH/USDT' && switched.caption.includes('实时同步中') && switched.source.includes('Gate.io'), JSON.stringify(switched));
  // The chart header updates as soon as the click is handled; its network
  // refresh is asynchronous. Give the request a moment to arrive before
  // asserting on the recorded traffic (avoid a timing-only failure).
  let ethHistorySeen = false;
  for (let i = 0; i < 50; i++) {
    ethHistorySeen = historyCalls.some(x => decodeURIComponent(x.url).includes('ETH/USDT') && x.url.includes('fresh=1'));
    if (ethHistorySeen) break;
    await sleepMs(100);
  }
  check('ETH live history request was issued after switch', ethHistorySeen, historyCalls.length);
  await b.screenshot(out + 'contract-live-eth-desktop.png', { fullPage: true });

  const adminResult = await js(`(async () => {
    let r = await fetch('/api/admin/auth/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username: 'admin', password: ${JSON.stringify(ADMIN_PASSWORD)} }) });
    const login = r.status;
    r = await fetch('/api/admin/coins');
    const list = (await r.json()).data;
    const custom = list.items.find(x => x.isCustom);
    const builtin = list.items.find(x => !x.isCustom);
    return { login, custom: custom && { symbol: custom.symbol, volume24: custom.volume24, klinePattern: custom.klinePattern, klineMinutes: custom.klineMinutes, klineCount: custom.klineCount }, builtin: builtin && { symbol: builtin.symbol, volume24: builtin.volume24 } };
  })()`);
  console.log('ADMIN_COINS', JSON.stringify(adminResult));
  check('admin test has one admin-created coin to configure', adminResult.login === 200 && !!adminResult.custom?.symbol, JSON.stringify(adminResult).slice(0, 350));
  let custom = adminResult.custom;
  if (custom?.symbol) {
    const symbol = custom.symbol;
    const configured = await js(`(async () => {
      const r = await fetch('/api/admin/coins/${encodeURIComponent(custom.symbol.split('/')[0])}', { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ volume24: 9876543.21, klineMinutes: 5, klineCount: 72, klinePattern: 'pump', klineVolatilityBps: 130 }) });
      return { status: r.status, json: await r.json() };
    })()`);
    console.log('ADMIN_UPDATE_CUSTOM', JSON.stringify(configured).slice(0, 600));
    check('admin can configure custom coin volume + K-line shape', configured.status === 200 && configured.json?.data?.isCustom === true, JSON.stringify(configured).slice(0, 350));
    await sleepMs(3200);
    const customLive = await js(`(async () => {
      const history = (await (await fetch('/api/markets/${encodeURIComponent(symbol)}/history?interval=5&fresh=1&points=120')).json()).data;
      const markets = (await (await fetch('/api/markets')).json()).data;
      const list = Array.isArray(markets) ? markets : markets.markets;
      const row = list.find(x => x.symbol === ${JSON.stringify(symbol)});
      return { history, row };
    })()`);
    console.log('CUSTOM_LIVE', JSON.stringify({ isLive: customLive.history?.isLive, source: customLive.history?.candleSource, count: customLive.history?.candleCount, interval: customLive.history?.interval, row: customLive.row && { dataSource: customLive.row.dataSource, volume24: customLive.row.volume24, change24hPct: customLive.row.change24hPct, isCustom: customLive.row.isCustom } }).slice(0, 700));
    check('custom coin K-line stays self-generated after live refresh', customLive.history?.isLive === false && customLive.history?.candleSource === 'simulated' && customLive.history?.interval === 5 && customLive.history?.candleCount === 72, JSON.stringify({ isLive: customLive.history?.isLive, source: customLive.history?.candleSource, count: customLive.history?.candleCount, interval: customLive.history?.interval }));
    check('custom coin keeps admin-set volume after live refresh', customLive.row && Number(customLive.row.volume24) === 9876543.21 && customLive.row.isCustom === true && customLive.row.dataSource === 'simulator', JSON.stringify(customLive.row).slice(0, 350));
    const blocked = await js(`(async () => {
      const r = await fetch('/api/admin/coins/${encodeURIComponent(adminResult.builtin.symbol.split('/')[0])}', { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ volume24: 1, klinePattern: 'pump', klineMinutes: 5 }) });
      return { status: r.status, json: await r.json() };
    })()`);
    console.log('ADMIN_UPDATE_BUILTIN', JSON.stringify(blocked).slice(0, 400));
    check("built-in coin's live volume / K-line config cannot be overridden through admin API", blocked.status >= 400, JSON.stringify(blocked).slice(0, 350));
    const adminUi = await js(`(async () => {
      await fetch('/admin.html');
      return null;
    })()`).catch(() => null);
    await b.goto(base + '/admin.html?_s=contract-live#/coins', 1200);
    await waitFor(`!!document.querySelector('[data-admin-coin]')`, 'admin coin list');
    const edit = await js(`({ button: !!document.querySelector('[data-action="coin-edit"][data-coin="${custom.symbol.split('/')[0]}"]'), hasPep: document.body.innerText.includes(${JSON.stringify(custom.symbol)}) })`);
    if (edit.button) {
      await js(`document.querySelector('[data-action="coin-edit"][data-coin="${custom.symbol.split('/')[0]}"]').click()`);
      await waitFor(`!!document.querySelector('#coin-form')`, 'coin edit modal');
      await sleepMs(400);
      const disabled = await js(`(() => { const f=document.querySelector('#coin-form'); const names=['price','change24hPct','high24','low24','volume24','klineMinutes','klineCount','klinePattern','klineVolatilityBps']; return { custom: Object.fromEntries(names.map(n => [n, f.elements[n]?.disabled ?? null])), builtinBlocked: false }; })()`);
      console.log('ADMIN_UI_CUSTOM_DISABLED', JSON.stringify(disabled));
      check('custom coin form leaves volume and K-line controls editable', disabled.custom.volume24 === false && disabled.custom.klinePattern === false && disabled.custom.klineMinutes === false, JSON.stringify(disabled));
      await js(`document.querySelector('.modal-close, [data-modal-close], .modal-card [aria-label="关闭"]')?.click()`);
    }
    await b.goto(base + '/admin.html?_s=contract-live&builtin=1#/coins', 1200);
    await waitFor(`!!document.querySelector('[data-admin-coin]')`, 'admin coin list reload');
    const builtBase = adminResult.builtin.symbol.split('/')[0];
    await js(`document.querySelector('[data-action="coin-edit"][data-coin="${builtBase}"]').click()`);
    await waitFor(`!!document.querySelector('#coin-form')`, 'builtin coin edit modal');
    await sleepMs(300);
    const disabledBuiltin = await js(`(() => { const f=document.querySelector('#coin-form'); const names=['price','change24hPct','high24','low24','volume24','klineMinutes','klineCount','klinePattern','klineVolatilityBps']; return Object.fromEntries(names.map(n => [n, f.elements[n]?.disabled ?? null])); })()`);
    console.log('ADMIN_UI_BUILTIN_DISABLED', JSON.stringify(disabledBuiltin));
    check('built-in coin volume and all K-line controls are read-only in the admin form', Object.values(disabledBuiltin).every((v) => v === true), JSON.stringify(disabledBuiltin));
    await b.screenshot(out + 'admin-builtin-coin-readonly.png', { fullPage: true });
    if (builtBase) {
      await js(`document.querySelector('#coin-form button[type="submit"]')?.click()`);
      await sleepMs(700);
      const still = await js(`({ modal: !!document.querySelector('#coin-form'), error: document.querySelector('#coin-form .form-error, #coin-form .field-error')?.innerText || '' })`);
      check('submitting built-in form without fake overrides either closes safely or shows a validation message', still.modal === false || !!still.error, JSON.stringify(still).slice(0, 350));
    }
  }

  await b.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
  await b.goto(base + '/?_s=contract-live&mobile=1#/contracts', 1500);
  await waitFor(`!!document.querySelector('.contracts-page-pro [data-contract-chart] .pro-chart-svg')`, 'contract mobile chart');
  await sleepMs(500);
  const mobile = await js(`({ width: document.documentElement.scrollWidth, view: innerWidth, chart: !!document.querySelector('.contracts-page-pro .pro-chart'), caption: document.querySelector('[data-contract-chart-caption]')?.textContent || '', captionDisplay: getComputedStyle(document.querySelector('.contract-chart-caption')).display, rows: document.querySelectorAll('.contract-book-row').length, ticket: document.querySelector('.contract-ticket-pro')?.getBoundingClientRect().width || 0, book: document.querySelector('.contract-orderbook-panel')?.getBoundingClientRect().width || 0, ticketTop: Math.round(document.querySelector('.contract-ticket-pro')?.getBoundingClientRect().top || 0), bookTop: Math.round(document.querySelector('.contract-orderbook-panel')?.getBoundingClientRect().top || 0), chartTop: Math.round(document.querySelector('.contract-chart-panel-pro')?.getBoundingClientRect().top || 0) })`);
  console.log('MOBILE', JSON.stringify(mobile));
  check('mobile contract page fits 390px with chart first, then ticket and order book', mobile.width <= 390 && mobile.chart && mobile.rows >= 12 && mobile.chartTop < mobile.ticketTop && mobile.ticketTop < mobile.bookTop, JSON.stringify(mobile));
  check('mobile shows live chart caption and data source', mobile.caption.includes('实时同步中') && mobile.captionDisplay !== 'none', JSON.stringify({ caption: mobile.caption, display: mobile.captionDisplay }));
  await b.screenshot(out + 'contract-live-mobile.png', { fullPage: true });

  console.log('ERRORS', JSON.stringify(errors));
  console.log('FAILED_RESPONSES', JSON.stringify(failed));
  writeFileSync(out + 'report.json', JSON.stringify({ checks, errors, failed }, null, 2));
  console.log(`RESULT pass=${checks.filter(c => c.ok).length} fail=${checks.filter(c => !c.ok).length} consoleErrors=${errors.length} httpErrors=${failed.length}`);
  if (checks.some(c => !c.ok) || errors.length || failed.length) process.exitCode = 1;
} catch (error) {
  console.error('FATAL', error.stack || error);
  console.log('ERRORS', JSON.stringify(errors));
  console.log('FAILED_RESPONSES', JSON.stringify(failed));
  writeFileSync(out + 'report.json', JSON.stringify({ checks, errors, failed, fatal: String(error.stack || error) }, null, 2));
  process.exitCode = 1;
  try { await b.screenshot(out + 'failure.png'); } catch { /* noop */ }
} finally {
  await b.close();
}
