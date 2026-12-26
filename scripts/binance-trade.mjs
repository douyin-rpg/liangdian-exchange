import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { openBrowser, sleep } from './lib/cdp-client.mjs';

const BASE = 'http://127.0.0.1:4317';
const OUT = fileURLToPath(new URL('../artifacts/binance-redesign/', import.meta.url));
mkdirSync(OUT, { recursive: true });
const checks = [];
function check(name, ok, detail = '') {
  checks.push({ name, ok: Boolean(ok), detail: String(detail).slice(0, 600) });
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ' :: ' + String(detail).slice(0, 340) : ''}`);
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

const suffix = Date.now().toString(36).slice(-6);
const username = `bintr_${suffix}`;
const password = 'BinanceUi123!';

const b = await openBrowser({ port: 9503, width: 1440, height: 1000, profileName: `binance-trade-${suffix}` });
try {
  await b.goto(`${BASE}/?bintr=${Date.now()}`, 1500);
  let status = await b.js(`fetch('/api/auth/register',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(${JSON.stringify({ username, displayName: 'Lumen Trader', password })})}).then(r=>r.status)`);
  check('desktop trade QA user registered', status === 201, status);
  await b.goto(`${BASE}/?bintr=${Date.now()}#/trade?symbol=BTC%2FUSDT`, 1800);
  await waitFor(b, `!!document.querySelector('.gt-quick-pairs') && !!document.querySelector('.gt-orderbook-panel .gt-ob-row')`, 'trade terminal');
  await sleep(1200);

  const desk = await b.js(`(() => {
    const q = (s) => document.querySelector(s);
    const rect = (s) => { const r = q(s).getBoundingClientRect(); return { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), right: Math.round(r.right) }; };
    const pairs = [...document.querySelectorAll('[data-trade-quick-symbol]')];
    const links = [...document.querySelectorAll('.ribbon-quote-link')];
    const scripts = [...document.scripts].map((x) => x.src).filter(Boolean);
    return {
      title: q('.gt-quote-bar h1')?.innerText || '',
      pair: q('[data-trade-symbol-picker]')?.value || '',
      workspace: getComputedStyle(q('.gt-trade-workspace')).gridTemplateColumns,
      book: rect('.gt-orderbook-panel'), chart: rect('.gt-chart-panel'), ticket: rect('.gate-order-ticket'),
      quickCount: pairs.length,
      quickSymbols: pairs.map((x) => x.dataset.tradeQuickSymbol),
      currentQuick: q('.gt-quick-pair.is-current')?.dataset.tradeQuickSymbol || '',
      allInternalQuick: pairs.every((x) => x.tagName === 'BUTTON' && x.dataset.tradeQuickSymbol),
      hasExternalMarquee: Boolean(q('cs-price-marquee')),
      externalScripts: scripts.filter((s) => { try { return new URL(s).origin !== location.origin; } catch { return true; } }),
      tickerLinks: links.length,
      tickerInternal: links.every((a) => (a.getAttribute('href') || '').startsWith('#/trade?symbol=')),
      vw: innerWidth, sw: document.documentElement.scrollWidth,
      hasBookRows: document.querySelectorAll('.gt-ob-row').length,
      quickPrice: q('[data-trade-quick-symbol="BTC/USDT"] [data-strip-price]')?.innerText || '',
      price: q('[data-trade-price]')?.innerText || '',
    };
  })()`);
  console.log('DESKTOP', JSON.stringify(desk).slice(0, 1200));
  check('Binance order is orderbook (left) -> chart (center) -> ticket (right)', desk.book.right <= desk.chart.x + 2 && desk.chart.right <= desk.ticket.x + 2, JSON.stringify({ book: desk.book, chart: desk.chart, ticket: desk.ticket }));
  check('three-column grid uses the Binance terminal proportions', /^258px .* 302px$/.test(desk.workspace), desk.workspace);
  check('hot-pairs strip is present and active pair highlighted', desk.quickCount >= 7 && desk.currentQuick === 'BTC/USDT', `${desk.quickCount} ${desk.currentQuick}`);
  check('hot-pairs strip and top ticker are fully internal', desk.allInternalQuick && desk.hasExternalMarquee === false && desk.tickerInternal && desk.externalScripts.length === 0, JSON.stringify({ externalScripts: desk.externalScripts, tickerLinks: desk.tickerLinks }));
  check('desktop trade terminal has no horizontal overflow', desk.vw === 1440 && desk.sw <= 1440 && desk.hasBookRows >= 10, `${desk.vw}/${desk.sw}/${desk.hasBookRows}`);
  check('hot-pairs price follows live quote value', desk.quickPrice && desk.price && desk.quickPrice.replace(/[$,]/g, '') === desk.price.replace(/[$,]/g, ''), `${desk.quickPrice} vs ${desk.price}`);
  await b.screenshot(OUT + 'trade-terminal-desktop.png');
  await b.screenshot(OUT + 'trade-terminal-desktop-full.png', { fullPage: true });

  const ethExists = await b.js(`Boolean(document.querySelector('[data-trade-quick-symbol="ETH/USDT"]'))`);
  if (ethExists) {
    await b.js(`document.querySelector('[data-trade-quick-symbol="ETH/USDT"]').click()`);
    await waitFor(b, `location.hash.includes('symbol=ETH%2FUSDT') && document.querySelector('[data-trade-symbol-picker]')?.value === 'ETH/USDT'`, 'quick pair switch');
    await sleep(1100);
    const after = await b.js(`({ hash: location.hash, value: document.querySelector('[data-trade-symbol-picker]')?.value || '', current: document.querySelector('.gt-quick-pair.is-current')?.dataset.tradeQuickSymbol || '', h1: document.querySelector('.gt-quote-bar h1')?.innerText || '', rows: document.querySelectorAll('.gt-ob-row').length, perf: document.querySelector('.gt-performance-title h2')?.innerText || '' })`);
    console.log('SWITCH', JSON.stringify(after));
    check('clicking a hot pair switches the trade terminal internally', after.value === 'ETH/USDT' && after.current === 'ETH/USDT' && after.hash.includes('symbol=ETH%2FUSDT') && after.rows >= 10, JSON.stringify(after));
    await b.screenshot(OUT + 'trade-terminal-eth-desktop.png');
  }
} finally {
  await b.close();
}

const m = await openBrowser({ port: 9504, width: 390, height: 844, profileName: `binance-trade-mobile-${suffix}`, mobile: true });
try {
  await m.goto(`${BASE}/?bintr=${Date.now()}`, 1500);
  const loginStatus = await m.js(`fetch('/api/auth/login',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(${JSON.stringify({ username, password })})}).then(r=>r.status)`);
  check('mobile trade browser logged in', loginStatus === 200, loginStatus);
  await m.goto(`${BASE}/?bintr=${Date.now()}#/trade?symbol=BTC%2FUSDT`, 1800);
  await waitFor(m, `!!document.querySelector('.gt-quick-pairs') && !!document.querySelector('.gt-ob-row')`, 'mobile trade');
  await sleep(1000);
  const mob = await m.js(`(() => {
    const rect = (s) => { const r = document.querySelector(s).getBoundingClientRect(); return { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width) }; };
    const pairs = [...document.querySelectorAll('[data-trade-quick-symbol]')];
    return {
      vw: innerWidth, sw: document.documentElement.scrollWidth,
      chart: rect('.gt-chart-panel'), ticket: rect('.gate-order-ticket'), book: rect('.gt-orderbook-panel'),
      quickCount: pairs.length,
      quickScroll: [document.querySelector('.gt-quick-scroll').clientWidth, document.querySelector('.gt-quick-scroll').scrollWidth],
      quickWidth: rect('.gt-quick-pairs').w,
      hasBookRows: document.querySelectorAll('.gt-ob-row').length,
    };
  })()`);
  console.log('MOBILE', JSON.stringify(mob).slice(0, 1100));
  check('mobile trade stays in chart -> ticket -> orderbook order', mob.chart.y < mob.ticket.y && mob.ticket.y < mob.book.y, JSON.stringify(mob));
  check('mobile hot-pair strip fits 390 and scrolls horizontally', mob.vw === 390 && mob.sw <= 390 && mob.quickWidth <= 390 && mob.quickScroll[1] >= mob.quickScroll[0] && mob.quickCount >= 7, JSON.stringify(mob));
  check('mobile trade terminal keeps orderbook rows and no overflow', mob.hasBookRows >= 10 && mob.sw <= mob.vw, `${mob.hasBookRows}/${mob.sw}/${mob.vw}`);
  await m.screenshot(OUT + 'trade-terminal-mobile.png');
  await m.screenshot(OUT + 'trade-terminal-mobile-full.png', { fullPage: true });
} finally {
  await m.close();
}

const failed = checks.filter((c) => !c.ok);
const report = { ok: failed.length === 0, total: checks.length, passed: checks.length - failed.length, failed: failed.length, checks, at: new Date().toISOString() };
writeFileSync(OUT + 'trade-report.json', JSON.stringify(report, null, 2));
console.log(`BINANCE_TRADE total=${checks.length} passed=${report.passed} failed=${report.failed}`);
process.exit(report.ok ? 0 : 1);
