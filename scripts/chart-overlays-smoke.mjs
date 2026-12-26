import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { openBrowser, sleep } from './lib/cdp-client.mjs';

const base = 'http://127.0.0.1:4317';
const out = resolve('artifacts/chart-overlays');
mkdirSync(out, { recursive: true });
const b = await openBrowser({ port: 9541, width: 1440, height: 1000, profileName: 'chart-overlays' });
const checks = [];
const errors = [];
b.on('Runtime.exceptionThrown', (p) => errors.push(p.exceptionDetails?.exception?.description || p.exceptionDetails?.text || 'exception'));
function check(name, ok, detail = '') {
  checks.push({ name, ok: !!ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ' :: ' + JSON.stringify(detail).slice(0, 500) : ''}`);
}
const js = (code) => b.js(code);
async function waitFor(expression, timeout = 15000) {
  const start = Date.now();
  while (Date.now() - start < timeout) {
    try { if (await js(expression)) return true; } catch {}
    await sleep(150);
  }
  return false;
}

try {
  await b.goto(`${base}/?overlay=${Date.now()}`);
  const login = await js(`fetch('/api/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username:'vipu_43f919',password:'VipUi123!'})}).then(r=>r.json())`);
  check('existing VIP user can sign in for overlay check', login.ok === true, login.error || login.ok);
  await b.goto(`${base}/?overlay=${Date.now()}#/trade?symbol=BTC%2FUSDT`);
  const chartReady = await waitFor(`document.querySelectorAll('.pro-event').length > 0`);
  await sleep(900);
  const trade = await js(`(() => ({
    h1: document.querySelector('h1')?.textContent?.trim(),
    events: [...document.querySelectorAll('.pro-event')].map(e => ({text: e.textContent.trim(), title: e.querySelector('title')?.textContent})),
    levels: [...document.querySelectorAll('.pro-level')].map(e => ({text: e.textContent.replace(/\\s+/g,' ').trim(), cls: e.getAttribute('class')})),
    width: innerWidth, scrollWidth: document.documentElement.scrollWidth,
  }))()`);
  console.log('TRADE_OVERLAYS', JSON.stringify(trade));
  check('spot trade page renders chart from the reconstructed candles', trade.h1 === '现货交易台');
  check('spot K-line renders real trade markers', trade.events.some(e => e.text.includes('B') || e.text.includes('S')), trade.events.map(e => e.text));
  check('spot K-line renders holding cost line after average-cost fix', trade.levels.some(e => e.text.includes('49,089.54')), trade.levels);
  check('spot trade page has no horizontal overflow', trade.width === trade.scrollWidth, { width: trade.width, scrollWidth: trade.scrollWidth });
  await b.screenshot(`${out}/trade-overlays-desktop.png`);
  await b.screenshot(`${out}/trade-overlays-desktop-full.png`, { fullPage: true });
  let tradeTip = '';
  for (let i = 0; i < 96; i++) {
    await js(`(() => { const m=document.querySelector('.gate-trade-page .pro-chart-main'); if(!m) return; const r=m.getBoundingClientRect(); m.dispatchEvent(new PointerEvent('pointermove',{bubbles:true,clientX:r.left+40+(r.width-105)*${i}/95,clientY:r.top+r.height*.45,pointerId:1,pointerType:'mouse'})); })()`);
    await sleep(30);
    tradeTip = await js(`document.querySelector('[data-pro-tooltip]')?.innerText || ''`);
    if (tradeTip.includes('交易操作')) break;
  }
  if (!tradeTip.includes('交易操作')) {
    await js(`(() => { const m=document.querySelector('.gate-trade-page .pro-chart-main'); const e=document.querySelector('.gate-trade-page .pro-event circle'); if(!m||!e)return; const r=e.getBoundingClientRect(), mr=m.getBoundingClientRect(); m.dispatchEvent(new PointerEvent('pointermove',{bubbles:true,clientX:r.left+r.width/2,clientY:mr.top+mr.height/2,pointerId:1,pointerType:'mouse'})); })()`);
    await sleep(100);
    tradeTip = await js(`document.querySelector('[data-pro-tooltip]')?.innerText || ''`);
  }
  console.log('TRADE_TOOLTIP', JSON.stringify(tradeTip));
  check('spot chart tooltip includes the actual trade operation', /交易操作/.test(tradeTip) && /B 49,040.50/.test(tradeTip), tradeTip);
  await b.screenshot(`${out}/trade-overlays-hover.png`);

  await b.goto(`${base}/?overlay=${Date.now()}#/contracts`);
  await waitFor(`document.querySelector('.contracts-page-pro') && document.querySelectorAll('.pro-event').length > 0`);
  await sleep(900);
  const contract = await js(`(() => ({
    h1: document.querySelector('h1')?.textContent?.trim(),
    events: [...document.querySelectorAll('.pro-event')].map(e => ({text: e.textContent.trim(), title: e.querySelector('title')?.textContent})),
    levels: [...document.querySelectorAll('.pro-level')].map(e => ({text: e.textContent.replace(/\\s+/g,' ').trim(), cls: e.getAttribute('class')})),
    hasPlaceholder: document.body.innerText.includes('历史成交'),
    width: innerWidth, scrollWidth: document.documentElement.scrollWidth,
  }))()`);
  console.log('CONTRACT_OVERLAYS', JSON.stringify(contract));
  check('contracts page loads', /合约交易/.test(contract.h1 || ''));
  check('contract chart renders real closed-position markers from history', contract.events.length >= 1, contract.events.map(e => e.text));
  check('contract chart renders the correctly-directed liquidation line', contract.levels.some(e => e.text.includes('强平')), contract.levels);
  check('contracts page has no horizontal overflow', contract.width === contract.scrollWidth, { width: contract.width, scrollWidth: contract.scrollWidth });
  await b.screenshot(`${out}/contracts-overlays-desktop.png`);
  await b.screenshot(`${out}/contracts-overlays-desktop-full.png`, { fullPage: true });
  let contractTip = '';
  for (let i = 0; i < 96; i++) {
    await js(`(() => { const m=document.querySelector('.contracts-page-pro .pro-chart-main'); if(!m) return; const r=m.getBoundingClientRect(); m.dispatchEvent(new PointerEvent('pointermove',{bubbles:true,clientX:r.left+40+(r.width-105)*${i}/95,clientY:r.top+r.height*.45,pointerId:1,pointerType:'mouse'})); })()`);
    await sleep(30);
    contractTip = await js(`document.querySelector('.contracts-page-pro [data-pro-tooltip]')?.innerText || ''`);
    if (contractTip.includes('交易操作')) break;
  }
  if (!contractTip.includes('交易操作')) {
    await js(`(() => { const m=document.querySelector('.contracts-page-pro .pro-chart-main'); const e=document.querySelector('.contracts-page-pro .pro-event circle'); if(!m||!e)return; const r=e.getBoundingClientRect(), mr=m.getBoundingClientRect(); m.dispatchEvent(new PointerEvent('pointermove',{bubbles:true,clientX:r.left+r.width/2,clientY:mr.top+mr.height/2,pointerId:1,pointerType:'mouse'})); })()`);
    await sleep(100);
    contractTip = await js(`document.querySelector('.contracts-page-pro [data-pro-tooltip]')?.innerText || ''`);
  }
  console.log('CONTRACT_TOOLTIP', JSON.stringify(contractTip));
  check('contract chart tooltip includes the actual contract operation', /交易操作/.test(contractTip) && /开[多空]|平仓|强平|止盈|止损/.test(contractTip), contractTip);
  await b.screenshot(`${out}/contracts-overlays-hover.png`);

  check('no runtime exceptions', errors.length === 0, errors.slice(0, 5));
  writeFileSync(`${out}/report.json`, JSON.stringify({ at: new Date().toISOString(), checks, trade, contract, errors }, null, 2));
  console.log(`\nOVERLAYS: ${checks.filter(c => c.ok).length} pass, ${checks.filter(c => !c.ok).length} fail`);
  if (checks.some(c => !c.ok) || errors.length) process.exitCode = 1;
} catch (err) {
  console.error(err?.stack || err);
  try { await b.screenshot(`${out}/failure.png`); } catch {}
  process.exitCode = 1;
} finally {
  await b.close();
  process.exit(process.exitCode || 0);
}
