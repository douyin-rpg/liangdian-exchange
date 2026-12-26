import { mkdirSync, writeFileSync } from 'node:fs';
import { openBrowser, sleep } from './lib/cdp-client.mjs';

const base = 'http://127.0.0.1:4317';
const ADMIN_PASSWORD = process.env.LUMEN_ADMIN_PASSWORD || 'Admin1234!';
const out = new URL('../artifacts/trading-smoke/', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');
mkdirSync(out, { recursive: true });
const b = await openBrowser({ port: 9471, width: 1440, height: 1000, profileName: 'trading-smoke' });
const errors = [];
const failed = [];
b.on('Runtime.consoleAPICalled', (p) => { if (p.type === 'error') errors.push('console: ' + (p.args || []).map((a) => a.value || a.description || '').join(' ')); });
b.on('Runtime.exceptionThrown', (p) => errors.push('exception: ' + (p.exceptionDetails?.exception?.description || p.exceptionDetails?.text)));
b.on('Network.responseReceived', (p) => { if (p.response.status >= 400 && !p.response.url.endsWith('/api/me')) failed.push(`${p.response.status} ${p.response.url}`); });
const checks = [];
function check(name, ok, detail = '') { checks.push({ name, ok: !!ok, detail }); console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ' :: ' + String(detail).slice(0, 300) : ''}`); }
const js = (code) => b.js(code);
async function waitFor(expression, label = 'condition', timeout = 12000) {
  const started = Date.now();
  while (Date.now() - started < timeout) {
    try { if (await js(expression)) return true; } catch { /* navigation is still rendering */ }
    await sleep(120);
  }
  throw new Error(`Timed out waiting for ${label}`);
}
let navSeq = 0;
async function open(path, waitMs = 1500) {
  await b.goto(`${base}/?_s=${++navSeq}#${path}`, waitMs);
}

try {
  await b.goto(base + '/', 1200);
  check('landing visible without login', await js(`!!document.querySelector('#landing-hero-title') && document.body.innerText.includes('看清市场')`));
  check('landing no horizontal overflow', (await js(`document.documentElement.scrollWidth`)) === 1440, await js(`document.documentElement.scrollWidth`));

  const reg = await js(`(async () => {
    const r = await fetch('/api/auth/register', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username: 'trade_smoke', displayName: 'Trade Smoke', password: 'TradePass123!' }) });
    return { status: r.status, json: await r.json() };
  })()`);
  check('register user', reg.status === 201, JSON.stringify(reg).slice(0, 200));
  const userId = reg.json?.data?.user?.id;

  // Seed the new user with demo-free admin adjustment for browser trading flows.
  const adm = await js(`(async () => {
    let r = await fetch('/api/admin/auth/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username: 'admin', password: ${JSON.stringify(ADMIN_PASSWORD)} }) });
    const login = { status: r.status, json: await r.json() };
    r = await fetch('/api/admin/users?query=trade_smoke', { credentials: 'same-origin' });
    const users = { status: r.status, json: await r.json() };
    const found = users.json?.data?.items?.find((u) => u.username === 'trade_smoke');
    let adjust = null;
    if (found) {
      r = await fetch('/api/admin/users/' + found.id + '/balance-adjustments', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ direction: 'credit', amount: '25000', reason: 'UI trading smoke test' }) });
      adjust = { status: r.status, json: await r.json() };
    }
    return { login, users, found, adjust };
  })()`);
  check('admin auth for balance seed', adm.login.status === 200 && adm.login.json?.ok, JSON.stringify(adm.login).slice(0, 200));
  check('credit smoke account via admin API', adm.found && adm.adjust?.status === 201, JSON.stringify(adm.adjust || adm.users).slice(0, 250));

  await open('/swap', 1600);
  check('swap route renders', await js(`!!document.querySelector('[data-swap-form]') && document.querySelector('h1')?.innerText.includes('兑换')`), await js(`document.querySelector('h1')?.innerText`));
  check('new nav has swap/contracts/loans', await js(`!!document.querySelector('a.top-nav-link[data-nav="swap"]') && !!document.querySelector('a.top-nav-link[data-nav="contracts"]') && !!document.querySelector('a.top-nav-link[data-nav="loans"]')`));
  let swap = await js(`(async () => {
    const set = (el, v) => { el.value = v; el.dispatchEvent(new Event('change', { bubbles: true })); el.dispatchEvent(new Event('input', { bubbles: true })); };
    const f = document.querySelector('[data-swap-form]');
    set(f.querySelector('[data-swap-from]'), 'USDT'); set(f.querySelector('[data-swap-to]'), 'BTC');
    set(f.querySelector('[data-swap-amount]'), '100');
    await new Promise(r => setTimeout(r, 650));
    const submit = f.querySelector('[data-swap-submit]');
    const before = {
      disabled: submit.disabled, text: f.innerText.slice(0, 600), value: f.querySelector('[data-swap-amount]').value,
      rate: f.querySelector('[data-swap-rate]')?.innerText || '',
      net: f.querySelector('[data-swap-net]')?.innerText || '',
    };
    return before;
  })()`);
  console.log('SWAP_PREVIEW', JSON.stringify(swap).slice(0, 900));
  check('swap preview responds', swap.rate.includes('≈') && Number(swap.net) > 0 && !swap.disabled, `${swap.rate} · ${swap.net} BTC`);
  await js(`document.querySelector('[data-swap-submit]').click()`);
  await sleep(1100);
  const afterSwap = await js(`({ text: document.body.innerText, rows: document.querySelectorAll('[data-swap-row]').length, toast: document.querySelector('.lumen-toast, .toast, [class*=toast]')?.innerText || '' })`);
  check('swap executed and history shows', (afterSwap.toast.includes('已兑换') || afterSwap.text.includes('已兑换')) && afterSwap.text.includes('兑换记录') && afterSwap.text.includes('BTC'), afterSwap.toast || afterSwap.text.replace(/\n/g, ' | ').slice(0, 260));
  await b.screenshot(out + 'swap-desktop.png', { fullPage: true });

  await open('/contracts', 1600);
  await waitFor(`!!document.querySelector('[data-contract-open-form]')`, 'contract ticket');
  check('contracts route renders', await js(`!!document.querySelector('[data-contract-open-form]') && document.querySelector('h1')?.innerText.includes('合约')`), await js(`document.querySelector('h1')?.innerText`));
  await js(`(() => { const el = document.querySelector('[data-contract-transfer-amount]'); el.value = '1000'; el.dispatchEvent(new Event('input', { bubbles: true })); document.querySelector('[data-contract-transfer="in"]').click(); return 'clicked'; })()`);
  await sleep(900);
  console.log('CONTRACT_TRANSFER', JSON.stringify(await js(`document.body.innerText.slice(0,500)`)).slice(0, 500));
  await js(`(() => { const m = document.querySelector('[data-contract-margin]'); m.value = '100'; m.dispatchEvent(new Event('input', { bubbles: true })); const l = document.querySelector('[data-contract-leverage]'); l.value = '5'; l.dispatchEvent(new Event('input', { bubbles: true })); return 'filled'; })()`);
  await sleep(150);
  await js(`document.querySelector('[data-contract-submit]').click()`);
  await sleep(1200);
  console.log('CONTRACT_AFTER_OPEN', JSON.stringify(await js(`({ text: document.body.innerText.slice(0,700), close: document.querySelectorAll('[data-contract-close]').length })`)).slice(0, 900));
  const openCount = await js(`document.querySelectorAll('[data-contract-close]').length`);
  check('contract position opened', openCount > 0, openCount);
  await b.screenshot(out + 'contracts-desktop.png', { fullPage: true });
  if (openCount > 0) {
    await js(`document.querySelector('[data-contract-close]').click()`);
    await sleep(300);
    await js(`document.querySelector('[data-confirm-ok]')?.click()`);
    await sleep(1000);
    const afterClose = await js(`({ close: document.querySelectorAll('[data-contract-close]').length, text: document.body.innerText.slice(0,700) })`);
    check('contract position closes from UI', afterClose.close < openCount, JSON.stringify(afterClose).slice(0, 300));
  }

  await open('/loans', 1600);
  await waitFor(`!!document.querySelector('[data-loan-form]')`, 'loan ticket');
  check('loans route renders', await js(`!!document.querySelector('[data-loan-form]') && document.querySelector('h1')?.innerText.includes('借币')`), await js(`document.querySelector('h1')?.innerText`));
  await js(`(() => { const el = document.querySelector('[data-loan-amount]'); el.value = '0.001'; el.dispatchEvent(new Event('input', { bubbles: true })); return document.querySelector('[data-loan-collateral]')?.innerText; })()`);
  await sleep(200);
  console.log('LOAN_PREVIEW', JSON.stringify(await js(`document.body.innerText.slice(0,700)`)).slice(0, 900));
  await js(`document.querySelector('[data-loan-submit]').click()`);
  await sleep(1100);
  const afterLoan = await js(`({ text: document.body.innerText, repay: document.querySelectorAll('[data-loan-repay]').length })`);
  console.log('LOAN_AFTER', JSON.stringify(afterLoan).slice(0, 900));
  check('loan borrowed and active row appears', afterLoan.repay > 0, afterLoan.repay);
  await b.screenshot(out + 'loans-desktop.png', { fullPage: true });

  // Admin product pages.
  await b.goto(base + '/admin.html', 1200);
  check('admin page loads after user pages', await js(`!!document.querySelector('#login-form') || !!document.querySelector('.admin-sidebar, .a-sidebar, nav')`), await js(`document.body.innerText.slice(0,120)`));
  // If the admin session was set by same-origin fetch, admin.html should boot into shell; otherwise sign in via form.
  if (!(await js(`!!document.querySelector('[data-action="coin-create"]')`))) {
    const loginState = await js(`({ form: !!document.querySelector('#login-form'), text: document.body.innerText.slice(0,200) })`);
    console.log('ADMIN_STATE', JSON.stringify(loginState));
    if (loginState.form) {
      await js(`(() => { document.querySelector('#login-username').value = 'admin'; document.querySelector('#login-password').value = ${JSON.stringify(ADMIN_PASSWORD)}; document.querySelector('#login-form').requestSubmit(); return 'submitted'; })()`);
      await sleep(1200);
    }
  }
  await b.goto(base + '/admin.html?_s=' + (++navSeq) + '#/coins', 1200);
  check('admin coins route renders', await js(`document.querySelector('h1')?.innerText.includes('币种管理') && !!document.querySelector('[data-admin-coin]')`), await js(`document.body.innerText.slice(0,220)`));
  const oldCoinRows = await js(`document.querySelectorAll('[data-admin-coin]').length`);
  await js(`document.querySelector('[data-action="coin-create"]')?.click()`);
  await sleep(450);
  check('coin create modal opens', await js(`!!document.querySelector('#coin-form')`));
  await js(`(() => { const f=document.querySelector('#coin-form'); const v={symbol:'PEPE/USDT',name:'Pepe',price:'0.0000123',change24hPct:'3.5',high24:'0.000015',low24:'0.000009',volume24:'1000000',circulatingSupply:'420000000000',change1hPct:'0.2',change7dPct:'8.1',sigmaBps:'50',sortOrder:'50',tone:'#4CAF50'}; for (const [k,val] of Object.entries(v)) { if(f.elements[k]) f.elements[k].value=val; } if(f.elements.isActive) f.elements.isActive.checked=true; f.requestSubmit(); return 'submitted'; })()`);
  await sleep(1400);
  const afterCoinCreate = await js(`({ has: !!document.querySelector('[data-admin-coin="PEPE"]'), text: document.querySelector('main')?.innerText.slice(0,500) || document.body.innerText.slice(0,500), modal: !!document.querySelector('#coin-form') })`);
  check('admin creates a new coin', afterCoinCreate.has, JSON.stringify(afterCoinCreate).slice(0, 400));
  await b.screenshot(out + 'admin-coins.png', { fullPage: true });

  await b.goto(base + '/admin.html?_s=' + (++navSeq) + '#/lockups', 1200);
  check('admin lockups route renders', await js(`document.querySelector('h1')?.innerText.includes('锁仓产品') && !!document.querySelector('[data-admin-lockup]')`), await js(`document.body.innerText.slice(0,220)`));
  await js(`document.querySelector('[data-action="lockup-create"]')?.click()`);
  await sleep(450);
  await js(`(() => { const f=document.querySelector('#lockup-form'); const v={name:'UI 验收定期',durationDays:'45',dailyRatePct:'0.5',minAmount:'100',maxAmount:'5000',penaltyPct:'2',sortOrder:'5'}; for (const [k,val] of Object.entries(v)) { if(f.elements[k]) f.elements[k].value=val; } if(f.elements.isActive) f.elements.isActive.checked=true; if(f.elements.redeemable) f.elements.redeemable.checked=true; f.requestSubmit(); return 'submitted'; })()`);
  await sleep(1400);
  const afterLockupCreate = await js(`({ text: document.body.innerText.slice(0,650), rows: document.querySelectorAll('[data-admin-lockup]').length, has: document.body.innerText.includes('UI 验收定期') })`);
  console.log('LOCKUP_AFTER', JSON.stringify(afterLockupCreate).slice(0, 900));
  check('admin creates a lock-up product', afterLockupCreate.has, JSON.stringify(afterLockupCreate).slice(0, 300));
  await b.screenshot(out + 'admin-lockups.png', { fullPage: true });

  // Mobile layout checks for new pages.
  await b.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
  for (const [path, file] of [['/swap', 'swap-mobile'], ['/contracts', 'contracts-mobile'], ['/loans', 'loans-mobile']]) {
    await open(path, 1200);
    const selector = path === '/swap' ? '[data-swap-form]' : path === '/contracts' ? '[data-contract-open-form]' : '[data-loan-form]';
    await waitFor(`!!document.querySelector('${selector}')`, file + ' mobile route');
    const width = await js(`document.documentElement.scrollWidth`);
    check('mobile no horizontal overflow ' + path, width <= 390, width);
    await b.screenshot(out + file + '.png', { fullPage: true });
  }
  console.log('ERRORS', JSON.stringify(errors));
  console.log('FAILED_RESPONSES', JSON.stringify(failed));
  writeFileSync(out + 'report.json', JSON.stringify({ checks, errors, failed, oldCoinRows }, null, 2));
  console.log(`RESULT pass=${checks.filter(c => c.ok).length} fail=${checks.filter(c => !c.ok).length} consoleErrors=${errors.length} httpErrors=${failed.length}`);
} catch (error) {
  console.error('FATAL', error.stack || error);
  console.log('ERRORS', JSON.stringify(errors));
  console.log('FAILED_RESPONSES', JSON.stringify(failed));
  writeFileSync(out + 'report.json', JSON.stringify({ checks, errors, failed, fatal: String(error.stack || error) }, null, 2));
  process.exitCode = 1;
} finally {
  await b.close();
}
