import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { openBrowser, sleep } from './lib/cdp-client.mjs';
const BASE = 'http://127.0.0.1:4317';
const OUT = fileURLToPath(new URL('../artifacts/vip-ui/', import.meta.url));
mkdirSync(OUT, { recursive: true });
const checks = [];
const errors = [];
function check(name, ok, detail = '') { checks.push({ name, ok: Boolean(ok), detail: String(detail).slice(0, 1000) }); console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ' :: ' + String(detail).slice(0, 500) : ''}`); }
async function waitFor(b, expression, label, timeout = 18000) { const start = Date.now(); while (Date.now() - start < timeout) { try { if (await b.js(expression)) return true; } catch {} await sleep(250); } console.log('WAIT_TIMEOUT', label); return false; }
let b;
try {
  b = await openBrowser({ port: 9555, width: 1440, height: 1000, profileName: 'vip-admin', localeSeed: 'zh-CN' });
  b.on('Runtime.exceptionThrown', (p) => errors.push(p.exceptionDetails?.exception?.description || p.exceptionDetails?.text || 'exception'));
  await b.goto(`${BASE}/admin.html?vipadm=1#/users`, 1500);
  await waitFor(b, `!!document.querySelector('#login-form')`, 'admin login form');
  await b.js(`(() => { const f=document.querySelector('#login-form'); f.querySelector('#login-username').value='admin'; f.querySelector('#login-password').value='LumenDemo-9xK7pQ2m'; f.requestSubmit(); })()`);
  await waitFor(b, `!!document.querySelector('#admin-view h1') && !document.querySelector('#admin-view .loading-block')`, 'admin login success', 16000);
  const h1 = await b.js(`document.querySelector('#admin-view h1')?.innerText || ''`);
  check('admin login reaches users page', /用户管理/.test(h1), h1);
  await waitFor(b, `!!document.querySelector('[data-open-user="45"]')`, 'user 45 button');
  await b.js(`document.querySelector('[data-open-user="45"]').click()`);
  await waitFor(b, `!!document.querySelector('[data-edit-deposit-address]')`, 'address section');
  const detail0 = await b.js(`({ title: document.querySelector('#admin-modal-root .drawer-title h2')?.innerText || document.body.innerText.includes('充值地址管理'), buttons: [...document.querySelectorAll('[data-edit-deposit-address]')].map(b=>b.dataset.editDepositAddress), text: document.querySelector('#admin-modal-root')?.innerText.includes('充值地址管理') || false, bad: /检测到篡改/.test(document.querySelector('#admin-modal-root')?.innerText || '') })`);
  check('admin user drawer shows deposit address management for both networks', detail0.buttons.length === 2 && detail0.text === true, JSON.stringify(detail0));
  await b.screenshot(`${OUT}admin-address-desktop.png`);
  await b.js(`document.querySelector('[data-edit-deposit-address="TRC20"]').click()`);
  await waitFor(b, `!!document.querySelector('#deposit-address-form')`, 'edit address modal');
  const modalFields = await b.js(`(() => { const o=[...document.querySelectorAll('#admin-modal-root > *')].pop(); return { title: o?.querySelector('h2')?.innerText || '', address: document.querySelector('#deposit-address-value')?.value || '', hasReason: !!document.querySelector('#deposit-address-reason') }; })()`);
  check('admin address modal contains input and reason fields', /修改充值地址/.test(modalFields.title) && modalFields.hasReason, JSON.stringify(modalFields).slice(0, 300));
  await b.screenshot(`${OUT}admin-address-modal-desktop.png`);
  await b.js(`(() => { const f=document.querySelector('#deposit-address-form'); f.querySelector('#deposit-address-value').value='T111111111111111111111111111111112'; f.querySelector('#deposit-address-reason').value='VIP UI smoke address rotation'; f.requestSubmit(); })()`);
  const saved = await waitFor(b, `document.querySelector('#admin-modal-root')?.innerText.includes('T111111111111111111111111111111112') && !document.querySelector('#deposit-address-form') && document.querySelector('#admin-modal-root .drawer-title h2')`, 'address saved and drawer reopened', 14000);
  await sleep(500);
  const after = await b.js(`({ text: document.querySelector('#admin-modal-root')?.innerText || '', toast: document.querySelector('#admin-toast-root')?.innerText || '' })`);
  check('admin can save a TRC20 address and drawer reopens with admin source', saved && after.text.includes('T111111111111111111111111111111112') && after.text.includes('管理员设置') && after.text.includes('完整性通过'), `saved=${saved} toast=${after.toast.slice(0,200)}`);
  await b.screenshot(`${OUT}admin-address-updated-desktop.png`);
  // restore system derivation through the UI too
  await b.js(`document.querySelector('[data-edit-deposit-address="TRC20"]').click()`);
  await waitFor(b, `!!document.querySelector('#deposit-address-form')`, 'edit address modal again');
  await b.js(`(() => { const f=document.querySelector('#deposit-address-form'); f.querySelector('#deposit-address-value').value=''; f.querySelector('#deposit-address-reason').value='VIP UI smoke restore derived'; f.requestSubmit(); })()`);
  const restored = await waitFor(b, `document.querySelector('#admin-modal-root .drawer-title h2') && !document.querySelector('#deposit-address-form') && !document.querySelector('#admin-modal-root')?.innerText.includes('T111111111111111111111111111111112')`, 'address restored', 14000);
  await sleep(600);
  const restoredText = await b.js(`document.querySelector('#admin-modal-root')?.innerText || ''`);
  check('admin can restore system-derived address via empty value', restored && restoredText.includes('系统派生') && !restoredText.includes('T111111111111111111111111111111112'), restored ? restoredText.slice(0, 200) : 'no toast');
  check('no runtime exceptions', errors.length === 0, errors.join(' | '));
} catch (error) {
  errors.push(String(error?.stack || error)); console.error(error);
  if (b) { try { await b.screenshot(`${OUT}admin-vip-failure.png`, { fullPage: true }); } catch {} }
} finally {
  const passed = checks.filter((c) => c.ok).length;
  writeFileSync(`${OUT}admin-report.json`, JSON.stringify({ checks, errors, passed, failed: checks.length - passed }, null, 2));
  console.log(`RESULT ${passed}/${checks.length}`);
  if (b) { try { await b.close(); } catch {} }
  process.exit(passed === checks.length && !errors.length ? 0 : 1);
}
