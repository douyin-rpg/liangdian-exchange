import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { openBrowser, sleep } from './lib/cdp-client.mjs';

const BASE = 'http://127.0.0.1:4317';
const OUT = fileURLToPath(new URL('../artifacts/returns/', import.meta.url));
mkdirSync(OUT, { recursive: true });
const prev = JSON.parse(readFileSync(OUT + 'ui-report.json', 'utf8'));
const username = prev.username;
const password = 'ReturnsUi123!';
const checks = [];
function check(name, ok, detail = '') { checks.push({ name, ok: Boolean(ok), detail: String(detail).slice(0, 500) }); console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ' :: ' + String(detail).slice(0, 320) : ''}`); }
async function waitFor(b, expression, label, timeout = 25000) {
  const started = Date.now();
  while (Date.now() - started < timeout) {
    try { if (await b.js(expression)) return true; } catch {}
    await sleep(200);
  }
  console.log('WAIT_TIMEOUT', label);
  return false;
}
const errors = [];
const b = await openBrowser({ port: 9493, width: 390, height: 844, profileName: 'returns-ui-mobile-' + Date.now(), localeSeed: 'zh-CN' });
b.on('Runtime.exceptionThrown', (p) => errors.push(p.exceptionDetails?.exception?.description || p.exceptionDetails?.text || 'exception'));
b.on('Log.entryAdded', (p) => { if (p.entry?.level === 'error' && !/status of 401/.test(p.entry.text || '')) errors.push(p.entry.text || 'log error'); });
try {
  await b.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
  await b.goto(`${BASE}/?rm=${Date.now()}`, 1300);
  const login = await b.js(`fetch('/api/auth/login',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(${JSON.stringify({ username, password })})}).then(r=>r.status)`);
  check('fresh mobile browser logs in as returns QA user', login === 200, login);
  const opened = await b.js(`fetch('/api/contracts/positions',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({symbol:'BTC/USDT',side:'long',margin:'50',leverage:5})}).then(async r=>({status:r.status,data:await r.json()}))`);
  check('mobile test opens a live contract position', opened.status === 201, `status=${opened.status}`);
  const acc = await b.js(`fetch('/api/contracts/overview').then(r=>r.json()).then(j=>j.data.account)`);
  check('mobile test gets a numeric unrealized ROE', typeof acc.unrealizedRoePct === 'number' && acc.unrealizedRoePct !== null, JSON.stringify(acc));

  await b.goto(`${BASE}/?rm2=${Date.now()}#/contracts`, 1700);
  const ready = await waitFor(b, `!!document.querySelector('.contract-stat-roe [data-contract-roe]')`, 'fresh mobile contract ROE card');
  await sleep(600);
  const state = await b.js(`(() => {
    const card = document.querySelector('.contract-stat-roe');
    const stats = document.querySelector('.contract-stats-pro');
    const r = card?.getBoundingClientRect(); const s = stats?.getBoundingClientRect();
    const cs = card ? getComputedStyle(card) : null;
    return {
      w: innerWidth, sw: document.documentElement.scrollWidth, h: document.documentElement.scrollHeight,
      hasCard: !!card, roe: document.querySelector('[data-contract-roe]')?.innerText || '',
      hero: document.querySelector('[data-gf-quote-roe]')?.innerText || '',
      cardW: Math.round(r?.width || 0), statsW: Math.round(s?.width || 0), cardH: Math.round(r?.height || 0),
      gridCols: getComputedStyle(stats).gridTemplateColumns.split(' ').length,
      gridColumn: cs?.gridColumnStart + ' / ' + cs?.gridColumnEnd,
      cards: document.querySelectorAll('.contract-stats-pro > .contract-stat').length,
      statText: card?.innerText.replace(/\\s+/g, ' ') || ''
    };
  })()`);
  console.log('MOBILE_CONTRACT', JSON.stringify(state));
  check('fresh 390px browser renders the contract ROE card', ready && state.hasCard && state.w === 390 && state.sw <= 390, `${state.w}/${state.sw}`);
  check('five contract stats render; ROE card spans the full mobile row', state.cards === 5 && state.gridCols === 2 && state.gridColumn.startsWith('1') && Math.abs(state.cardW - state.statsW) <= 3, JSON.stringify({ cards: state.cards, cols: state.gridCols, w: state.cardW, sw: state.statsW, col: state.gridColumn }));
  check('mobile ROE card and hero both show the numeric ROE', state.roe.includes('%') && state.hero.includes('%') && state.roe === state.hero, `${state.roe} / ${state.hero}`);
  check('mobile contract page has no horizontal overflow', state.w === state.sw, `${state.w}/${state.sw}`);
  await b.screenshot(OUT + 'contract-return-mobile.png');
  await b.screenshot(OUT + 'contract-return-mobile-full.png', { fullPage: true });
  check('mobile browser has no console errors', errors.length === 0, JSON.stringify(errors).slice(0, 200));
  if (opened.data?.data?.id) await b.js(`fetch('/api/contracts/positions/${opened.data.data.id}/close',{method:'POST'}).then(r=>r.status)`);
  writeFileSync(OUT + 'mobile-contract-report.json', JSON.stringify({ checks, errors, username, opened: opened.data?.data?.id }, null, 2));
  console.log(`RESULT pass=${checks.filter((c) => c.ok).length} fail=${checks.filter((c) => !c.ok).length} errors=${errors.length}`);
  if (checks.some((c) => !c.ok)) process.exitCode = 1;
} catch (error) {
  console.error('FATAL', error.stack || error);
  writeFileSync(OUT + 'mobile-contract-report.json', JSON.stringify({ checks, errors, fatal: String(error.stack || error) }, null, 2));
  process.exitCode = 1;
} finally { await b.close(); }
