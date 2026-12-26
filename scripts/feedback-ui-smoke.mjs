import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { openBrowser, sleep } from './lib/cdp-client.mjs';

const BASE = 'http://127.0.0.1:4317';
const OUT = fileURLToPath(new URL('../artifacts/feedback-round/', import.meta.url));
mkdirSync(OUT, { recursive: true });
const checks = [];
const errors = [];
function check(name, ok, detail = '') {
  checks.push({ name, ok: Boolean(ok), detail: String(detail).slice(0, 1000) });
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ' :: ' + String(detail).slice(0, 500) : ''}`);
}
async function waitFor(b, expression, label, timeout = 18000) {
  const start = Date.now();
  while (Date.now() - start < timeout) {
    try { if (await b.js(expression)) return true; } catch {}
    await sleep(250);
  }
  console.log('WAIT_TIMEOUT', label);
  return false;
}
async function auth(b, user, action = 'register') {
  const result = await b.js(`fetch('/api/auth/${action}', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(${JSON.stringify(user)}) }).then(async r => ({ status: r.status, body: await r.text() }))`);
  return result;
}
async function accountFlags(b) {
  return b.js(`(() => {
    const av = document.querySelector('.acct2-avatar .sys-avatar');
    const viewText = document.querySelector('.exchange-view')?.innerText || '';
    return {
      hash: location.hash,
      avatar: av?.dataset.avatarId || '',
      avatarHref: document.querySelector('.acct2-avatar')?.getAttribute('href') || '',
      hasKycStatusText: /未认证|已认证|Unverified|Verified/.test(viewText),
      hasKycLink: [...document.querySelectorAll('a,button')].some((e) => /身份认证|identity/i.test(e.textContent || '') && (e.getAttribute('href') || '').includes('kyc')),
      text: viewText.slice(0, 700),
    };
  })()`);
}
async function settingsFlags(b) {
  return b.js(`(() => {
    const form = document.querySelector('[data-settings-form]');
    return {
      options: form?.querySelectorAll('.avatar-option').length || 0,
      radios: form?.querySelectorAll('input[name="avatar"]').length || 0,
      checked: form?.querySelector('input[name="avatar"]:checked')?.value || '',
      selectedOption: form?.querySelector('.avatar-option.is-selected input')?.value || '',
      preview: form?.querySelector('[data-avatar-preview] .sys-avatar')?.dataset.avatarId || '',
      topbar: document.querySelector('.topbar-avatar .sys-avatar')?.dataset.avatarId || '',
      sidebar: document.querySelector('.sidebar-avatar .sys-avatar')?.dataset.avatarId || '',
      displayName: form?.querySelector('[name="displayName"]')?.value || '',
    };
  })()`);
}
async function saveAvatar(b, avatar, displayName) {
  await b.js(`(() => {
    const form = document.querySelector('[data-settings-form]');
    const radio = form.querySelector('input[name="avatar"][value="${avatar}"]');
    radio.click();
    const name = form.querySelector('[name="displayName"]');
    name.value = ${JSON.stringify(displayName)};
    name.dispatchEvent(new Event('input', { bubbles: true }));
    form.requestSubmit();
  })()`);
  const ok = await waitFor(b, `!!document.querySelector('.toast') && /设置已保存/.test(document.querySelector('.toast').innerText)`, 'settings saved toast', 10000);
  if (!ok) await sleep(1200);
  await sleep(500);
  return ok;
}

let d; let m; let w;
try {
  const suffix = Date.now().toString(36).slice(-5);
  const password = 'Feedback123!';
  const duser = `fbd_${suffix}`;
  d = await openBrowser({ port: 9511, width: 1440, height: 1000, profileName: 'feedback-desk', localeSeed: 'zh-CN' });
  await d.goto(`${BASE}/?fbdesk=1`, 1600);
  const dr = await auth(d, { username: duser, displayName: '头像测试用户', password });
  check('desktop register accepted', dr.status === 201 || dr.status === 200, `${dr.status} ${dr.body.slice(0, 140)}`);
  await d.goto(`${BASE}/?fbdesk=2#/settings`, 2300);
  await waitFor(d, `!!document.querySelector('[data-settings-form]')`, 'desk settings ready');
  const s0 = await settingsFlags(d);
  check('settings renders 8 system avatar options', s0.options === 8 && s0.radios === 8, JSON.stringify(s0));
  check('settings defaults to saved avatar and all slots agree', s0.checked === s0.selectedOption && s0.checked === s0.preview && s0.checked === s0.topbar && s0.checked === s0.sidebar, JSON.stringify(s0));
  await d.screenshot(`${OUT}settings-avatar-desktop.png`);
  await d.screenshot(`${OUT}settings-avatar-desktop-full.png`, { fullPage: true });

  const saved = await saveAvatar(d, 'avatar-5', '头像测试已改');
  const after = await settingsFlags(d);
  check('avatar + display name save shows toast and keeps 8 options', saved && after.options === 8, JSON.stringify(after));
  check('avatar selection updates preview, checked radio, topbar and sidebar', after.checked === 'avatar-5' && after.selectedOption === 'avatar-5' && after.preview === 'avatar-5' && after.topbar === 'avatar-5' && after.sidebar === 'avatar-5', JSON.stringify(after));
  const shellName = await d.js(`document.querySelector('[data-user-display-name]')?.textContent`);
  check('new display name applies across the tab', after.displayName === '头像测试已改' && shellName === '头像测试已改', `${after.displayName} / ${shellName}`);
  const apiAfter = await d.js(`fetch('/api/account/overview').then(r=>r.json())`);
  check('account API persists the chosen avatar', apiAfter?.data?.user?.avatar === 'avatar-5', JSON.stringify({ avatar: apiAfter?.data?.user?.avatar, displayName: apiAfter?.data?.user?.displayName }));
  await d.screenshot(`${OUT}settings-avatar-saved-desktop.png`);

  await d.js(`location.hash = '#/account'`);
  await waitFor(d, `!!document.querySelector('.acct2-page')`, 'desk account ready');
  const acc = await accountFlags(d);
  check('account hero shows the selected system avatar', acc.avatar === 'avatar-5', `${acc.avatar}`);
  check('account hero links to profile settings', acc.avatarHref === '#/settings' && acc.hasKycLink, `${acc.avatarHref} ${acc.hasKycLink}`);
  check('account personal page no longer shows KYC status', !acc.hasKycStatusText, acc.hasKycStatusText ? acc.text : 'no KYC badges in personal view');
  await d.screenshot(`${OUT}account-avatar-desktop.png`);
  await d.screenshot(`${OUT}account-avatar-desktop-full.png`, { fullPage: true });
  await d.js(`document.querySelector('.acct2-avatar').click()`);
  await waitFor(d, `location.hash.includes('/settings') && !!document.querySelector('[data-settings-form]')`, 'avatar link opens settings');
  check('clicking the account avatar enters profile settings', (await d.js('location.hash')).includes('/settings'), await d.js('location.hash'));

  // Mobile: same account; settings and account should display the same avatar.
  m = await openBrowser({ port: 9512, width: 390, height: 844, profileName: 'feedback-mobile', localeSeed: 'zh-CN' });
  await m.goto(`${BASE}/?fbmobile=1`, 1400);
  const ml = await auth(m, { username: duser, password }, 'login');
  check('mobile login accepted', ml.status === 200, `${ml.status}`);
  await m.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
  await m.goto(`${BASE}/?fbmobile=2#/settings`, 2200);
  await waitFor(m, `!!document.querySelector('[data-settings-form]')`, 'mobile settings ready');
  const ms = await settingsFlags(m);
  const mWidth = await m.js(`({ inner: innerWidth, scroll: document.documentElement.scrollWidth, options: document.querySelectorAll('.avatar-option').length })`);
  check('mobile settings shows 8 avatars without horizontal overflow', ms.options === 8 && mWidth.inner === 390 && mWidth.scroll <= 390, JSON.stringify({ ...mWidth, ...ms }));
  await m.screenshot(`${OUT}settings-avatar-mobile.png`);
  await saveAvatar(m, 'avatar-3', '手机头像');
  await m.js(`location.hash = '#/account'`);
  await waitFor(m, `!!document.querySelector('.acct2-page')`, 'mobile account ready');
  const ma = await accountFlags(m);
  const mw = await m.js(`({ inner: innerWidth, scroll: document.documentElement.scrollWidth })`);
  check('mobile account shows selected avatar and no KYC badge', ma.avatar === 'avatar-3' && !ma.hasKycStatusText && mw.inner === 390 && mw.scroll <= 390, JSON.stringify({ ...ma, ...mw }));
  await m.screenshot(`${OUT}account-avatar-mobile.png`);
  await m.screenshot(`${OUT}account-avatar-mobile-full.png`, { fullPage: true });

  // 390 wallet deposit: inspect the formerly dark panel and actual foreground/background.
  await m.js(`location.hash = '#/wallet?tab=deposit'`);
  await waitFor(m, `!!document.querySelector('.wallet-page')`, 'mobile wallet ready');
  await sleep(900);
  const dep = await m.js(`(() => {
    const panels = [...document.querySelectorAll('.wallet-page .panel, .wallet-page section')];
    const p = panels.find((el) => /充值 USDT|Deposit USDT/.test(el.innerText || '') && el.getBoundingClientRect().height > 150) || document.querySelector('[data-funding-panel="deposit"]');
    if (!p) return { found: false, text: document.querySelector('.exchange-view')?.innerText.slice(0, 400) || '' };
    const cs = getComputedStyle(p);
    const title = [...p.querySelectorAll('h2,h3')].map(e=>e.innerText).slice(0,4);
    return { found: true, cls: p.className, bg: cs.backgroundColor, bgImg: cs.backgroundImage.slice(0,300), color: cs.color, title, text: p.innerText.slice(0,350), rect: { w: Math.round(p.getBoundingClientRect().width), top: Math.round(p.getBoundingClientRect().top) } };
  })()`);
  const depPale = dep.found && (() => {
    const m = /rgba?\(([^)]+)\)/.exec(dep.bg || '');
    if (!m) return false;
    const nums = m[1].split(',').map(Number);
    return nums.length < 4 || nums[3] > 0.5;
  })();
  await m.screenshot(`${OUT}wallet-deposit-mobile.png`);
  await m.screenshot(`${OUT}wallet-deposit-mobile-full.png`, { fullPage: true });
  check('mobile deposit panel is light and readable', depPale && dep.found, JSON.stringify(dep).slice(0, 800));
  await m.close(); m = null;

  // Mid-width trade (common laptop): the single market-order field must span the whole ticket row.
  w = await openBrowser({ port: 9513, width: 950, height: 950, profileName: 'feedback-midwidth', localeSeed: 'zh-CN' });
  await w.goto(`${BASE}/?fbtrade=1`, 1500);
  const wl = await auth(w, { username: duser, password }, 'login');
  check('mid-width login accepted', wl.status === 200, `${wl.status}`);
  await w.goto(`${BASE}/?fbtrade=2#/trade?symbol=BTC%2FUSDT`, 2400);
  await waitFor(w, `!!document.querySelector('#order-form')`, 'midwidth trade ready');
  await sleep(900);
  const tf = await w.js(`(() => {
    const form = document.querySelector('#order-form');
    const fields = [...form.children].filter((el) => el.classList.contains('field')).filter((el) => el.getBoundingClientRect().width > 0);
    const fr = form.getBoundingClientRect();
    const widths = fields.map((el) => ({ w: Math.round(el.getBoundingClientRect().width), tw: Math.round(el.getBoundingClientRect().top), label: el.innerText.slice(0,24) }));
    return { formW: Math.round(fr.width), fieldW: Math.round(fields[0]?.getBoundingClientRect().width || 0), fieldCount: fields.length, widths, display: getComputedStyle(form).display, cols: getComputedStyle(form).gridTemplateColumns };
  })()`);
  check('950px trade has no half-empty order-form column', tf.fieldCount >= 1 && tf.fieldW >= tf.formW * 0.95, JSON.stringify(tf).slice(0, 700));
  await w.screenshot(`${OUT}trade-950.png`);
  await w.screenshot(`${OUT}trade-950-full.png`, { fullPage: true });

  writeFileSync(`${OUT}report.json`, JSON.stringify({ checks, errors, passed: checks.filter((c) => c.ok).length, failed: checks.filter((c) => !c.ok).length }, null, 2));
  console.log(`RESULT pass=${checks.filter((c) => c.ok).length} fail=${checks.filter((c) => !c.ok).length}`);
} catch (error) {
  console.log('ERROR', error.stack || String(error));
  writeFileSync(`${OUT}report.json`, JSON.stringify({ checks, errors, fatal: String(error.stack || error) }, null, 2));
  process.exitCode = 1;
} finally {
  if (w) await w.close();
  if (m) await m.close();
  if (d) await d.close();
}
