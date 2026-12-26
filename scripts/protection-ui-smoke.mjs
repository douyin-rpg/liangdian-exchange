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

const b = await openBrowser({ port: 9581, width: 1440, height: 1000, profileName: 'protection-ui' });
b.on('Runtime.exceptionThrown', (p) => errors.push(p.exceptionDetails?.exception?.description || p.exceptionDetails?.text));
const js = (code) => b.js(code);
async function waitFor(expr, timeout = 20000) {
  const start = Date.now();
  while (Date.now() - start < timeout) {
    try { if (await js(expr)) return true; } catch {}
    await sleep(160);
  }
  return false;
}

try {
  await b.goto(`${base}/?protection=${Date.now()}`);
  const login = await js(`fetch('/api/auth/login',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({username:'vipu_43f919',password:'VipUi123!'})}).then(r=>r.json())`);
  check('existing contract test user signs in', login.ok === true, login.error || login.ok);
  await b.goto(`${base}/?protection=${Date.now()}#/contracts`);
  check('contracts page and a real position are loaded', await waitFor(`document.querySelectorAll('.contract-position-pro').length > 0`));
  await sleep(1200);

  const over = await js(`(async()=>{const j=await (await fetch('/api/contracts/overview')).json();return j.data.openPositions.map(p=>({id:p.id,symbol:p.symbol,side:p.side,leverage:p.leverage,entry:p.entryPrice,mark:p.markPrice,liq:p.liquidationPrice,tp:p.takeProfitPrice,sl:p.stopLossPrice,margin:p.margin,quantity:p.quantity}));})()`);
  console.log('POSITIONS', JSON.stringify(over));
  check('an open position is available for the modal', over.length > 0, over.length);
  const position = over[0];

  await js(`document.querySelector('[data-contract-edit-protection="${position.id}"]').click()`);
  check('protection modal opens', await waitFor(`!!document.querySelector('[data-contract-protection-form]')`));
  await sleep(300);
  const initial = await js(`(() => {
    const f=document.querySelector('[data-contract-protection-form]');
    return {title:f.closest('.modal')?.querySelector('h2')?.textContent||'', quotes:f.querySelectorAll('.contract-protection-quote b').length,
      templates:f.querySelectorAll('[data-protection-template]:not(:disabled)').length, quick:f.querySelectorAll('[data-protection-quick]:not(:disabled)').length,
      tpQuick:f.querySelectorAll('[data-protection-quick="tp"]').length, slQuick:f.querySelectorAll('[data-protection-quick="sl"]').length,
      tp:f.querySelector('[data-protection-tp]').value, sl:f.querySelector('[data-protection-sl]').value,
      warns:f.querySelectorAll('.protection-preview[data-state="error"]').length,
      modalWidth: Math.round(f.closest('.modal').getBoundingClientRect().width), overflow:document.documentElement.scrollWidth>innerWidth};
  })()`);
  console.log('INITIAL', JSON.stringify(initial));
  check('modal has mark/liq/entry quote values', initial.quotes === 3, initial.quotes);
  check('modal offers percentage quick choices for both TP and SL', initial.tpQuick >= 4 && initial.slQuick >= 4, initial);
  check('modal offers one-click risk templates', initial.templates >= 1, initial.templates);
  await b.screenshot(`${out}/protection-modal-desktop.png`);
  await b.screenshot(`${out}/protection-modal-desktop-full.png`, { fullPage: true });

  await js(`document.querySelector('[data-protection-quick="tp"][data-protection-pct="10"]').click()`);
  await sleep(120);
  const tpSet = await js(`(() => { const f=document.querySelector('[data-contract-protection-form]'); return {tp:Number(f.querySelector('[data-protection-tp]').value), preview:f.querySelector('[data-protection-tp-preview]').textContent, state:f.querySelector('[data-protection-tp-preview]').dataset.state, btn:f.querySelector('button[type=submit]').disabled}; })()`);
  console.log('TP_SET', JSON.stringify(tpSet));
  const tpOnProfitableSide = position.side === 'long' ? tpSet.tp > position.mark : tpSet.tp < position.mark;
  check('TP 10% quick button sets the correct price on the profitable side', tpOnProfitableSide && tpSet.preview.includes('距标记 −10.00%'), { got: tpSet.tp, mark: position.mark, preview: tpSet.preview });
  check('TP preview shows distance and estimated PnL', tpSet.state === 'ok' && tpSet.preview.includes(`距标记 ${position.side === 'long' ? '+' : '−'}10.00%`) && tpSet.preview.includes('ROE'), tpSet.preview.slice(0, 160));

  await js(`(() => { const f=document.querySelector('[data-contract-protection-form]'); const s=f.querySelector('[data-protection-tp]'); const p=Number(${JSON.stringify(position.mark)}); s.value=String(p * ${position.side === 'long' ? '0.9' : '1.1'}); s.dispatchEvent(new Event('input',{bubbles:true})); })()`);
  const badTp = await js(`(() => { const f=document.querySelector('[data-contract-protection-form]'); return {preview:f.querySelector('[data-protection-tp-preview]').textContent,state:f.querySelector('[data-protection-tp-preview]').dataset.state,disabled:f.querySelector('button[type=submit]').disabled, aria:f.querySelector('[data-protection-tp]').getAttribute('aria-invalid')}; })()`);
  console.log('BAD_TP', JSON.stringify(badTp));
  check('wrong-side TP is explained inline and blocks saving', badTp.state === 'error' && badTp.disabled === true && badTp.aria === 'true', badTp.preview);

  await js(`document.querySelector('[data-protection-clear="tp"]').click()`);
  const cleared = await js(`(() => { const f=document.querySelector('[data-contract-protection-form]'); return {value:f.querySelector('[data-protection-tp]').value, preview:f.querySelector('[data-protection-tp-preview]').textContent,state:f.querySelector('[data-protection-tp-preview]').dataset.state}; })()`);
  check('per-field clear button removes the TP and shows a neutral state', cleared.value === '' && cleared.state === 'muted', cleared);

  await js(`document.querySelector('[data-protection-quick="sl"][data-protection-pct="1"]').click()`);
  await sleep(120);
  const slSet = await js(`(() => { const f=document.querySelector('[data-contract-protection-form]'); return {sl:Number(f.querySelector('[data-protection-sl]').value), preview:f.querySelector('[data-protection-sl-preview]').textContent,state:f.querySelector('[data-protection-sl-preview]').dataset.state,disabled:f.querySelector('button[type=submit]').disabled}; })()`);
  console.log('SL_SET', JSON.stringify(slSet));
  const slOnProtectiveSide = position.side === 'long' ? slSet.sl < position.mark : slSet.sl > position.mark;
  check('SL 1% quick button shows a valid preview', slSet.state === 'ok' && slOnProtectiveSide && slSet.preview.includes('距标记 +1.00%'), slSet);

  const tpl = await js(`(() => { const b=document.querySelector('[data-protection-template]:not(:disabled)'); if(!b)return null; b.click(); const f=document.querySelector('[data-contract-protection-form]'); return {tpl:b.dataset.protectionTemplate,tp:f.querySelector('[data-protection-tp]').value,sl:f.querySelector('[data-protection-sl]').value,disabled:f.querySelector('button[type=submit]').disabled}; })()`);
  await sleep(120);
  console.log('TEMPLATE', JSON.stringify(tpl));
  check('a one-click template fills both TP and SL', tpl && tpl.tp && tpl.sl && tpl.disabled === false, tpl);
  await b.screenshot(`${out}/protection-modal-desktop-filled.png`);

  const submitted = await js(`(async () => { const f=document.querySelector('[data-contract-protection-form]'); const tv=Number(f.querySelector('[data-protection-tp]').value); const sv=Number(f.querySelector('[data-protection-sl]').value); f.requestSubmit(); await new Promise(r=>setTimeout(r,1600)); const j=await (await fetch('/api/contracts/overview')).json(); const p=j.data.openPositions.find(x=>x.id===${position.id}); return {modal:!!document.querySelector('[data-contract-protection-form]'),tp:p?.takeProfitPrice,sl:p?.stopLossPrice,tv,sv}; })()`);
  console.log('SUBMITTED', JSON.stringify(submitted));
  check('save closes the modal and persists TP + SL', !submitted.modal && Math.abs(submitted.tp - submitted.tv) < 0.02 && Math.abs(submitted.sl - submitted.sv) < 0.02, submitted);

  const ticket = await js(`(() => { const f=document.querySelector('[data-contract-open-form]'); const mi=f.querySelector('[data-contract-margin]'); const qt=f.querySelector('[data-contract-tp-quick="5"]'); const qs=f.querySelector('[data-contract-sl-quick="5"]'); if(!qt||!qs)return null; mi.value='100'; mi.dispatchEvent(new Event('input',{bubbles:true})); qt.click(); const tv=f.querySelector('[data-contract-tp]').value; qs.click(); const sv=f.querySelector('[data-contract-sl]').value; const m=Number(document.querySelector('[data-contract-price]').textContent.replace(/[^0-9.]/g,'')); const before={tv,sv,m,preview:f.querySelector('[data-contract-tp-pnl]').textContent}; f.querySelector('[data-contract-protection-clear="tp"]').click(); return {...before,after:f.querySelector('[data-contract-tp]').value}; })()`);
  console.log('TICKET_QUICK', JSON.stringify(ticket));
  check('opening ticket has quick TP/SL chips and a clear action', ticket && ticket.after === '' && ticket.preview.includes('触发预估'), ticket);

  await b.screenshot(`${out}/contracts-quick-ticket-desktop.png`);
  await b.close();
  writeFileSync(`${out}/desktop-report.json`, JSON.stringify({ ok: checks.every((c) => c.ok), checks, errors }, null, 2));
  console.log(`PROTECTION_DESKTOP total=${checks.length} passed=${checks.filter((c) => c.ok).length} failed=${checks.filter((c) => !c.ok).length} errors=${errors.length}`);
  process.exit(checks.every((c) => c.ok) && !errors.length ? 0 : 1);
} catch (error) {
  console.error('FATAL', error.stack || error);
  try { await b.screenshot(`${out}/desktop-failure.png`); } catch {}
  try { await b.close(); } catch {}
  process.exit(1);
}
