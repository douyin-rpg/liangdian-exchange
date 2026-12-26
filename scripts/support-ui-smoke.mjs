import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { openBrowser, sleep } from './lib/cdp-client.mjs';

const BASE = 'http://127.0.0.1:4317';
const OUT = fileURLToPath(new URL('../artifacts/support/', import.meta.url));
mkdirSync(OUT, { recursive: true });
const checks = [];
function check(name, ok, detail = '') {
  checks.push({ name, ok: Boolean(ok), detail: String(detail).slice(0, 320) });
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ' :: ' + String(detail).slice(0, 160) : ''}`);
}
function attach(b, errors, failed) {
  b.on('Runtime.exceptionThrown', (p) => errors.push(p.exceptionDetails?.exception?.description || p.exceptionDetails?.text || 'exception'));
  b.on('Log.entryAdded', (p) => { if (p.entry?.level === 'error' && !/status of 401/.test(p.entry.text || '')) errors.push(p.entry.text || 'log error'); });
  b.on('Network.responseReceived', (p) => {
    if (p.response?.status >= 400 && !p.response.url.endsWith('/api/me') && !p.response.url.endsWith('/api/admin/auth/me') && !p.response.url.endsWith('/favicon.ico')) {
      failed.push(`${p.response.status} ${p.response.url}`);
    }
  });
}
async function waitFor(b, expression, label, timeout = 12000) {
  const started = Date.now();
  while (Date.now() - started < timeout) {
    if (await b.js(expression)) return true;
    await sleep(200);
  }
  console.log('WAIT_TIMEOUT', label);
  return false;
}
async function login(b, username, password) {
  return b.js(`fetch('/api/auth/login',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(${JSON.stringify({ username, password })} )}).then(r=>r.status)`);
}
async function adminLogin(b, password = 'Admin1234!') {
  return b.js(`fetch('/api/admin/auth/login',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({username:'admin',password:${JSON.stringify(password)}})}).then(r=>r.status)`);
}
async function snap(b, name, fullPage = false) {
  await b.screenshot(OUT + name, { fullPage });
}

const suffix = Date.now().toString(36).slice(-6);
const username = `supui_${suffix}`;
const password = 'SupportUi123!';
let cid = null;
const mobile = { errors: [], failed: [] };
const desktop = { errors: [], failed: [] };
const adminDesktop = { errors: [], failed: [] };
const adminMobile = { errors: [], failed: [] };

// ------------------------------- user desktop -------------------------------
const u = await openBrowser({ port: 9461, width: 1440, height: 1000, profileName: 'support-ui-user' });
attach(u, desktop.errors, desktop.failed);
try {
  await u.goto(`${BASE}/?supui=${Date.now()}`, 1400);
  let res = await u.js(`fetch('/api/auth/register',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(${JSON.stringify({ username, displayName: 'Support Visual', password })} )}).then(r=>r.status)`);
  console.log('REGISTER', res);
  if (res !== 201) res = await login(u, username, password);
  check('support user session established', res === 200 || res === 201, res);
  await u.goto(`${BASE}/?supui=${Date.now()}#/support`, 1800);
  let ready = await waitFor(u, `!!document.querySelector('[data-support-page] .sup-messages') && !document.querySelector('.skeleton-shimmer')`, 'user support ready');
  check('user support page renders', ready && (await u.js(`document.querySelector('.exchange-view h1')?.innerText || document.querySelector('h1')?.innerText || ''`)).includes('在线客服'), await u.js(`document.title`));
  await sleep(500);
  const first = await u.js(`(() => {
    const page = document.querySelector('[data-support-page]');
    const open = document.querySelector('[data-support-open].is-active');
    cid = Number(open?.dataset.supportOpen || 0);
    return {
      cid, messages: document.querySelectorAll('[data-support-messages] .sup-message').length,
      status: document.querySelector('.sup-status')?.textContent?.trim(),
      header: document.querySelector('.sup-chat-header h2')?.innerText,
      composer: !!document.querySelector('[data-support-input]'),
      quick: document.querySelectorAll('.sup-topic-list [data-support-topic]').length,
      navSupport: [...document.querySelectorAll('a[href="#/support"]')].length,
      width: innerWidth, scrollWidth: document.documentElement.scrollWidth,
      text: document.querySelector('[data-support-page]')?.innerText?.replace(/\s+/g, ' ').slice(0, 220),
    };
  })()`);
  cid = first.cid;
  console.log('FIRST', JSON.stringify(first));
  check('support page has active conversation+greeting', first.cid > 0 && first.messages >= 1 && /智能客服/.test(first.status || ''), JSON.stringify(first).slice(0, 160));
  check('support quick topics rendered', first.quick >= 6, first.quick);
  check('support in nav and desktop no overflow', first.navSupport >= 1 && first.scrollWidth === first.width, `${first.navSupport} @ ${first.scrollWidth}/${first.width}`);
  await snap(u, 'user-desktop-chat.png');

  // quick topic click -> bot reply
  await u.js(`document.querySelector('.sup-topic-list [data-support-topic]')?.click()`);
  let answered = await waitFor(u, `document.querySelectorAll('[data-support-messages] .sup-message').length >= 3 && /交易哈希/.test(document.querySelector('[data-support-messages]')?.innerText || '')`, 'quick topic reply');
  check('quick topic sends and gets bot reply', answered, await u.js(`document.querySelectorAll('.sup-message').length`));
  await snap(u, 'user-desktop-bot-chat.png');

  // typing a message and pressing send
  await u.js(`(() => { const el=document.querySelector('[data-support-input]'); el.value='提现审核一般多久可以到账？'; el.dispatchEvent(new Event('input',{bubbles:true})); document.querySelector('.sup-send').click(); })()`);
  let typed = await waitFor(u, `document.querySelectorAll('[data-support-messages] .sup-message').length >= 5`, 'typed message sent');
  check('free-text message sends and updates thread', typed, await u.js(`document.querySelectorAll('.sup-message').length`));

  // transfer to human
  await u.js(`(document.querySelector('.sup-chat-actions [data-support-escalate]') || document.querySelector('[data-support-escalate]'))?.click()`);
  const waiting = await waitFor(u, `/等待人工客服/.test(document.querySelector('.sup-status')?.textContent || '') && !!document.querySelector('.sup-waiting')`, 'escalated to waiting');
  check('transfer to human enters waiting state', waiting, await u.js(`document.querySelector('.sup-status')?.textContent`));
  await snap(u, 'user-desktop-waiting.png');
} catch (e) {
  check('user desktop test exception', false, e.stack || e.message);
}

// ------------------------------- admin desktop ------------------------------
const a = await openBrowser({ port: 9462, width: 1440, height: 1000, profileName: 'support-ui-admin' });
attach(a, adminDesktop.errors, adminDesktop.failed);
try {
  await a.goto(`${BASE}/admin.html?supui=${Date.now()}`, 1400);
  let res = await adminLogin(a);
  check('admin login for support workbench', res === 200, res);
  await a.goto(`${BASE}/admin.html?supui=${Date.now()}#/support`, 2000);
  let ready = await waitFor(a, `!!document.querySelector('#admin-view h1') && document.querySelector('#admin-view h1').innerText.includes('客服工作台')`, 'admin support ready');
  check('admin support workbench renders', ready, await a.js(`document.querySelector('#admin-view h1')?.innerText || ''`));
  await sleep(500);
  const adminList = await a.js(`(() => ({
    h1: document.querySelector('#admin-view h1')?.innerText,
    rows: [...document.querySelectorAll('[data-support-row]')].map((r) => ({ id: r.dataset.supportRow, text: r.innerText.replace(/\\s+/g,' ').slice(0,180), unread: !!r.querySelector('.support-unread-pill') })),
    kpis: [...document.querySelectorAll('.support-kpi')].map(k => k.innerText.replace(/\\s+/g,' ').slice(0,80)),
    filters: [...document.querySelectorAll('[data-support-status]')].map(b => b.dataset.supportStatus),
    targetRole: document.querySelector('#admin-sidebar')?.innerText?.includes('客服工作台') || document.body.innerText.includes('客服工作台'),
    width: innerWidth, scrollWidth: document.documentElement.scrollWidth,
  }))()`);
  console.log('ADMIN_LIST', JSON.stringify(adminList).slice(0, 900));
  const myRow = adminList.rows.find((x) => Number(x.id) === cid);
  check('admin list shows user conversation', !!myRow, cid);
  check('admin list has 5 KPI cards and 7 filters', adminList.kpis.length === 5 && adminList.filters.length === 7, `${adminList.kpis.length}/${adminList.filters.length}`);
  check('admin desktop no horizontal overflow', adminList.scrollWidth === adminList.width, `${adminList.scrollWidth}/${adminList.width}`);
  await snap(a, 'admin-desktop-list.png');

  // Filter to waiting then back to all.
  await a.js(`document.querySelector('[data-support-status="waiting"]').click()`);
  await waitFor(a, `document.querySelector('[data-support-status="waiting"]')?.classList.contains('is-active') && [...document.querySelectorAll('[data-support-row]')].every(r => /等待接入/.test(r.innerText))`, 'waiting filter applied');
  const waitingFilter = await a.js(`(() => { const rows=[...document.querySelectorAll('[data-support-row]')]; return { count:rows.length, texts:rows.map(r=>r.innerText.replace(/\\s+/g,' ').slice(0,140)) }; })()`);
  check('waiting filter returns waiting rows', waitingFilter.count >= 1 && waitingFilter.texts.every((t) => /等待接入/.test(t)), JSON.stringify(waitingFilter).slice(0, 180));
  await a.js(`document.querySelector('[data-support-status="all"]').click()`);
  await waitFor(a, `document.querySelector('[data-support-status="all"]')?.classList.contains('is-active')`, 'all filter restored');
  await sleep(250);

  // Open conversation drawer.
  await a.js(`document.querySelector('[data-support-open="${cid}"]').click()`);
  let drawerOpen = await waitFor(a, `!!document.querySelector('#support-admin-thread') && document.querySelector('#support-admin-thread').innerText.includes('提现审核一般多久')`, 'admin drawer opens');
  check('admin opens conversation drawer with full thread', drawerOpen, await a.js(`document.querySelector('.drawer .drawer-title h2')?.innerText || ''`));
  await snap(a, 'admin-desktop-drawer.png');

  // Priority change via UI.
  await a.js(`(() => { const s=document.querySelector('#support-priority-select'); s.value='urgent'; s.dispatchEvent(new Event('change',{bubbles:true})); })()`);
  const priorityOk = await waitFor(a, `document.querySelector('#support-priority-select')?.value === 'urgent' && !document.querySelector('#support-priority-select')?.disabled`, 'priority urgent applied');
  check('admin UI can update priority', priorityOk);

  // Reply via UI.
  const replyText = '您好，请把充值 TxID 发给我，我们马上帮您核对。';
  await a.js(`(() => { const el=document.querySelector('#support-reply-input'); el.value=${JSON.stringify(replyText)}; el.dispatchEvent(new Event('input',{bubbles:true})); document.querySelector('#support-reply-form').requestSubmit(); })()`);
  const replyOk = await waitFor(a, `document.querySelector('#support-admin-thread')?.innerText.includes('TxID 发给我')`, 'admin reply appears');
  check('admin can reply from drawer', replyOk, await a.js(`document.querySelector('#support-admin-thread')?.innerText.slice(-160) || ''`));
  await waitFor(a, `!!document.querySelector('[data-support-row="${cid}"]') && /处理中/.test(document.querySelector('[data-support-row="${cid}"]')?.innerText || '')`, 'list assigned after reply');
  const listAfterReply = await a.js(`document.querySelector('[data-support-row="${cid}"]')?.innerText.replace(/\\s+/g,' ').slice(0,220) || ''`);
  check('list shows assigned after admin reply', /处理中/.test(listAfterReply), listAfterReply);
  await snap(a, 'admin-desktop-replied.png');

  // Close via UI; patch window.confirm so the native dialog is auto-approved.
  await a.js(`window.confirm = () => true; document.querySelector('[data-support-admin-close]')?.click()`);
  const closedDrawer = await waitFor(a, `!!document.querySelector('.support-closed-note') && !!document.querySelector('[data-support-admin-reopen]')`, 'admin close done');
  check('admin can close conversation via drawer', closedDrawer);
  await snap(a, 'admin-desktop-closed.png');
  await a.js(`document.querySelector('.drawer .modal-close')?.click()`);
  await sleep(350);
} catch (e) {
  check('admin desktop test exception', false, e.stack || e.message);
}

// ------------------------------- user desktop, second pass ----------------
try {
  await u.goto(`${BASE}/?supui=${Date.now()}#/support`, 1600);
  let loaded = await waitFor(u, `!!document.querySelector('.sup-chat-header')`, 'user reload after admin reply');
  const afterAdmin = await u.js(`(() => ({
    status: document.querySelector('.sup-status')?.textContent?.trim(),
    text: document.querySelector('[data-support-messages]')?.innerText?.replace(/\\s+/g, ' ').slice(-300),
    closedBar: !!document.querySelector('.sup-closed-bar'),
    rating: !!document.querySelector('.sup-rating'),
    agent: document.querySelectorAll('.sup-message.is-agent').length,
  }))()`);
  console.log('AFTER_ADMIN', JSON.stringify(afterAdmin));
  check('user sees admin reply, closed state and rating form', afterAdmin.agent >= 1 && /会话已结束/.test(afterAdmin.status || '') && afterAdmin.closedBar && afterAdmin.rating, afterAdmin.status);

  // Rate 5 stars and submit.
  await u.js(`(() => { document.querySelector('[data-support-rate="5"]')?.click(); const el=document.querySelector('[data-support-rating-comment]'); if(el){el.value='问题解决得很及时'; el.dispatchEvent(new Event('input',{bubbles:true}));} document.querySelector('[data-support-rate-submit]')?.click(); })()`);
  const rated = await waitFor(u, `!!document.querySelector('.sup-rating-done')`, 'rating submitted');
  check('user can rate closed conversation from UI', rated, await u.js(`document.querySelector('.sup-rating-done')?.innerText?.replace(/\\s+/g,' ').slice(0,120)`));
  await snap(u, 'user-desktop-rated.png');
  await u.js(`document.querySelector('[data-support-reopen]')?.click()`);
  const reopened = await waitFor(u, `document.querySelector('.sup-status')?.textContent?.includes('等待人工客服') && !!document.querySelector('[data-support-input]')`, 'user reopen');
  check('user can reopen conversation from UI', reopened);

  // New conversation button
  const oldCid = cid;
  await u.js(`document.querySelector('[data-support-new]')?.click()`);
  const newCid = await waitFor(u, `(() => { const el=document.querySelector('[data-support-open].is-active'); return el && Number(el.dataset.supportOpen) !== ${oldCid}; })()`, 'new conversation button').then(async () => u.js(`Number(document.querySelector('[data-support-open].is-active')?.dataset.supportOpen || 0)`));
  check('new consultation button creates fresh thread', newCid > 0 && newCid !== oldCid, `${oldCid}→${newCid}`);
  await snap(u, 'user-desktop-new-conversation.png');
} catch (e) {
  check('user desktop second-pass exception', false, e.stack || e.message);
}

// ------------------------------- mobile user --------------------------------
const um = await openBrowser({ port: 9463, width: 390, height: 844, profileName: 'support-ui-user-mobile' });
attach(um, mobile.errors, mobile.failed);
try {
  await um.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
  await um.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 2 });
  await um.goto(`${BASE}/?supuim=${Date.now()}`, 1200);
  const res = await login(um, username, password);
  check('mobile support user login', res === 200, res);
  await um.goto(`${BASE}/?supuim=${Date.now()}#/support`, 1800);
  const mReady = await waitFor(um, `!!document.querySelector('[data-support-page] .sup-messages')`, 'mobile support ready');
  await sleep(700);
  const mInfo = await um.js(`(() => ({
    h1: document.querySelector('.exchange-view h1')?.innerText || document.querySelector('.support-page h1')?.innerText,
    iw: innerWidth, sw: document.documentElement.scrollWidth, sh: document.documentElement.scrollHeight,
    convs: document.querySelectorAll('[data-support-open]').length,
    threads: document.querySelectorAll('.sup-message').length,
    input: !!document.querySelector('[data-support-input]'),
    footerDock: !!document.querySelector('.mobile-dock, .mobile-nav, [data-mobile-nav]'),
    bodyOverflow: getComputedStyle(document.body).overflowX,
  }))()`);
  console.log('MOBILE', JSON.stringify(mInfo));
  check('mobile support renders without overflow', mReady && mInfo.h1?.includes('在线客服') && mInfo.sw === mInfo.iw, `${mInfo.sw}/${mInfo.iw} h=${mInfo.sh}`);
  check('mobile support conversation usable', mInfo.threads >= 1 && mInfo.input, `${mInfo.threads} messages`);
  await snap(um, 'user-mobile-support.png');
  await snap(um, 'user-mobile-support-full.png', true);

  // mobile quick topic interaction still works
  const beforeCount = await um.js(`document.querySelectorAll('.sup-message').length`);
  await um.js(`document.querySelector('[data-support-topic]')?.click()`);
  const mAnswered = await waitFor(um, `document.querySelectorAll('.sup-message').length > ${beforeCount}`, 'mobile quick topic answered', 9000);
  check('mobile quick topic works', mAnswered, `${beforeCount}→${await um.js(`document.querySelectorAll('.sup-message').length`)}`);
} catch (e) {
  check('mobile user exception', false, e.stack || e.message);
}

// ------------------------------- mobile admin -------------------------------
const am = await openBrowser({ port: 9464, width: 390, height: 844, profileName: 'support-ui-admin-mobile' });
attach(am, adminMobile.errors, adminMobile.failed);
try {
  await am.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
  await am.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 2 });
  await am.goto(`${BASE}/admin.html?supadm=${Date.now()}`, 1200);
  const res = await adminLogin(am);
  check('mobile admin login', res === 200, res);
  await am.goto(`${BASE}/admin.html?supadm=${Date.now()}#/support`, 2000);
  const amReady = await waitFor(am, `!!document.querySelector('#admin-view h1') && document.querySelector('#admin-view h1').innerText.includes('客服工作台')`, 'mobile admin support ready');
  await sleep(500);
  const amInfo = await am.js(`(() => ({
    h1: document.querySelector('#admin-view h1')?.innerText,
    iw: innerWidth, sw: document.documentElement.scrollWidth,
    rows: document.querySelectorAll('[data-support-row]').length,
    filters: document.querySelectorAll('[data-support-status]').length,
    search: !!document.querySelector('#support-search-input'),
    tableScroll: !!document.querySelector('.support-table')?.closest('.table-scroll'),
  }))()`);
  console.log('ADMIN_MOBILE', JSON.stringify(amInfo));
  check('mobile admin workbench no page overflow', amReady && amInfo.sw === amInfo.iw, `${amInfo.sw}/${amInfo.iw}`);
  await snap(am, 'admin-mobile-list.png');
  await snap(am, 'admin-mobile-list-full.png', true);
  const firstOpen = await am.js(`document.querySelector('[data-support-open]')?.getAttribute('data-support-open') || ''`);
  if (firstOpen) {
    await am.js(`document.querySelector('[data-support-open]').click()`);
    const mDrawer = await waitFor(am, `!!document.querySelector('#support-admin-thread')`, 'mobile admin drawer');
    check('mobile admin conversation drawer opens', mDrawer);
    await snap(am, 'admin-mobile-drawer.png');
  }
} catch (e) {
  check('mobile admin exception', false, e.stack || e.message);
}

// ------------------------------- collect and write report ----------------
await sleep(500);
for (const [label, entry, errs, failed] of [
  ['desktop user', desktop, desktop.errors, desktop.failed],
  ['desktop admin', adminDesktop, adminDesktop.errors, adminDesktop.failed],
  ['mobile user', mobile, mobile.errors, mobile.failed],
  ['mobile admin', adminMobile, adminMobile.errors, adminMobile.failed],
]) {
  console.log(label, 'errors', errs.length, JSON.stringify(errs.slice(0, 4)), 'failed', failed.length, JSON.stringify(failed.slice(0, 5)));
  check(`${label} has no browser exceptions or unexpected HTTP errors`, errs.length === 0 && failed.length === 0, JSON.stringify({ errs: errs.slice(0, 3), failed: failed.slice(0, 3) }));
}
await u.close(); await a.close(); await um.close(); await am.close();

const failedChecks = checks.filter((c) => !c.ok);
const report = { ok: failedChecks.length === 0, username, cid, checks, failed: failedChecks, browser: { desktop, adminDesktop, mobile, adminMobile } };
writeFileSync(OUT + 'ui-report.json', JSON.stringify(report, null, 2));
console.log(`SUPPORT_UI ${checks.length - failedChecks.length}/${checks.length} pass`);
if (failedChecks.length) process.exitCode = 1;
