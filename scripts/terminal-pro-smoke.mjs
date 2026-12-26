import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { openBrowser, sleep } from './lib/cdp-client.mjs';

const BASE = 'http://127.0.0.1:4317';
const OUT = fileURLToPath(new URL('../artifacts/terminal-pro/', import.meta.url));
mkdirSync(OUT, { recursive: true });
const checks = [];
function check(name, ok, detail = '') {
  checks.push({ name, ok: Boolean(ok), detail: String(detail).slice(0, 650) });
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ' :: ' + String(detail).slice(0, 360) : ''}`);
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
  return { status: r.status, cookie: r.headers.getSetCookie().map((v) => v.split(';')[0]).join('; ') };
}
const admin = await adminLogin();
async function adminFetch(path, options = {}) {
  const r = await fetch(BASE + path, { ...options, headers: { 'content-type': 'application/json', cookie: admin.cookie, ...(options.headers || {}) } });
  return { status: r.status, body: await r.json().catch(() => null) };
}

const suffix = Date.now().toString(36).slice(-6);
const username = `tpro_${suffix}`;
const password = 'TerminalPro123!';
const b = await openBrowser({ port: 9521, width: 1440, height: 1000, profileName: `terminal-pro-${suffix}` });
try {
  await b.goto(`${BASE}/?tpro=${Date.now()}`, 1500);
  const status = await b.js(`fetch('/api/auth/register',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(${JSON.stringify({ username, displayName: 'Terminal Pro', password })})}).then(r=>r.status)`);
  check('register advanced-order QA user', status === 201, status);
  const lookup = await adminFetch(`/api/admin/users?search=${encodeURIComponent(username)}&pageSize=10`);
  const user = lookup.body?.data?.items?.find((item) => item.username === username);
  check('admin finds advanced-order QA account', Boolean(user?.id), user?.id || '');
  if (user?.id) {
    const credit = await adminFetch(`/api/admin/users/${user.id}/balance-adjustments`, {
      method: 'POST', body: JSON.stringify({ direction: 'credit', amount: 1000, reason: 'terminal advanced-order UI QA' }),
    });
    check('admin credits 1000 USDT for order tests', credit.status === 201, credit.status);
  }

  await b.goto(`${BASE}/?tpro=${Date.now()}#/trade?symbol=BTC%2FUSDT`, 1800);
  await waitFor(b, `!!document.querySelector('.gate-order-ticket .order-type-tabs') && document.querySelectorAll('.gt-ob-row').length >= 10`, 'advanced trade terminal');
  await sleep(900);

  const initial = await b.js(`(() => {
    const q = (s) => document.querySelector(s);
    const visible = (s) => { const el = q(s); return Boolean(el && !el.hidden && el.getClientRects().length); };
    return {
      types: [...document.querySelectorAll('.gate-order-ticket .order-type-tabs button')].map((x) => ({ type: x.dataset.type, text: x.innerText.trim(), active: x.classList.contains('is-active') })),
      active: q('.gate-order-ticket .order-type-tabs button.is-active')?.dataset.type,
      triggerVisible: visible('#trigger-price-field'), limitVisible: visible('#limit-price-field'), makerVisible: visible('#post-only-field'),
      hasTriggerInput: Boolean(q('#trigger-price')), hasPostOnly: Boolean(q('#post-only')), hasEstPrice: Boolean(q('[data-est-trigger]')),
      columns: getComputedStyle(q('.gate-order-ticket #order-form')).gridTemplateColumns,
      vw: innerWidth, sw: document.documentElement.scrollWidth,
    };
  })()`);
  console.log('INITIAL', JSON.stringify(initial));
  check('ticket offers market, limit and stop-limit tabs', initial.types.length === 3 && initial.types.map((x) => x.type).join(',') === 'market,limit,stop-limit', JSON.stringify(initial.types));
  check('market mode hides trigger, limit and maker-only controls', initial.active === 'market' && !initial.triggerVisible && !initial.limitVisible && !initial.makerVisible, JSON.stringify(initial));
  check('advanced order controls exist in DOM', initial.hasTriggerInput && initial.hasPostOnly && initial.hasEstPrice, JSON.stringify(initial));
  await b.screenshot(OUT + 'terminal-pro-market-desktop.png');

  const bookPick = await b.js(`(() => {
    const row = document.querySelector('.gt-ob-asks [data-ob-price]');
    if (!row) return null;
    const expected = row.dataset.obPrice;
    row.click();
    return { expected, input: document.querySelector('#limit-price').value, active: document.querySelector('.gate-order-ticket .order-type-tabs .is-active')?.dataset.type, focused: document.activeElement?.id || '' };
  })()`);
  check('clicking an orderbook level switches to limit and fills the price', bookPick && bookPick.active === 'limit' && bookPick.input === bookPick.expected && bookPick.focused === 'limit-price', JSON.stringify(bookPick));

  await b.js(`document.querySelector('.gate-order-ticket .order-type-tabs [data-type="limit"]').click()`);
  await sleep(300);
  const limitView = await b.js(`(() => { const q=(s)=>document.querySelector(s); const vis=(s)=>{const e=q(s); return Boolean(e && !e.hidden && e.getClientRects().length)}; return { active:q('.gate-order-ticket .order-type-tabs .is-active')?.dataset.type, limit:vis('#limit-price-field'), maker:vis('#post-only-field'), trigger:vis('#trigger-price-field'), price:q('#limit-price').value, checked:q('#post-only').checked }; })()`);
  check('limit mode shows price and Maker-only controls only', limitView.active === 'limit' && limitView.limit && limitView.maker && !limitView.trigger, JSON.stringify(limitView));
  await b.screenshot(OUT + 'terminal-pro-limit-desktop.png');

  const postOnlyReject = await b.js(`(async () => {
    const q = (s) => document.querySelector(s);
    const setVal = (s, v) => { const e = q(s); e.value = String(v); e.dispatchEvent(new Event('input', { bubbles: true })); };
    const ob = await (await fetch('/api/markets/' + encodeURIComponent('BTC/USDT') + '/orderbook?limit=16')).json();
    const data = ob.data || ob;
    const ask = Math.min(...data.asks.map((x) => Number(x.price)));
    setVal('#limit-price', ask + 100);
    setVal('#order-qty', '0.0001');
    q('#post-only').checked = true;
    q('#order-form').requestSubmit();
    const start = Date.now();
    while (Date.now() - start < 10000) {
      if (document.body.innerText.includes('只做 Maker 委托在当前价格会立即成交')) return { rejected: true, ask, price: ask + 100, toast: 'maker rejected' };
      await new Promise((r) => setTimeout(r, 150));
    }
    return { rejected: false, ask, price: ask + 100, toast: '' };
  })()`);
  console.log('POST_ONLY_REJECT', JSON.stringify(postOnlyReject));
  check('marketable post-only order is rejected with an explicit reason', postOnlyReject.rejected === true, JSON.stringify(postOnlyReject));
  const afterReject = await b.js(`(async () => { const j = await (await fetch('/api/orders?symbol=' + encodeURIComponent('BTC/USDT') + '&limit=50')).json(); const data = j.data || j; const rows = Array.isArray(data) ? data : (data.items || []); return { count: rows.length, statuses: rows.map((x) => x.status) }; })()`);
  check('rejected Maker-only order does not enter the book', afterReject.count === 0, JSON.stringify(afterReject));

  await b.js(`(() => {
    const q = (s) => document.querySelector(s);
    const setVal = (s, v) => { const e = q(s); e.value = String(v); e.dispatchEvent(new Event('input', { bubbles: true })); };
    setVal('#limit-price', 30000);
    setVal('#order-qty', '0.0001');
    q('#post-only').checked = true;
    q('#order-form').requestSubmit();
  })()`);
  await waitFor(b, `!!document.querySelector('[data-cancel-order]')`, 'post-only open order');
  const openAfterMaker = await b.js(`(() => { const row = document.querySelector('[data-open-orders] .activity-row'); return { text: row?.innerText || '', count: document.querySelector('[data-open-count]')?.innerText || '', hasCancel: Boolean(document.querySelector('[data-cancel-order]')) }; })()`);
  console.log('POST_ONLY_OPEN', JSON.stringify(openAfterMaker).slice(0, 500));
  check('valid post-only limit order becomes an open order in the ticket list', openAfterMaker.hasCancel && openAfterMaker.text.includes('限价') && !openAfterMaker.text.includes('条件限价') && openAfterMaker.text.includes('委托价 30,000'), JSON.stringify(openAfterMaker));
  await b.screenshot(OUT + 'terminal-pro-post-only-open-desktop.png');

  await b.js(`document.querySelector('[data-cancel-order]').click()`);
  await waitFor(b, `!document.querySelector('[data-cancel-order]')`, 'post-only cancel');
  await waitFor(b, `document.querySelector('#order-submit') && !document.querySelector('#order-submit').disabled`, 'order submit re-enabled after cancel');
  check('cancelling the order clears the open-order row', (await b.js(`!document.querySelector('[data-cancel-order]')`)) === true);

  await b.js(`document.querySelector('.gate-order-ticket .order-type-tabs [data-type="stop-limit"]').click()`);
  await sleep(350);
  const stopView = await b.js(`(() => { const q=(s)=>document.querySelector(s); const vis=(s)=>{const e=q(s); return Boolean(e && !e.hidden && e.getClientRects().length)}; return { active:q('.gate-order-ticket .order-type-tabs .is-active')?.dataset.type, trigger:vis('#trigger-price-field'), limit:vis('#limit-price-field'), maker:vis('#post-only-field'), triggerValue:q('#trigger-price').value, limitValue:q('#limit-price').value, hint:q('#trigger-price-field .field-hint')?.innerText || '', estVisible:vis('#est-trigger-row'), est:q('[data-est-trigger]')?.innerText || '' }; })()`);
  console.log('STOP_VIEW', JSON.stringify(stopView));
  check('stop-limit mode reveals trigger and limit fields and hides Maker-only', stopView.active === 'stop-limit' && stopView.trigger && stopView.limit && !stopView.maker && stopView.hint.includes('最新价 ≥ 触发价'), JSON.stringify(stopView));
  await b.screenshot(OUT + 'terminal-pro-stop-limit-desktop.png');

  const stopOrder = await b.js(`(async () => {
    const q = (s) => document.querySelector(s);
    const setVal = (s, v) => { const e = q(s); e.value = String(v); e.dispatchEvent(new Event('input', { bubbles: true })); };
    const price = Number(q('[data-trade-price]').innerText.replace(/[$,]/g, ''));
    setVal('#trigger-price', (price * 1.08).toFixed(2));
    setVal('#limit-price', (price * 0.97).toFixed(2));
    setVal('#order-qty', '0.0001');
    q('#order-form').requestSubmit();
    const start = Date.now();
    while (Date.now() - start < 10000) {
      if (document.body.innerText.includes('条件限价委托已提交')) break;
      await new Promise((r) => setTimeout(r, 150));
    }
    return { price, toast: document.body.innerText.includes('条件限价委托已提交') };
  })()`);
  console.log('STOP_SUBMIT', JSON.stringify(stopOrder));
  if (!stopOrder.toast) {
    const stateAfterStop = await b.js(`({ toasts: [...document.querySelectorAll('.toast')].map((x) => x.innerText), submitDisabled: document.querySelector('#order-submit')?.disabled, activeType: document.querySelector('.order-type-tabs .is-active')?.dataset.type, trigger: document.querySelector('#trigger-price')?.value, limit: document.querySelector('#limit-price')?.value, qty: document.querySelector('#order-qty')?.value, text: document.body.innerText.slice(-700) })`);
    console.log('STOP_DEBUG', JSON.stringify(stateAfterStop).slice(0, 2000));
  }
  check('stop-limit order submits from the UI', stopOrder.toast === true, JSON.stringify(stopOrder));
  await waitFor(b, `!!document.querySelector('[data-cancel-order]')`, 'stop-limit open row');
  const afterStop = await b.js(`(() => { const row = document.querySelector('[data-open-orders] .activity-row'); return { text: row?.innerText || '', count: document.querySelector('[data-open-count]')?.innerText || '', hasCancel: Boolean(document.querySelector('[data-cancel-order]')) }; })()`);
  console.log('STOP_OPEN', JSON.stringify(afterStop).slice(0, 600));
  check('stop-limit row shows trigger price and pending-trigger status', afterStop.hasCancel && afterStop.text.includes('条件限价') && afterStop.text.includes('待触发') && afterStop.text.includes('触发价'), JSON.stringify(afterStop));
  await b.screenshot(OUT + 'terminal-pro-stop-limit-open-desktop.png');
  await b.screenshot(OUT + 'terminal-pro-stop-limit-open-desktop-full.png', { fullPage: true });

  const stopApi = await b.js(`(async () => { const j = await (await fetch('/api/orders?symbol=' + encodeURIComponent('BTC/USDT') + '&limit=50')).json(); const data = j.data || j; const rows = Array.isArray(data) ? data : (data.items || []); const o = rows.find((x) => x.type === 'stop-limit'); return o ? { type: o.type, triggerPrice: o.triggerPrice, limitPrice: o.limitPrice, triggeredAt: o.triggeredAt, status: o.status } : null; })()`);
  console.log('STOP_API', JSON.stringify(stopApi));
  check('GET /api/orders exposes the stop-limit trigger fields', Boolean(stopApi && Number(stopApi.triggerPrice) > 0 && stopApi.triggeredAt === null && stopApi.status === 'open'), JSON.stringify(stopApi));

  await b.js(`document.querySelector('[data-cancel-order]').click()`);
  await waitFor(b, `!document.querySelector('[data-cancel-order]')`, 'stop-limit cancel');
  await waitFor(b, `document.querySelector('#order-submit') && !document.querySelector('#order-submit').disabled`, 'order submit re-enabled after stop cancel');
  await b.js(`document.querySelector('[data-trade-tab="history"]').click()`);
  await sleep(250);
  const hist = await b.js(`document.querySelector('[data-order-history]')?.innerText || ''`);
  check('cancelled stop-limit appears in history with its order type', hist.includes('条件限价') && hist.includes('已撤销'), hist.slice(0, 220));
  await b.screenshot(OUT + 'terminal-pro-history-desktop.png');

  await b.js(`document.querySelector('.gate-order-ticket .order-type-tabs [data-type="market"]').click(); document.querySelector('[data-trade-tab="open"]').click();`);
  await sleep(250);
  const afterReset = await b.js(`(() => ({ active: document.querySelector('.gate-order-ticket .order-type-tabs .is-active')?.dataset.type, limitHidden: document.querySelector('#limit-price-field').hidden, triggerHidden: document.querySelector('#trigger-price-field').hidden, makerHidden: document.querySelector('#post-only-field').hidden, vw: innerWidth, sw: document.documentElement.scrollWidth }))()`);
  check('switching back to market clears advanced controls and page stays contained', afterReset.active === 'market' && afterReset.limitHidden && afterReset.triggerHidden && afterReset.makerHidden && afterReset.vw === 1440 && afterReset.sw === 1440, JSON.stringify(afterReset));
} finally {
  await b.close();
}

const m = await openBrowser({ port: 9522, width: 390, height: 844, profileName: `terminal-pro-mobile-${suffix}`, mobile: true });
try {
  await m.goto(`${BASE}/?tpro=${Date.now()}`, 1500);
  const login = await m.js(`fetch('/api/auth/login',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(${JSON.stringify({ username, password })})}).then(r=>r.status)`);
  check('mobile advanced-order browser logged in', login === 200, login);
  await m.goto(`${BASE}/?tpro=${Date.now()}#/trade?symbol=BTC%2FUSDT`, 1800);
  await waitFor(m, `!!document.querySelector('.gate-order-ticket .order-type-tabs') && document.querySelectorAll('.gt-ob-row').length >= 10`, 'mobile advanced-order terminal');
  await m.js(`document.querySelector('.gate-order-ticket .order-type-tabs [data-type="stop-limit"]').click()`);
  await sleep(350);
  const mob = await m.js(`(() => {
    const q = (s) => document.querySelector(s);
    const rect = (s) => { const e = q(s); if (!e) return null; const r = e.getBoundingClientRect(); return { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), right: Math.round(r.right) }; };
    const tabs = q('.gate-order-ticket .order-type-tabs');
    return {
      vw: innerWidth, sw: document.documentElement.scrollWidth,
      tabsText: [...tabs.querySelectorAll('button')].map((x) => x.innerText.trim()),
      tabsScroll: [tabs.clientWidth, tabs.scrollWidth],
      active: tabs.querySelector('.is-active')?.dataset.type,
      trigger: rect('#trigger-price-field'), limit: rect('#limit-price-field'), makerHidden: q('#post-only-field').hidden,
      submit: rect('#order-submit'), ticket: rect('.gate-order-ticket'),
    };
  })()`);
  console.log('MOBILE', JSON.stringify(mob));
  check('mobile stop-limit tabs fit 390 without horizontal overflow', mob.vw === 390 && mob.sw <= 390 && mob.tabsText.length === 3 && mob.tabsScroll[1] <= mob.tabsScroll[0] + 1 && mob.active === 'stop-limit', JSON.stringify(mob));
  check('mobile stop-limit fields and submit remain inside the ticket', mob.trigger && mob.limit && mob.trigger.right <= 390 && mob.limit.right <= 390 && mob.submit.right <= 390 && mob.ticket.w <= 366 && mob.makerHidden, JSON.stringify(mob));
  await m.screenshot(OUT + 'terminal-pro-stop-limit-mobile.png');
  await m.screenshot(OUT + 'terminal-pro-stop-limit-mobile-full.png', { fullPage: true });
} finally {
  await m.close();
}

const failed = checks.filter((c) => !c.ok);
const report = { ok: failed.length === 0, total: checks.length, passed: checks.length - failed.length, failed: failed.length, checks, at: new Date().toISOString() };
writeFileSync(OUT + 'report.json', JSON.stringify(report, null, 2));
console.log(`TERMINAL_PRO total=${checks.length} passed=${report.passed} failed=${report.failed}`);
process.exit(report.ok ? 0 : 1);
