import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { openBrowser, sleep } from './lib/cdp-client.mjs';

const BASE = 'http://127.0.0.1:4317';
const OUT = fileURLToPath(new URL('../artifacts/bots/', import.meta.url));
mkdirSync(OUT, { recursive: true });
const checks = [];
function check(name, ok, detail = '') {
  checks.push({ name, ok: Boolean(ok), detail: String(detail).slice(0, 420) });
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ' :: ' + String(detail).slice(0, 300) : ''}`);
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
async function shot(b, name, fullPage = false) {
  await b.screenshot(OUT + name, { fullPage });
}
const setValue = (b, sel, value) => b.js(`(() => {
  const el = document.querySelector(${JSON.stringify(sel)});
  if (!el) return false;
  const desc = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), 'value');
  desc?.set?.call(el, ${JSON.stringify(String(value))});
  el.dispatchEvent(new Event('input', { bubbles: true }));
  el.dispatchEvent(new Event('change', { bubbles: true }));
  return true;
})()`);
const click = (b, sel) => b.js(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); if (!el) return false; el.click(); return true; })()`);

const suffix = Date.now().toString(36).slice(-6);
const username = `botui_${suffix}`;
const password = 'BotUi123!';
const errors = [];
const failed = [];

const adminLogin = await fetch(`${BASE}/api/admin/auth/login`, {
  method: 'POST', headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ username: 'admin', password: process.env.LUMEN_ADMIN_PASSWORD || 'Admin1234!' }),
});
const adminCookie = adminLogin.headers.getSetCookie().map((value) => value.split(';')[0]).join('; ');
console.log('ADMIN_LOGIN', adminLogin.status);
async function adminFetch(pathname, options = {}) {
  const response = await fetch(BASE + pathname, {
    ...options,
    headers: { 'content-type': 'application/json', cookie: adminCookie, ...(options.headers || {}) },
  });
  const body = await response.json().catch(() => null);
  return { status: response.status, body };
}
const b = await openBrowser({ port: 9525, width: 1440, height: 1000, profileName: `bots-ui-${suffix}` });
attach(b, errors, failed);
try {
  await b.goto(`${BASE}/?botsqa=${Date.now()}`, 1300);
  let reg = await b.js(`fetch('/api/auth/register',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(${JSON.stringify({ username, displayName: 'Bot Visual', password })})}).then(async r=>({status:r.status,body:await r.json()}))`);
  if (reg.status !== 201) reg = await b.js(`fetch('/api/auth/login',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(${JSON.stringify({ username, password })})}).then(async r=>({status:r.status,body:await r.json()}))`);
  check('bot UI user session established', reg.status === 201 || reg.status === 200, reg.status);

  const lookup = await adminFetch(`/api/admin/users?search=${encodeURIComponent(username)}&pageSize=10`);
  const user = lookup.body?.data?.items?.find((item) => item.username === username);
  check('admin finds bot UI user', Boolean(user?.id), user?.id);
  const credit = user?.id ? await adminFetch(`/api/admin/users/${user.id}/balance-adjustments`, {
    method: 'POST', body: JSON.stringify({ direction: 'credit', amount: 1000, reason: '交易机器人 UI 验收资金' }),
  }) : { status: 0 };
  check('admin credits 1000 USDT for bot UI QA', credit.status === 201, credit.status);
  const marketsBefore = await b.js(`fetch('/api/markets').then(r=>r.json())`);
  const btc = (marketsBefore.data || marketsBefore).find((item) => item.symbol === 'BTC/USDT');

  await b.goto(`${BASE}/?botsqa=${Date.now()}#/bots`, 1000);
  let ready = await waitFor(b, `!!document.querySelector('.bots-page h1') && !document.querySelector('.bots-loading') && !!document.querySelector('[data-bot-strategy-card]')`, 'bots market ready', 20000);
  await sleep(500);
  const initial = await b.js(`(() => {
    const pick = (sel) => [...document.querySelectorAll(sel)].map((el) => el.innerText.replace(/\\s+/g,' ').trim());
    const cards = [...document.querySelectorAll('[data-bot-strategy-card]')];
    return {
      h1: document.querySelector('.bots-page h1')?.innerText || '',
      cards: cards.map((c) => ({ id: c.dataset.botStrategyCard, title: c.querySelector('h2')?.innerText || '', btn: c.querySelector('[data-bot-create]')?.innerText || '' })),
      tabs: pick('[data-bot-tab]'),
      summary: document.querySelector('.bots-summary-grid')?.innerText.replace(/\\s+/g,' ').slice(0,220) || '',
      nav: [...document.querySelectorAll('a[href="#/bots"]')].length,
      width: innerWidth, sw: document.documentElement.scrollWidth, h: document.documentElement.scrollHeight,
      loaded: !!document.querySelector('.bots-page') && !!document.querySelector('.bots-summary-grid'),
    };
  })()`);
  console.log('INITIAL', JSON.stringify(initial).slice(0, 1600));
  check('bots page renders with heading and data', ready && initial.h1 === '交易机器人' && initial.loaded, initial.h1);
  check('all five strategies are presented', initial.cards.length === 5 && initial.cards.every((c) => c.btn.includes('创建机器人')), initial.cards.map((c) => c.id).join(','));
  check('summary cards render for a new empty account', initial.summary.includes('运行中机器人') && initial.summary.includes('策略累计盈亏'), initial.summary);
  check('bots entry exists in navigation', initial.nav >= 1, initial.nav);
  check('desktop bot market has no horizontal overflow', initial.width === initial.sw, `${initial.sw}/${initial.width}`);
  await shot(b, 'bots-market-desktop.png');
  await shot(b, 'bots-market-desktop-full.png', true);

  await click(b, '[data-bot-tab="my"]');
  await sleep(300);
  const emptyMine = await b.js(`({text:document.querySelector('[data-bots-panel]')?.innerText.replace(/\\s+/g,' ').slice(0,240)||'', hasEmpty:!!document.querySelector('.bots-empty'), cards:document.querySelectorAll('[data-bot-mine-card]').length})`);
  check('my bots tab shows empty state for new account', emptyMine.hasEmpty && emptyMine.cards === 0 && /还没有运行中的机器人/.test(emptyMine.text), emptyMine.text);
  await shot(b, 'bots-my-empty-desktop.png');
  await click(b, '[data-bot-tab="market"]');
  await sleep(250);

  const expectedFields = {
    spot_grid: ['name', 'symbol', 'amount', 'lowerPrice', 'upperPrice', 'gridCount'],
    futures_grid: ['name', 'symbol', 'amount', 'lowerPrice', 'upperPrice', 'gridCount', 'leverage'],
    futures_martingale: ['name', 'symbol', 'amount', 'leverage', 'direction', 'addStepPct', 'takeProfitPct', 'maxAdds'],
    trend_following: ['name', 'symbol', 'amount', 'leverage', 'direction', 'breakoutPct', 'takeProfitPct', 'stopLossPct', 'trailingStopPct'],
    cash_carry: ['name', 'symbol', 'amount', 'aprPct'],
  };
  let createFormsOk = true;
  for (const [id, fields] of Object.entries(expectedFields)) {
    await click(b, `[data-bot-create="${id}"]`);
    const opened = await waitFor(b, `!!document.querySelector('#bot-create-form')`, `create form ${id}`, 5000);
    if (!opened) { createFormsOk = false; break; }
    const names = await b.js(`[...document.querySelectorAll('#bot-create-form [name]')].map((el)=>el.getAttribute('name'))`);
    const ok = fields.every((field) => names.includes(field));
    if (!ok) console.log('FORM_MISMATCH', id, names);
    createFormsOk = createFormsOk && ok;
    await click(b, '#modal-root .modal-close');
    await waitFor(b, `!document.querySelector('#bot-create-form')`, `form closed ${id}`, 5000);
  }
  check('five strategy creation forms expose their required fields', createFormsOk);

  await click(b, '[data-bot-create="spot_grid"]');
  await waitFor(b, `!!document.querySelector('#bot-create-form')`, 'spot grid create form');
  await setValue(b, '#bot-create-form [name="name"]', '网格一号');
  await setValue(b, '#bot-create-form [name="amount"]', '100');
  await setValue(b, '#bot-create-form [name="lowerPrice"]', (btc.price * 0.8).toFixed(2));
  await setValue(b, '#bot-create-form [name="upperPrice"]', (btc.price * 1.2).toFixed(2));
  await setValue(b, '#bot-create-form [name="gridCount"]', '10');
  await shot(b, 'bots-create-modal-desktop.png');
  await click(b, '[data-bot-create-submit]');
  const created = await waitFor(b, `!document.querySelector('#bot-create-form') && !!document.querySelector('[data-bot-mine-card]')`, 'bot created', 20000);
  await sleep(500);
  const mine = await b.js(`(() => ({
    cards: [...document.querySelectorAll('[data-bot-mine-card]')].map(c=>c.innerText.replace(/\\s+/g,' ').slice(0,380)),
    tab: document.querySelector('[data-bot-tab].is-active')?.innerText.trim()||'',
    toast: document.querySelector('.toast, .toast-region, #toast-root')?.innerText||'',
    summary: document.querySelector('.bots-summary-grid')?.innerText.replace(/\\s+/g,' ')!='' ? document.querySelector('.bots-summary-grid').innerText.replace(/\\s+/g,' ').slice(0,200) : ''
  }))()`);
  console.log('AFTER_CREATE', JSON.stringify(mine).slice(0, 1200));
  check('spot grid bot is created and shown in my bots', created && mine.cards.length === 1 && mine.cards[0].includes('网格一号') && mine.cards[0].includes('运行中'), mine.cards[0]);
  check('UI switched to my bots tab showing one running bot', mine.tab.includes('我的机器人') && /1\s*台/.test(mine.summary), mine.tab);
  const afterCreate = await b.js(`Promise.all([
    fetch('/api/portfolio').then(r=>r.json()), fetch('/api/analytics/overview').then(r=>r.json()), fetch('/api/bots/overview').then(r=>r.json())
  ]).then(([p,a,o])=>({p:p.data,a:a.data,o:o.data}))`);
  console.log('AFTER_CREATE_API', JSON.stringify(afterCreate).slice(0, 900));
  check('bot creation reserves 100 USDT from available balance', Math.abs(afterCreate.p.availableUsdt - 900) < 0.05 && Math.abs(afterCreate.p.totalUsdt - 1000) < 0.05, JSON.stringify(afterCreate.p).slice(0,280));
  check('bot principal is included in total account value', Math.abs(afterCreate.a.totalAssets - 1000) < 0.1 && afterCreate.o.summary.running === 1 && afterCreate.o.summary.invested === 100, JSON.stringify(afterCreate.o.summary));
  await shot(b, 'bots-my-running-desktop.png');
  await shot(b, 'bots-my-running-desktop-full.png', true);

  const bid = await b.js(`document.querySelector('[data-bot-mine-card]')?.dataset.botMineCard`);
  await click(b, '[data-bot-detail]');
  await waitFor(b, `!!document.querySelector('#modal-root .bot-detail')`, 'bot detail dialog', 10000);
  const detail = await b.js(`(() => ({
    text: document.querySelector('#modal-root .bot-detail')?.innerText.replace(/\\s+/g,' ').slice(0,500)||'',
    metrics: document.querySelectorAll('#modal-root .bot-detail-metrics > div').length,
    config: document.querySelectorAll('#modal-root .bot-detail-config > span').length,
    tradeRows: document.querySelectorAll('#modal-root .bot-trade-row').length,
    hasStop: !!document.querySelector('#modal-root .bot-detail [data-bot-stop]')
  }))()`);
  console.log('DETAIL', JSON.stringify(detail).slice(0, 1200));
  check('bot detail opens with metrics, parameters and trades area', detail.metrics === 4 && detail.config >= 4 && detail.tradeRows >= 0 && detail.hasStop, `metrics ${detail.metrics} config ${detail.config}`);
  check('bot detail identifies the created bot', detail.text.includes('网格一号') && detail.text.includes('BTC/USDT') && detail.text.includes('策略成交记录'), detail.text.slice(0,180));
  await shot(b, 'bots-detail-desktop.png');

  await click(b, '#modal-root .bot-detail [data-bot-stop]');
  await waitFor(b, `!!document.querySelector('#modal-root [data-confirm-ok]')`, 'stop confirmation', 5000);
  await shot(b, 'bots-stop-confirm-desktop.png');
  await click(b, '#modal-root [data-confirm-ok]');
  await waitFor(b, `!document.querySelector('#modal-root .modal') && !!document.querySelector('[data-bot-mine-card].is-stopped')`, 'bot stopped after confirm', 15000);
  await sleep(400);
  const stopped = await b.js(`Promise.all([fetch('/api/portfolio').then(r=>r.json()),fetch('/api/bots/overview').then(r=>r.json())]).then(([p,o])=>({p:p.data,o:o.data, card:document.querySelector('[data-bot-mine-card]')?.innerText.replace(/\\s+/g,' ').slice(0,350)||'', summary:document.querySelector('.bots-summary-grid')?.innerText.replace(/\\s+/g,' ').slice(0,200)||''}))`);
  console.log('AFTER_STOP', JSON.stringify({p:stopped.p.availableUsdt, total:stopped.p.totalUsdt, summary:stopped.o.summary, card:stopped.card}).slice(0, 1000));
  check('stopped bot returns all funds to available balance', Math.abs(stopped.p.availableUsdt - 1000) < 0.2 && Math.abs(stopped.p.totalUsdt - 1000) < 0.2, swappedIfAny(stopped.p));
  check('stopped bot remains in list with stopped state and summary updates', stopped.o.summary.running === 0 && stopped.o.summary.invested === 0 && /已停止/.test(stopped.card) && /0\s*台/.test(stopped.summary), stopped.summary);
  await shot(b, 'bots-my-stopped-desktop.png');

  await b.goto(`${BASE}/?botsqa=${Date.now()}#/contracts`, 1800);
  await waitFor(b, `!!document.querySelector('.gf-futures-activity')`, 'contract page with bot pane', 15000);
  const contractLinks = await b.js(`(() => ({
    links: [...document.querySelectorAll('.gf-bot-card[href^="#/bots?strategy="]')].map((a)=>({href:a.getAttribute('href'), text:a.innerText.replace(/\\s+/g,' ').trim().slice(0,80)})),
    badge: [...document.querySelectorAll('a.gf-bots-badge[href="#/bots"]')].length
  }))()`);
  console.log('CONTRACT_LINKS', JSON.stringify(contractLinks).slice(0,800));
  check('contract strategy cards now link into the bot marketplace', contractLinks.links.length === 4 && contractLinks.badge === 1, JSON.stringify(contractLinks).slice(0,300));
  await b.js(`document.querySelector('[data-gf-activity-tab="bots"]').click()`);
  await sleep(300);
  await b.js(`document.querySelector('.gf-bot-card[href="#/bots?strategy=futures_grid"]').click()`);
  const strategyOpened = await waitFor(b, `!!document.querySelector('#bot-create-form')`, 'strategy deep link opens create form', 6000);
  const deepFields = await b.js(`[...document.querySelectorAll('#bot-create-form [name]')].map((el)=>el.getAttribute('name'))`);
  check('contract bot card deep-links to the right strategy form', strategyOpened && deepFields.includes('lowerPrice') && deepFields.includes('leverage'), deepFields.join(','));
  await shot(b, 'bots-contract-deeplink-desktop.png');
  await click(b, '#modal-root .modal-close');
  await waitFor(b, `!document.querySelector('#bot-create-form')`, 'deep link form closed', 5000);
} catch (error) {
  check('bot UI main flow completes without unexpected errors', false, error.stack || error.message);
} finally {
  const mobileErrors = [];
  const mobileFailed = [];
  let m;
  try {
    m = await openBrowser({ port: 9526, width: 390, height: 844, profileName: `bots-ui-mobile-${suffix}`, localeSeed: 'zh-CN' });
    attach(m, mobileErrors, mobileFailed);
    await m.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true, screenWidth: 390, screenHeight: 844 });
    await m.goto(`${BASE}/?botsqa=${Date.now()}`, 900);
    const login = await m.js(`fetch('/api/auth/login',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(${JSON.stringify({ username, password })})}).then(r=>r.status)`);
    check('mobile bot QA login works', login === 200, login);
    await m.goto(`${BASE}/?botsqa=${Date.now()}#/bots`, 1000);
    const mready = await waitFor(m, `!!document.querySelector('.bots-page h1') && !document.querySelector('.bots-loading') && !!document.querySelector('[data-bot-strategy-card]')`, 'mobile bots ready', 20000);
    await sleep(350);
    const minfo = await m.js(`(() => {
      const page=document.querySelector('.bots-page'); const cards=[...document.querySelectorAll('[data-bot-strategy-card]')];
      const grid=document.querySelector('.bot-market-grid');
      return {w:innerWidth,sw:document.documentElement.scrollWidth,h:document.documentElement.scrollHeight,cards:cards.length,cols:grid?getComputedStyle(grid).gridTemplateColumns:'',hero:document.querySelector('.bots-page h1')?.innerText||'',summaryCols:document.querySelector('.bots-summary-grid')?getComputedStyle(document.querySelector('.bots-summary-grid')).gridTemplateColumns:'',hscroll:document.documentElement.scrollWidth>innerWidth};
    })()`);
    console.log('MOBILE', JSON.stringify(minfo).slice(0,600));
    check('mobile bots page is responsive with no horizontal overflow', mready && minfo.w === 390 && minfo.sw === 390 && minfo.cards === 5 && !minfo.cols.includes(' '), `${minfo.w}/${minfo.sw}/${minfo.h}`);
    await shot(m, 'bots-market-mobile.png');
    await shot(m, 'bots-market-mobile-full.png', true);
    await click(m, '[data-bot-create="futures_martingale"]');
    const mform = await waitFor(m, `!!document.querySelector('#bot-create-form')`, 'mobile create form', 5000);
    const mforminfo = await m.js(`(() => {const f=document.querySelector('#bot-create-form'); const r=f?.closest('.modal')?.getBoundingClientRect(); return {form:!!f,right:r?.right||0,w:r?.width||0,sw:document.documentElement.scrollWidth,iw:innerWidth};})()`);
    console.log('MOBILE_FORM', JSON.stringify(mforminfo));
    check('mobile bot creation dialog fits the viewport', mform && mforminfo.w > 300 && mforminfo.right <= 390 && mforminfo.sw === 390, JSON.stringify(mforminfo));
    await shot(m, 'bots-create-mobile.png');
    await click(m, '#modal-root .modal-close');
    await click(m, '[data-bot-tab="my"]');
    await sleep(300);
    const mm=await m.js(`({text:document.querySelector('[data-bot-mine-card]')?.innerText.replace(/\\s+/g,' ').slice(0,280)||'', count:document.querySelectorAll('[data-bot-mine-card]').length, sw:document.documentElement.scrollWidth, iw:innerWidth})`);
    check('mobile "my bots" shows the stopped bot and stays within the viewport', mm.count === 1 && mm.sw === mm.iw && mm.text.includes('已停止'), JSON.stringify(mm).slice(0,500));
    await shot(m, 'bots-my-mobile.png');
  } catch (error) {
    check('mobile bots flow completes without unexpected errors', false, error.stack || error.message);
  }
  check('desktop bot UI had no browser exceptions', errors.length === 0, errors.slice(0,3).join(' | '));
  check('desktop bot UI had no unexpected failed network responses', failed.length === 0, failed.slice(0,3).join(' | '));
  check('mobile bot UI had no browser exceptions', mobileErrors.length === 0, mobileErrors.slice(0,3).join(' | '));
  check('mobile bot UI had no unexpected failed network responses', mobileFailed.length === 0, mobileFailed.slice(0,3).join(' | '));
  const report = { checkedAt: new Date().toISOString(), username, checks, errors, failed, mobileErrors, mobileFailed };
  writeFileSync(OUT + 'ui-report.json', JSON.stringify(report, null, 2));
  const pass = checks.filter((item) => item.ok).length;
  console.log('BOT_UI', JSON.stringify({ pass, fail: checks.length - pass, total: checks.length, errors: errors.length, failed: failed.length, mobileErrors: mobileErrors.length, mobileFailed: mobileFailed.length }));
  await b.close?.().catch(() => {});
  await m?.close?.().catch(() => {});
  process.exitCode = checks.some((item) => !item.ok) ? 1 : 0;
}

function swappedIfAny(p) {
  return JSON.stringify({ availableUsdt: p.availableUsdt, totalUsdt: p.totalUsdt }).slice(0, 300);
}
