import { readFileSync, writeFileSync } from 'node:fs';
import { openBrowser, sleep } from './lib/cdp-client.mjs';

const base = 'http://127.0.0.1:4317';
const report = JSON.parse(readFileSync('artifacts/returns/ui-report.json', 'utf8'));
const page = await openBrowser({ port: 9494, profileName: 'returns-i18n-' + Date.now(), width: 1440, height: 1000 });
const errors = [];
page.on('Runtime.exceptionThrown', (p) => errors.push(p.exceptionDetails?.exception?.description || p.exceptionDetails?.text));
page.on('Log.entryAdded', (p) => { if (p.entry?.level === 'error' && !/status of 401/.test(p.entry.text || '')) errors.push(p.entry.text); });

const collectCjk = () => page.js(`(() => {
  const out = [];
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  let node;
  while ((node = walker.nextNode())) {
    const parent = node.parentElement;
    if (!parent || !parent.getClientRects().length || parent.closest('script,style,noscript,textarea,[data-i18n-ignore],.select,select')) continue;
    const text = (node.nodeValue || '').replace(/\\s+/g, ' ').trim();
    if (text && /[\\u3400-\\u9fff]/.test(text)) out.push(text);
  }
  return [...new Set(out)];
})()`);

const reportOut = { steps: [] };
try {
  await page.goto(base + '/', 1200);
  await page.js(`localStorage.setItem('lumen_locale', 'en')`);
  const status = await page.js(`fetch('/api/auth/login', { method:'POST', headers:{'content-type':'application/json'}, body:JSON.stringify({username:${JSON.stringify(report.username)},password:'ReturnsUi123!'}) }).then(r=>r.status)`);
  console.log('login', status);
  for (const [path, label] of [['trade', 'trade'], ['contracts', 'contracts'], ['kyc', 'kyc']]) {
    await page.goto(base + `/?i18n-returns=${path}-${Date.now()}#/${path}`, 1800);
    await sleep(2600);
    const cjk = await collectCjk();
    const h1 = await page.js(`document.querySelector('.exchange-view h1')?.innerText || ''`);
    console.log(label.toUpperCase(), 'H1', h1, 'CJK', JSON.stringify(cjk));
    reportOut.steps.push({ path, h1, cjk });
  }
  console.log('errors', JSON.stringify(errors));
  reportOut.errors = errors;
  writeFileSync('artifacts/returns/i18n-report.json', JSON.stringify(reportOut, null, 2));
  if (reportOut.steps.some((s) => s.cjk.length) || errors.length) process.exitCode = 1;
} catch (error) {
  process.stderr.write(String(error?.stack || error) + '\n');
  process.exitCode = 1;
} finally {
  await page.close();
}
