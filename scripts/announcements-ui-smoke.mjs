import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { openBrowser, sleep } from './lib/cdp-client.mjs';

const BASE = 'http://127.0.0.1:4317';
const OUT = fileURLToPath(new URL('../artifacts/announcement-console/', import.meta.url));
mkdirSync(OUT, { recursive: true });
const checks = [];
const errors = [];
const failedResponses = [];
const check = (name, ok, detail = '') => {
  checks.push({ name, ok: Boolean(ok), detail: String(detail).slice(0, 1200) });
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ' :: ' + String(detail).slice(0, 1000) : ''}`);
};
async function waitFor(b, expression, label, timeout = 12000) {
  const start = Date.now();
  while (Date.now() - start < timeout) {
    try { if (await b.js(expression)) return true; } catch {}
    await sleep(250);
  }
  console.log('WAIT_TIMEOUT', label);
  return false;
}

function cookieHeader(res) {
  return (res.headers.getSetCookie ? res.headers.getSetCookie() : [res.headers.get('set-cookie')])
    .filter(Boolean).map((s) => s.split(';')[0]).join('; ');
}

const suffix = Date.now().toString(36).slice(-6);
const title = `UI 冒烟公告 ${suffix}`;
let createdId = null;
let b;
try {
  // Make sure the console has a waiting conversation to render.
  const demo = await fetch(`${BASE}/api/auth/register`, {
    method: 'POST', headers: { 'content-type': 'application/json', origin: BASE },
    body: JSON.stringify({ username: `acui_${suffix}`, displayName: 'Announcement UI', password: 'AcUi123!', email: `acui_${suffix}@example.com` }),
  });
  const demoCookie = cookieHeader(demo);
  const conversation = await fetch(`${BASE}/api/support/conversations`, {
    method: 'POST', headers: { 'content-type': 'application/json', origin: BASE, cookie: demoCookie },
    body: JSON.stringify({ topic: 'general' }),
  }).then((r) => r.json());
  const conversationId = conversation?.data?.conversation?.id;
  if (conversationId) {
    const sent = await fetch(`${BASE}/api/support/conversations/${conversationId}/messages`, {
      method: 'POST', headers: { 'content-type': 'application/json', origin: BASE, cookie: demoCookie },
      body: JSON.stringify({ body: '我想了解充值地址与网络确认时间。' }),
    });
    const escalated = await fetch(`${BASE}/api/support/conversations/${conversationId}/escalate`, {
      method: 'POST', headers: { 'content-type': 'application/json', origin: BASE, cookie: demoCookie },
      body: JSON.stringify({ reason: 'want human help' }),
    });
    check('waiting conversation is available for the console', sent.status < 300 && escalated.status < 300, `${sent.status}/${escalated.status}`);
  } else {
    check('waiting conversation is available for the console', false, JSON.stringify(conversation).slice(0, 400));
  }

  b = await openBrowser({ port: 9553, width: 1440, height: 1000, profileName: 'announcement-console-ui', localeSeed: 'zh-CN' });
  b.on('Runtime.exceptionThrown', (p) => {
    errors.push(p.exceptionDetails?.exception?.description || p.exceptionDetails?.text || 'exception');
  });
  b.on('Network.responseReceived', (p) => { if (p.response?.status >= 400) failedResponses.push(`${p.response.status} ${p.response.url}`); });

  await b.goto(`${BASE}/admin.html?ac=${suffix}`, 1000);
  const login = await b.js(`fetch('/api/admin/auth/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username: 'admin', password: 'LumenDemo-9xK7pQ2m' }) }).then(async r => ({ status: r.status, body: (await r.json()).ok }))`);
  check('admin login accepted', login.status === 200, JSON.stringify(login));

  await b.goto(`${BASE}/admin.html?ac2=${suffix}#/announcements`, 1300);
  const loaded = await waitFor(b, `document.querySelectorAll('[data-announcement-row]').length >= 5`, 'announcement list');
  check('admin announcement page renders the seeded list', loaded, await b.js(`document.querySelector('h1')?.innerText || ''`));
  await b.screenshot(`${OUT}admin-announcements-desktop.png`);

  await b.js(`document.querySelector('[data-announcement-create]')?.click()`); await sleep(500);
  const modal = await b.js(`({ open: !!document.querySelector('#announcement-editor-form'), title: document.querySelector('#announcement-editor-form h2, .ann-admin-modal h2')?.innerText || '' })`);
  check('new announcement editor opens', modal.open, JSON.stringify(modal));
  await b.js(`(() => {
    const f = document.querySelector('#announcement-editor-form');
    f.querySelector('[name="title"]').value = ${JSON.stringify(title)};
    f.querySelector('[name="category"]').value = 'product';
    f.querySelector('[name="status"]').value = 'draft';
    f.querySelector('[name="summary"]').value = '控制台 UI 冒烟测试草稿';
    f.querySelector('[name="body"]').value = '这是一条通过管理后台编辑器保存的测试公告正文。\\n\\n第二条段落用于验证正文排版。';
    f.requestSubmit();
  })()`);
  const created = await waitFor(b, `document.body.innerText.includes('公告已发布')`, 'create toast');
  await sleep(800);
  const afterCreate = await b.js(`({ rows: [...document.querySelectorAll('[data-announcement-row]')].map(r => r.innerText), toast: document.querySelector('.toast')?.innerText || '' })`);
  check('announcement draft is created through the UI', created && afterCreate.rows.some((r) => r.includes(title)), afterCreate.rows.slice(0, 2).join(' | ').slice(0, 600));
  const rowId = await b.js(`(() => { const r = [...document.querySelectorAll('[data-announcement-row]')].find(r => r.innerText.includes(${JSON.stringify(title)})); return r ? Number(r.dataset.announcementRow) : null; })()`);
  createdId = rowId;
  check('created announcement has a row id', Number.isInteger(createdId) && createdId > 5, `${createdId}`);
  await b.screenshot(`${OUT}admin-announcements-after-create.png`);

  await b.js(`(() => { const row = document.querySelector('[data-announcement-row="${createdId}"]'); row?.querySelector('[data-announcement-edit]')?.click(); })()`); await sleep(450);
  await b.js(`(() => { const f = document.querySelector('#announcement-editor-form'); f.querySelector('[name="status"]').value = 'published'; f.requestSubmit(); })()`);
  await waitFor(b, `!document.querySelector('#announcement-editor-form')`, 'editor closes after publish');
  await sleep(700);
  const afterPublish = await b.js(`[...document.querySelectorAll('[data-announcement-row]')].find(r => r.innerText.includes(${JSON.stringify(title)}))?.innerText || ''`);
  check('draft can be edited and published through the UI', afterPublish.includes('已发布'), afterPublish.slice(0, 500));

  await b.goto(`${BASE}/?ac3=${suffix}`, 1400);
  await b.js(`fetch('/api/auth/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username: 'acui_${suffix}', password: 'AcUi123!' }) })`); await sleep(500);
  await b.goto(`${BASE}/?ac4=${suffix}#/announcements`, 1700);
  const publicLoaded = await waitFor(b, `document.querySelector('.exchange-view h1')`, 'public announcements');
  const publicInfo = await b.js(`({ h1: document.querySelector('.exchange-view h1')?.innerText || '', text: document.querySelector('.exchange-view')?.innerText.slice(0, 3200) || '', cards: document.querySelectorAll('[data-announcement-id]').length, overflow: document.documentElement.scrollWidth - innerWidth })`);
  check('public announcements page loads', publicLoaded, publicInfo.h1);
  check('published UI announcement appears on the public page', publicInfo.text.includes(title), `${publicInfo.cards} cards`);
  check('public announcements page has no horizontal overflow', publicInfo.overflow <= 0, `${publicInfo.overflow}`);
  await b.screenshot(`${OUT}public-announcements-desktop.png`);

  await b.goto(`${BASE}/support-console.html?ac=${suffix}`, 1600);
  const signedIn = await waitFor(b, `!!document.querySelector('#sc-list') || !!document.querySelector('.sc-rail')`, 'support console signed in', 8000);
  if (!signedIn) {
    const logged = await b.js(`(() => { const f = document.querySelector('#sc-login-form'); if (!f) return false; f.querySelector('[name="username"]').value = 'admin'; f.querySelector('[name="password"]').value = 'LumenDemo-9xK7pQ2m'; f.requestSubmit(); return true; })()`);
    if (logged) await waitFor(b, `!!document.querySelector('.sc-rail')`, 'support console after login', 10000);
  }
  const consoleInfo = await b.js(`({ text: document.body.innerText.slice(0, 2300), voice: document.getElementById('sc-voice')?.value || '', rail: !!document.querySelector('.sc-rail'), overflow: document.documentElement.scrollWidth - innerWidth })`);
  check('independent support console opens with an admin session', consoleInfo.rail && /会话收件箱|客服指挥中心|Lumen Care/.test(consoleInfo.text), consoleInfo.text.slice(0, 400));
  check('voice selector and sound controls are present', !!consoleInfo.voice, consoleInfo.voice);
  check('support console has no horizontal overflow', consoleInfo.overflow <= 0, `${consoleInfo.overflow}`);
  await b.screenshot(`${OUT}support-console-desktop.png`);

  await b.js(`document.querySelector('[data-sc-view="quick"]')?.click()`); await sleep(1000);
  const quickInfo = await b.js(`({ text: document.querySelector('.exchange-view, #sc-root, .sc-main')?.innerText.slice(0, 2200) || document.body.innerText.slice(0, 2200), replies: document.querySelectorAll('[data-sc-quick-row]').length, form: !!document.querySelector('#sc-quick-form') })`);
  check('quick-replies library view renders seeded replies', quickInfo.replies >= 6, `${quickInfo.replies} replies`);
  await b.screenshot(`${OUT}support-console-quick-desktop.png`);

  await b.js(`document.querySelector('[data-sc-view="ai"]')?.click()`); await sleep(900);
  const aiInfo = await b.js(`({ form: !!document.querySelector('#sc-ai-form'), endpoint: !!document.querySelector('#sc-ai-form [name="endpoint"]'), hasEnormous: document.body.innerText.includes('enabled'), hasVoice: document.getElementById('sc-voice')?.value || '', text: document.querySelector('.sc-main, #sc-root')?.innerText.slice(0, 1200) || '' })`);
  check('AI settings view renders without a JS exception', aiInfo.form && aiInfo.endpoint, JSON.stringify(aiInfo).slice(0, 700));
  await b.screenshot(`${OUT}support-console-ai-desktop.png`);

  console.log('ERRORS', JSON.stringify(errors));
  console.log('FAILED_RESPONSES', JSON.stringify(failedResponses));
} catch (error) {
  console.log('SCRIPT_ERROR', error?.stack || error);
  errors.push(String(error?.stack || error));
} finally {
  if (createdId) {
    try {
      const res = await fetch(`${BASE}/api/admin/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json', origin: BASE }, body: JSON.stringify({ username: 'admin', password: 'LumenDemo-9xK7pQ2m' }) });
      const cookie = cookieHeader(res);
      const del = await fetch(`${BASE}/api/admin/announcements/${createdId}`, { method: 'DELETE', headers: { origin: BASE, cookie } });
      console.log('CLEANUP_DELETE', del.status);
    } catch (error) { console.log('CLEANUP_ERROR', String(error)); }
  }
  try { await b?.close(); } catch {}
  writeFileSync(`${OUT}ui-report.json`, JSON.stringify({ checks, errors, failedResponses }, null, 2));
  const pass = checks.filter((c) => c.ok).length;
  console.log(`REPORT ${pass}/${checks.length} pass; errors=${errors.length}; failedResponses=${failedResponses.length}`);
  if (checks.some((c) => !c.ok) || errors.length) process.exitCode = 1;
}
