import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { openBrowser, sleep } from './lib/cdp-client.mjs';

const BASE = 'http://127.0.0.1:4317';
const OUT = fileURLToPath(new URL('../artifacts/bots/', import.meta.url));
mkdirSync(OUT, { recursive: true });
const b = await openBrowser({ port: 9496, width: 1440, height: 1000, profileName: 'bots-i18n-check', localeSeed: 'zh-CN' });
const errors = [];
b.on('Runtime.exceptionThrown', (p) => errors.push(p.exceptionDetails?.exception?.description || p.exceptionDetails?.text || 'exception'));
try {
  await b.goto(`${BASE}/?botsi18n=1`, 1400);
  const login = await b.js(`fetch('/api/auth/login',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({username:'trade_smoke',password:'TradePass123!'})}).then(r=>r.status)`);
  console.log('login', login);
  const collect = () => b.js(`(() => {
    const out = [];
    const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    let n;
    while ((n = w.nextNode())) {
      const p = n.parentElement;
      if (!p || p.closest('script,style,noscript,textarea,[data-i18n-ignore],.locale-switcher,.acct-locale-select,.locale-menu,.lang-switch,[data-user-display-name]')) continue;
      const t = (n.nodeValue || '').replace(/\\s+/g, ' ').trim();
      if (/[\\u3400-\\u9fff]/.test(t) && t.length < 300) out.push(t);
    }
    return [...new Set(out)];
  })()`);
  const reports = [];
  for (const [name, hash] of [['market','bots'],['my','bots?tab=my']]) {
    await b.goto(`${BASE}/?botsi18n=${name}#/${hash}`, 1800);
    await b.js(`localStorage.setItem('lumen_locale','en'); location.reload()`);
    await sleep(2200);
    await b.js(`import('/js/i18n.js').then(m => m.setLocale('en'))`);
    await sleep(700);
    const cjk = await collect();
    const info = await b.js(`({ h1: document.querySelector('.exchange-view h1')?.innerText || '', lang: document.documentElement.lang, width: innerWidth, scroll: document.documentElement.scrollWidth, sample: (document.querySelector('.exchange-view')?.innerText || '').slice(0, 500) })`);
    console.log(name, JSON.stringify(info));
    console.log('CJK', JSON.stringify(cjk));
    await b.screenshot(`${OUT}bots-i18n-${name}-en.png`, { fullPage: false });
    reports.push({ name, cjk, info });
  }
  await b.goto(`${BASE}/?botsi18n=create#/bots`, 1700);
  await b.js(`localStorage.setItem('lumen_locale','en'); location.reload()`);
  await sleep(2100);
  await b.js(`import('/js/i18n.js').then(m => m.setLocale('en'))`);
  await sleep(500);
  await b.js(`document.querySelector('[data-bot-create="spot_grid"]').click()`);
  await sleep(500);
  const createCjk = await collect();
  console.log('create CJK', JSON.stringify(createCjk));
  await b.screenshot(`${OUT}bots-i18n-create-en.png`, { fullPage: false });
  reports.push({ name: 'create', cjk: createCjk, info: await b.js(`({ modal: !!document.querySelector('#modal-root .modal'), text: (document.querySelector('#modal-root')?.innerText || '').slice(0, 500) })`) });
  writeFileSync(`${OUT}i18n-report.json`, JSON.stringify({ reports, errors }, null, 2));
  console.log('RESULT cjk', reports.map(r => `${r.name}:${r.cjk.length}`).join(' '));
  if (reports.some(r => r.cjk.length)) process.exitCode = 1;
} finally {
  await b.close();
}

