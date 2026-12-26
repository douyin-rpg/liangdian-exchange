import { mkdirSync, writeFileSync } from 'node:fs';
import { openBrowser, sleep } from './lib/cdp-client.mjs';

const base = 'http://127.0.0.1:4317';
const out = 'artifacts/protection-ui';
mkdirSync(out, { recursive: true });
const checks = [];
const errors = [];
function check(name, ok, detail = '') {
  checks.push({ name, ok: Boolean(ok), detail });
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail === '' ? '' : ' :: ' + JSON.stringify(detail).slice(0, 500)}`);
}
const b = await openBrowser({ port: 9582, width: 390, height: 844, mobile: true, profileName: 'protection-mobile' });
b.on('Runtime.exceptionThrown', (p) => errors.push(p.exceptionDetails?.exception?.description || p.exceptionDetails?.text));
const js = (code) => b.js(code);
async function waitFor(expr, timeout = 20000) {
  const start = Date.now();
  while (Date.now() - start < timeout) {
    try { if (await js(expr)) return true; } catch {}
    await sleep(150);
  }
  return false;
}
try {
  await b.goto(`${base}/?protection-mobile=${Date.now()}`);
  await js(`fetch('/api/auth/login',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({username:'vipu_43f919',password:'VipUi123!'})}).then(r=>r.json())`);
  await b.goto(`${base}/?protection-mobile=${Date.now()}#/contracts`);
  await waitFor(`document.querySelectorAll('.contract-position-pro').length > 0`);
  await sleep(1000);
  await js(`document.querySelector('[data-contract-edit-protection]').click()`);
  await waitFor(`!!document.querySelector('[data-contract-protection-form]')`);
  await sleep(350);
  const info = await js(`(() => { const f=document.querySelector('[data-contract-protection-form]'); const m=f.closest('.modal'); const r=m.getBoundingClientRect(); return {w:innerWidth,sw:document.documentElement.scrollWidth,modalW:Math.round(r.width),x:Math.round(r.x),templates:f.querySelectorAll('[data-protection-template]:not(:disabled)').length,tpQuick:f.querySelectorAll('[data-protection-quick="tp"]:not(:disabled)').length,slQuick:f.querySelectorAll('[data-protection-quick="sl"]:not(:disabled)').length,quotes:f.querySelectorAll('.contract-protection-quote b').length,overflow:document.documentElement.scrollWidth>innerWidth, btn:!!f.querySelector('button[type=submit]')}; })()`);
  console.log('MOBILE', JSON.stringify(info));
  check('mobile modal fits the 390px viewport without overflow', info.w === 390 && info.sw === 390 && info.modalW <= 390 && info.x >= 0 && !info.overflow, info);
  check('mobile modal keeps quote summary and both quick action groups', info.quotes === 3 && info.templates >= 1 && info.tpQuick >= 4 && info.slQuick >= 1, info);
  await b.screenshot(`${out}/protection-modal-mobile.png`);
  await b.screenshot(`${out}/protection-modal-mobile-full.png`, { fullPage: true });
  await js(`document.querySelector('[data-protection-quick="tp"][data-protection-pct="10"]').click()`);
  await sleep(100);
  const state = await js(`(() => { const f=document.querySelector('[data-contract-protection-form]'); const r=f.closest('.modal').getBoundingClientRect(); return {preview:f.querySelector('[data-protection-tp-preview]').textContent,state:f.querySelector('[data-protection-tp-preview]').dataset.state,disabled:f.querySelector('button[type=submit]').disabled,overflow:document.documentElement.scrollWidth>innerWidth,modalBottom:Math.round(r.bottom),innerH:innerHeight}; })()`);
  console.log('AFTER_TP', JSON.stringify(state));
  check('quick TP works on mobile and keeps the sheet inside the viewport', state.state === 'ok' && state.disabled === false && !state.overflow && state.modalBottom <= state.innerH + 2, state);
  await js(`document.querySelector('[data-protection-template]:not(:disabled)').click()`);
  await sleep(150);
  const filled = await js(`(() => { const f=document.querySelector('[data-contract-protection-form]'); return {tp:f.querySelector('[data-protection-tp]').value,sl:f.querySelector('[data-protection-sl]').value,disabled:f.querySelector('button[type=submit]').disabled}; })()`);
  check('one-click template fills both fields on mobile', Boolean(filled.tp && filled.sl) && filled.disabled === false, filled);
  await b.screenshot(`${out}/protection-modal-mobile-filled.png`);
  await js(`document.querySelector('[data-contract-protection-form] button[type=submit]').click()`);
  await sleep(1500);
  const closed = await js(`({closed:!document.querySelector('[data-contract-protection-form]'),overflow:document.documentElement.scrollWidth>innerWidth,toast:document.body.innerText.includes('止盈')})`);
  check('mobile save closes the modal with page still at 390px', closed.closed && !closed.overflow, closed);
  check('no runtime exceptions', errors.length === 0, errors);
  writeFileSync(`${out}/mobile-report.json`, JSON.stringify({ ok: checks.every((c) => c.ok), checks, errors }, null, 2));
  console.log(`PROTECTION_MOBILE total=${checks.length} passed=${checks.filter((c) => c.ok).length} failed=${checks.filter((c) => !c.ok).length} errors=${errors.length}`);
  await b.close();
  process.exit(checks.every((c) => c.ok) && !errors.length ? 0 : 1);
} catch (error) {
  console.error('FATAL', error?.stack || error);
  await b.close().catch(() => {});
  process.exit(1);
}
