import { mkdirSync, writeFileSync } from 'node:fs';
import { openBrowser, sleep } from './lib/cdp-client.mjs';

const out = 'artifacts/protection-ui';
mkdirSync(out, { recursive: true });
const b = await openBrowser({ port: 9583, width: 1440, height: 1000, profileName: 'protection-i18n' });
try {
  await b.goto('http://127.0.0.1:4317/?i18n-protection=1#/contracts');
  await b.js(`fetch('/api/auth/login',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({username:'vipu_43f919',password:'VipUi123!'})}).then(r=>r.json())`);
  await b.goto('http://127.0.0.1:4317/?i18n-protection=2#/contracts');
  await sleep(2600);
  await b.js(`import('/js/i18n.js').then(m=>m.setLocale('en'))`);
  await sleep(500);
  await b.js(`document.querySelector('[data-contract-edit-protection]')?.click()`);
  await sleep(500);
  const data = await b.js(`(() => {
    const f=document.querySelector('[data-contract-protection-form]');
    if(!f) return {text:'NO MODAL'};
    const tc=document.createTreeWalker(f, NodeFilter.SHOW_TEXT); let n; const cjk=[];
    while(n=tc.nextNode()) { const v=n.nodeValue.replace(/\\s+/g,' ').trim(); if(/[\\u3400-\\u9fff]/.test(v)) cjk.push(v); }
    for(const el of f.querySelectorAll('[placeholder],[title],[aria-label]')) for(const k of ['placeholder','title','aria-label']) { const v=el.getAttribute(k); if(v&&/[\\u3400-\\u9fff]/.test(v)) cjk.push(k+':'+v); }
    return {cjk:[...new Set(cjk)], text:f.innerText.slice(0,3000)};
  })()`);
  console.log(JSON.stringify(data, null, 2));
  await b.screenshot(`${out}/protection-i18n-en.png`);
  const ok = Array.isArray(data.cjk) && data.cjk.length === 0 && data.text.includes('Save protection') && data.text.includes('Quick presets');
  writeFileSync(`${out}/i18n-report.json`, JSON.stringify({ ok, cjk: data.cjk, text: data.text }, null, 2));
  console.log(`PROTECTION_I18N ${ok ? 'PASS' : 'FAIL'} cjk=${data.cjk?.length ?? 'missing'}`);
  await b.close();
  process.exit(ok ? 0 : 1);
} catch (error) {
  console.error('FATAL', error?.stack || error);
  await b.close().catch(() => {});
  process.exit(1);
}
