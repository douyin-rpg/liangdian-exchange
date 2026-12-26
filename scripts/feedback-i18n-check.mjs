import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { openBrowser, sleep } from './lib/cdp-client.mjs';

const BASE = 'http://127.0.0.1:4317';
const OUT = fileURLToPath(new URL('../artifacts/feedback-round/', import.meta.url));
mkdirSync(OUT, { recursive: true });
const b = await openBrowser({ port: 9514, width: 1440, height: 1000, profileName: 'feedback-i18n', localeSeed: 'zh-CN' });
const reports = [];
let passed = 0;
let failed = 0;
const check = (name, ok, detail = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ' :: ' + String(detail).slice(0, 300) : ''}`);
  if (ok) passed += 1;
  else failed += 1;
};

try {
  await b.goto(`${BASE}/?feedbacki18n=1`, 1400);
  const username = `fbi_${Date.now().toString(36).slice(-6)}`;
  const password = 'Feedback123!';
  const reg = await b.js(`fetch('/api/auth/register',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({username:${JSON.stringify(username)},displayName:'Language QA',password:${JSON.stringify(password)}})}).then(r=>r.status)`);
  check('feedback i18n account registered', reg === 201, reg);

  const collect = () => b.js(`(() => {
    const out = [];
    const w = document.createTreeWalker(document.querySelector('.exchange-view') || document.body, NodeFilter.SHOW_TEXT);
    let n;
    while ((n = w.nextNode())) {
      const p = n.parentElement;
      if (!p || p.closest('script,style,noscript,textarea,[data-i18n-ignore],.locale-switcher,.acct-locale-select,.locale-menu,.lang-switch,.acct2-name-row,.profile-copy,[data-user-display-name]')) continue;
      const t = (n.nodeValue || '').replace(/\\s+/g, ' ').trim();
      if (/[\\u3400-\\u9fff]/.test(t) && t.length < 300) out.push(t);
    }
    return [...new Set(out)];
  })()`);

  for (const route of ['account', 'settings', 'trade']) {
    await b.goto(`${BASE}/?feedbacki18n=${route}#/${route}`, 1800);
    await b.js(`localStorage.setItem('lumen_locale','en'); location.reload()`);
    await sleep(2100);
    await b.js(`import('/js/i18n.js').then(m => m.setLocale('en'))`);
    await sleep(700);
    const cjk = await collect();
    const info = await b.js(`({ h1: document.querySelector('.exchange-view h1')?.innerText || '', lang: document.documentElement.lang, locale: localStorage.getItem('lumen_locale'), width: innerWidth, scroll: document.documentElement.scrollWidth, sample: (document.querySelector('.exchange-view')?.innerText || '').slice(0, 500) })`);
    console.log(route, JSON.stringify(info));
    check(`${route} English has no business Chinese`, cjk.length === 0, JSON.stringify(cjk));
    check(`${route} desktop has no horizontal overflow`, info.width === info.scroll, `${info.width}/${info.scroll}`);
    await b.screenshot(`${OUT}feedback-i18n-${route}-en.png`, { fullPage: false });
    reports.push({ route, cjk, info });
  }
  writeFileSync(`${OUT}i18n-report.json`, JSON.stringify({ reports, passed, failed }, null, 2));
  console.log('RESULT cjk', reports.map(r => `${r.route}:${r.cjk.length}`).join(' '), `pass=${passed} fail=${failed}`);
  if (failed) process.exitCode = 1;
} finally {
  await b.close();
}
