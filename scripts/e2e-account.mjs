// End-to-end browser test for the new account, referral, KYC and wallet flow.
// Start a freshly reset sandbox first:
//   node server/src/reset.js && node server/src/index.js
// Then run:
//   node scripts/e2e-account.mjs
//
// This script creates real rows in the local sandbox database. Always reset
// before/after using it so the delivered workspace starts with a clean ledger.
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { openBrowser, sleep } from './lib/cdp-client.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const baseUrl = (process.env.BASE_URL || 'http://127.0.0.1:4317').replace(/\/$/, '');
const artifactDir = path.join(root, 'artifacts', 'account-e2e');
const shotsDir = path.join(artifactDir, 'screenshots');
const reportFile = path.join(artifactDir, 'report.json');
mkdirSync(shotsDir, { recursive: true });

const PASS = 'E2ePass123!';
const ADMIN_PASS = process.env.ADMIN_INITIAL_PASSWORD || 'Admin1234!';
const PNG_1X1 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wl2fQAAAABJRU5ErkJggg==';
const TRC_ADDRESS = 'TQn9Y2khEsLJW1ChVWFMSMeRDow5KcbLSE';
const checks = [];
const screenshots = [];

function record(condition, message) {
  if (!condition) throw new Error(`ASSERTION FAILED: ${message}`);
  checks.push(message);
  console.log(`  ok  ${message}`);
}

function q(value) {
  return JSON.stringify(value);
}

async function waitFor(page, expression, label, timeout = 15000) {
  const deadline = Date.now() + timeout;
  let last;
  while (Date.now() < deadline) {
    try {
      last = await page.js(expression);
      if (last) return last;
    } catch (error) {
      last = error.message;
    }
    await sleep(120);
  }
  throw new Error(`Timed out waiting for: ${label} (last=${String(last)})`);
}

async function shot(page, name, fullPage = false) {
  const file = path.join(shotsDir, `${name}.png`);
  await page.screenshot(file, { fullPage });
  screenshots.push(file);
}

async function api(page, requestPath, { method = 'GET', body } = {}) {
  const payload = body === undefined ? 'undefined' : q(JSON.stringify(body));
  return page.js(`(async () => {
    const init = { method: ${q(method)}, credentials: 'same-origin', headers: {} };
    if (${payload} !== undefined) {
      init.headers['Content-Type'] = 'application/json';
      init.body = ${payload};
    }
    const response = await fetch(${q(requestPath)}, init);
    let parsed = null;
    try { parsed = await response.json(); } catch { /* not JSON */ }
    return { status: response.status, body: parsed };
  })()`);
}

function dataOf(response, label) {
  if (response.status < 200 || response.status >= 300) {
    throw new Error(`${label} HTTP ${response.status}: ${JSON.stringify(response.body).slice(0, 500)}`);
  }
  if (!response.body || response.body.ok !== true) {
    throw new Error(`${label} was not ok: ${JSON.stringify(response.body).slice(0, 500)}`);
  }
  return response.body.data;
}

async function setField(page, selector, value) {
  const applied = await page.js(`(() => {
    const el = document.querySelector(${q(selector)});
    if (!el) return false;
    el.value = ${q(String(value))};
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
    return true;
  })()`);
  if (!applied) throw new Error(`Field not found: ${selector}`);
  const actual = await page.js(`document.querySelector(${q(selector)})?.value`);
  if (actual !== String(value)) throw new Error(`Could not set ${selector}: expected ${value}, got ${actual}`);
}

async function setFile(page, selector) {
  const applied = await page.js(`(() => {
    const input = document.querySelector(${q(selector)});
    if (!input) return false;
    const binary = atob('${PNG_1X1}');
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
    const file = new File([bytes], 'e2e.png', { type: 'image/png' });
    const transfer = new DataTransfer();
    transfer.items.add(file);
    input.files = transfer.files;
    input.dispatchEvent(new Event('change', { bubbles: true }));
    return input.files.length === 1;
  })()`);
  if (!applied) throw new Error(`File input not found: ${selector}`);
  await waitFor(page,
    `document.querySelector(${q(selector)})?.closest('.acct-upload')?.classList.contains('has-preview')`,
    `${selector} preview`, 10000);
}

function watchRuntime(page, label, sink) {
  page.on('Runtime.exceptionThrown', ({ exceptionDetails }) => {
    sink.push(`${label} pageerror: ${exceptionDetails?.exception?.description || exceptionDetails?.text || 'unknown'}`);
  });
  page.on('Runtime.consoleAPICalled', ({ type, args }) => {
    if (type !== 'error' && type !== 'assert') return;
    const message = (args || []).map((arg) => arg.value ?? arg.description ?? '').join(' ');
    if (/Failed to load resource: the server responded with a status of (401|403|404)/.test(message)) return;
    sink.push(`${label} console.${type}: ${message}`);
  });
}

async function openTab(port, name, width, height) {
  const page = await openBrowser({ port, profileName: `e2e-account-${name}`, width, height });
  const errors = [];
  watchRuntime(page, name, errors);
  return { page, errors };
}

async function registerOnLanding(page, { username, displayName, password, referralCode, prefilledRef }) {
  await waitFor(page, `Boolean(document.querySelector('.landing-page'))`, 'landing page');
  await page.js(`document.querySelector('[data-auth-open="register"]').click()`);
  await waitFor(page, `Boolean(document.querySelector('#register-form'))`, 'register modal');
  if (prefilledRef !== undefined) {
    const actual = await page.js(`document.querySelector('#auth-register-ref')?.value`);
    if (actual !== prefilledRef) throw new Error(`Referral field expected ${prefilledRef}, got ${actual}`);
  }
  await setField(page, '#auth-register-username', username);
  await setField(page, '#auth-register-display', displayName);
  await setField(page, '#auth-register-password', password);
  if (referralCode !== undefined) await setField(page, '#auth-register-ref', referralCode);
  await page.js(`document.querySelector('#register-form').requestSubmit()`);
  await waitFor(page, `Boolean(document.querySelector('.exchange-shell'))`, `${username} authenticated shell`, 15000);
}

async function rawRegister(username, displayName, referralCode) {
  const response = await fetch(`${baseUrl}/api/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, displayName, password: PASS, referralCode }),
  });
  const parsed = await response.json().catch(() => null);
  if (response.status !== 201 || !parsed?.ok) {
    throw new Error(`Raw register ${username} failed: HTTP ${response.status} ${JSON.stringify(parsed)}`);
  }
  const cookie = (response.headers.get('set-cookie') || '').split(';')[0];
  const overview = await fetch(`${baseUrl}/api/account/overview`, { headers: { cookie } }).then((r) => r.json());
  return { cookie, user: overview.data.user, code: overview.data.user.referralCode };
}

async function rawApi(cookie, requestPath, { method = 'GET', body } = {}) {
  const response = await fetch(`${baseUrl}${requestPath}`, {
    method,
    headers: { cookie, ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const parsed = await response.json().catch(() => null);
  return { status: response.status, body: parsed };
}

const run = async () => {
  const errors = [];
  let alice;
  let bob;
  let dave;
  let admin;

  try {
    // 0. The public surface must be anonymous and must not expose demo seeding.
    const health = await fetch(`${baseUrl}/api/health`).then((r) => r.json());
    record(health?.ok === true && health?.data?.mode === 'local' && health?.data?.demoOnly === false,
      'health reports local mode with demo disabled');
    const demoProbe = await fetch(`${baseUrl}/api/auth/demo`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}',
    });
    record(demoProbe.status === 404, 'legacy demo login endpoint is not available');

    alice = await openTab(9460, 'alice', 1440, 1000);
    admin = await openTab(9461, 'admin', 1440, 1000);
    bob = await openTab(9462, 'bob', 1440, 1000);
    dave = await openTab(9463, 'dave', 1440, 1000);
    const collect = (tab) => { errors.push(...tab.errors); };

    // 1. First visit is the Definof-inspired public landing page, not a login screen.
    await alice.page.goto(`${baseUrl}/`, 2500);
    await waitFor(alice.page, `Boolean(document.querySelector('.landing-page'))`, 'landing page');
    const landing = await alice.page.js(`({
      title: document.querySelector('#landing-hero-title')?.innerText || '',
      markets: document.querySelectorAll('[data-landing-market]').length,
      demoButtons: document.querySelectorAll('#demo-submit, [data-demo-login], [data-auth-demo]').length,
      text: document.body.innerText,
      overflow: document.documentElement.scrollWidth - window.innerWidth,
      loginLink: Boolean(document.querySelector('[data-auth-open="login"]')),
      registerLink: Boolean(document.querySelector('[data-auth-open="register"]')),
    })`);
    record(landing.title.includes('看清市场') && landing.loginLink && landing.registerLink,
      'landing hero and public login/register links render');
    record(landing.markets === 6, 'landing shows six live public-market cards');
    record(landing.demoButtons === 0 && !landing.text.includes('25,000') && !landing.text.includes('体验金'),
      'landing has no one-click demo or signup bonus promise');
    record(landing.overflow <= 1, `landing desktop has no horizontal overflow (${landing.overflow})`);
    await shot(alice.page, '01-landing-desktop');
    await shot(alice.page, '02-landing-desktop-full', true);

    // 2. A normal signup starts with zero funds and cannot bind or withdraw before KYC.
    await registerOnLanding(alice.page, { username: 'e2e_alice', displayName: 'Alice E2E', password: PASS });
    const aliceWallet0 = dataOf(await api(alice.page, '/api/wallet/overview'), 'alice wallet');
    const aliceTeam0 = dataOf(await api(alice.page, '/api/team'), 'alice team');
    const aliceLedger0 = dataOf(await api(alice.page, '/api/ledger'), 'alice ledger');
    record(aliceWallet0.balance.available === 0 && aliceWallet0.balance.locked === 0 && aliceWallet0.kyc.level === 0,
      'a newly registered account starts at 0 USDT with no KYC');
    record(Array.isArray(aliceLedger0) && aliceLedger0.length === 0, 'new account has an empty ledger (no welcome bonus)');
    record(/^[A-Z0-9]{8}$/.test(aliceTeam0.referralCode), 'account receives an 8-character referral code');
    record(aliceTeam0.rates.level1 === 1 && aliceTeam0.rates.level2 === 0.1 && aliceTeam0.rates.level3 === 0.01,
      'default referral rates are 1% / 0.1% / 0.01%');
    await alice.page.js(`location.hash = '#/dashboard'`);
    await waitFor(alice.page, `document.body.innerText.includes('我的资产') && document.body.innerText.includes('0.00')`, 'zero-balance dashboard');
    record(!(await alice.page.js(`document.body.innerText.includes('体验金')`)), 'dashboard uses no signup-bonus wording');
    await shot(alice.page, '03-dashboard-zero', true);

    await alice.page.js(`location.hash = '#/wallet?tab=withdraw'`);
    await waitFor(alice.page, `document.body.innerText.includes('提现前请先完成基础认证')`, 'wallet KYC gate');
    record(!(await alice.page.js(`Boolean(document.querySelector('[data-funding-withdraw]'))`)),
      'withdraw form is gated behind basic KYC');
    await shot(alice.page, '04-wallet-kyc-gate', true);
    const deniedCard = await api(alice.page, '/api/wallet/bank-cards', { method: 'POST', body: {
      cardNumber: '4242424242424242', cardholder: 'ALICE E2E', expiryMonth: 12, expiryYear: 2030, country: 'US',
    } });
    const deniedWithdraw = await api(alice.page, '/api/wallet/withdrawals', { method: 'POST', body: { amount: '10', method: 'wallet', addressId: 1 } });
    record(deniedCard.status === 403 && deniedWithdraw.status === 403, 'backend rejects card binding and withdrawal before KYC');

    // 3. Invite URL and three-level team chain Alice -> Bob -> Carol -> Dave.
    await bob.page.goto(`${baseUrl}/?ref=${encodeURIComponent(aliceTeam0.referralCode)}`, 2500);
    await waitFor(bob.page, `Boolean(document.querySelector('.landing-page'))`, 'bob referral landing');
    await registerOnLanding(bob.page, {
      username: 'e2e_bob', displayName: 'Bob E2E', password: PASS, prefilledRef: aliceTeam0.referralCode,
    });
    const bobCode = dataOf(await api(bob.page, '/api/team'), 'bob team').referralCode;
    record(Boolean(bobCode) && bobCode !== aliceTeam0.referralCode, 'referral link prefilled Alice code and Bob has his own code');
    const carol = await rawRegister('e2e_carol', 'Carol E2E', bobCode);
    await dave.page.goto(`${baseUrl}/?ref=${encodeURIComponent(carol.code)}`, 2500);
    await registerOnLanding(dave.page, {
      username: 'e2e_dave', displayName: 'Dave E2E', password: PASS, prefilledRef: carol.code,
    });
    const team3 = dataOf(await api(alice.page, '/api/team'), 'alice team after 3 invites');
    record(team3.summary.totalMembers === 3 && team3.levels.map((item) => item.count).join(',') === '1,1,1',
      'Alice team resolves exactly 1 / 1 / 1 members across three generations');
    record(team3.levels[2].members[0].username === 'e2e_dave' && team3.rewards.totalReward === 0,
      'third-generation member is Dave and no rebate exists before deposit approval');
    await alice.page.js(`location.hash = '#/team'`);
    await waitFor(alice.page, `Boolean(document.querySelector('[data-team-code]')) && document.body.innerText.includes('e2e_bob')`, 'team page');
    await shot(alice.page, '05-team-three-generations', true);
    await alice.page.js(`location.hash = '#/share'`);
    await waitFor(alice.page, `Boolean(document.querySelector('.share-qr-frame svg'))`, 'share QR code');
    record(await alice.page.js(`Boolean(document.querySelector('[data-share-link]')?.textContent.includes('?ref='))`), 'share page shows a referral link plus local QR');
    await shot(alice.page, '06-share-qr', true);

    // 4. Dave deposits 100 via the wallet UI; admin approval credits the three uplines.
    await dave.page.js(`location.hash = '#/wallet?tab=deposit'`);
    await waitFor(dave.page, `Boolean(document.querySelector('[data-funding-deposit]'))`, 'deposit form');
    await setField(dave.page, '#funding-network', 'TRC20');
    await setField(dave.page, '#funding-deposit-amount', '100');
    await dave.page.js(`document.querySelector('[data-demo-hash]').click()`);
    const generatedHash = await dave.page.js(`document.querySelector('#funding-deposit-tx')?.value || ''`);
    record(/^[0-9a-f]{32}$/i.test(generatedHash), 'deposit form can generate a valid 32-hex sandbox tx hash');
    await dave.page.js(`document.querySelector('[data-funding-deposit]').requestSubmit()`);
    await waitFor(dave.page, `Boolean(document.querySelector('[data-funding-order="deposit"][data-status="pending"]'))`, 'pending deposit row');
    const wallet1 = dataOf(await api(dave.page, '/api/wallet/overview'), 'dave wallet pending deposit');
    record(wallet1.deposits.length === 1 && wallet1.deposits[0].amount === 100 && wallet1.deposits[0].status === 'pending',
      'wallet deposit application is recorded as pending without crediting balance');
    await shot(dave.page, '07-wallet-deposit-pending', true);

    await admin.page.goto(`${baseUrl}/admin.html`, 1600);
    await waitFor(admin.page, `Boolean(document.querySelector('#login-form'))`, 'admin login form');
    await setField(admin.page, '#login-password', ADMIN_PASS);
    await admin.page.js(`document.querySelector('#login-form').requestSubmit()`);
    await waitFor(admin.page, `Boolean(document.querySelector('.admin-shell'))`, 'admin shell');
    const deposits = dataOf(await api(admin.page, '/api/admin/finance/deposits?status=pending'), 'admin pending deposits');
    record(deposits.total === 1 && deposits.items[0].amount === 100, 'admin finance queue sees Dave pending deposit');
    await admin.page.js(`location.hash = '#/finance'`);
    await waitFor(admin.page, `document.body.innerText.includes('e2e_dave') || document.body.innerText.includes('待审核充值')`, 'admin finance page');
    const depId = deposits.items[0].id;
    const approveDeposit = dataOf(await api(admin.page, `/api/admin/finance/deposits/${depId}/review`, {
      method: 'POST', body: { decision: 'approve', reason: 'E2E referral rebate verification' },
    }), 'approve deposit');
    record(approveDeposit.status === 'approved', 'admin approves the 100 USDT deposit');
    const afterAlice = dataOf(await api(alice.page, '/api/wallet/overview'), 'alice after deposit');
    const afterAliceTeam = dataOf(await api(alice.page, '/api/team'), 'alice team after deposit');
    const afterBob = dataOf(await api(bob.page, '/api/wallet/overview'), 'bob after deposit');
    const afterCarol = await rawApi(carol.cookie, '/api/wallet/overview');
    const afterDave = dataOf(await api(dave.page, '/api/wallet/overview'), 'dave after deposit');
    record(afterDave.balance.available === 100, 'deposit approval credits Dave 100 USDT');
    record(afterAlice.balance.available === 0.01 && afterBob.balance.available === 0.1 && dataOf(afterCarol, 'carol wallet').balance.available === 1,
      'approval pays generation rewards Carol 1, Bob 0.1, Alice 0.01 USDT');
    record(afterAliceTeam.summary.totalReward === 0.01 && afterAliceTeam.rewards.records.length === 1
      && afterAliceTeam.rewards.records[0].level === 3 && afterAliceTeam.rewards.records[0].fromUsername === 'e2e_dave',
      'Alice team summary records the third-generation reward and its source deposit');
    const aliceLedger1 = dataOf(await api(alice.page, '/api/ledger'), 'alice ledger after deposit');
    record(aliceLedger1.some((row) => row.kind === 'referral_rebate' && row.amount === 0.01), 'referral reward is recorded in the ledger audit trail');
    await alice.page.js(`location.hash = '#/team'`);
    await waitFor(alice.page, `document.querySelector('[data-team-code]') && document.body.innerText.includes('100.00')`, 'team page after deposit');
    record(await alice.page.js(`document.body.innerText.includes('e2e_dave') && document.body.innerText.includes('+0.01 USDT')`), 'team page reflects the approved deposit and reward');
    await shot(alice.page, '08-team-after-deposit', true);

    // 5. Full KYC through the real UI: Lv1 document upload, admin approval, Lv2 selfie, admin approval.
    await dave.page.js(`location.hash = '#/kyc'`);
    await waitFor(dave.page, `Boolean(document.querySelector('[data-kyc-form]'))`, 'basic KYC form');
    await setField(dave.page, '#kyc-country', 'CN');
    await setField(dave.page, '#kyc-doc-type', 'id_card');
    await setField(dave.page, '#kyc-name', 'Dave E2E');
    await setField(dave.page, '#kyc-number', '110101199001011234');
    await setFile(dave.page, '#kyc-front');
    await setFile(dave.page, '#kyc-back');
    record(await dave.page.js(`document.querySelector('[data-upload-change]')?.hidden === false`), 'KYC upload preview exposes change-image control after selecting a file');
    await dave.page.js(`document.querySelector('[data-kyc-form]').requestSubmit()`);
    await waitFor(dave.page, `Boolean(document.querySelector('.acct-alert.is-wait')) && document.body.innerText.includes('审核中')`, 'basic KYC pending');
    record((await dave.page.js(`document.body.innerText.includes('Lv1 认证审核中') && !document.querySelector('[data-kyc-form]')`)),
      'Lv1 application locks the form while pending');
    await shot(dave.page, '09-kyc-lv1-pending', true);

    await admin.page.js(`location.hash = '#/kyc'`);
    await waitFor(admin.page, `Boolean(document.querySelector('[data-kyc-open]'))`, 'admin KYC queue');
    record(await admin.page.js(`document.body.innerText.includes('e2e_dave') && document.body.innerText.includes('待审核')`), 'admin KYC queue shows Dave pending Lv1');
    const openedKyc = await admin.page.js(`(() => {
      const rows = [...document.querySelectorAll('tr')];
      const row = rows.find((item) => item.innerText.includes('e2e_dave'));
      const button = row?.querySelector('[data-kyc-open]');
      if (!button) return false;
      button.click();
      return true;
    })()`);
    record(openedKyc, 'admin opens Dave KYC dossier');
    await waitFor(admin.page, `Boolean(document.querySelector('.kyc-modal'))`, 'KYC dossier modal');
    const dossier = await admin.page.js(`({
      text: document.querySelector('.kyc-modal')?.innerText || '',
      previews: [...document.querySelectorAll('.kyc-modal img')].map((img) => img.getAttribute('src') || ''),
      hasApprove: Boolean(document.querySelector('[data-kyc-decision="approve"]')),
      hasReject: Boolean(document.querySelector('[data-kyc-decision="reject"]')),
    })`);
    record(dossier.text.includes('110101199001011234') && dossier.previews.filter((src) => src.startsWith('data:image/')).length >= 2 && dossier.hasApprove && dossier.hasReject,
      'KYC dossier displays identity fields and both locally stored document images');
    await shot(admin.page, '10-admin-kyc-dossier');
    await admin.page.js(`document.querySelector('[data-kyc-decision="approve"]').click()`);
    await waitFor(dave.page, `fetch('/api/kyc').then((r) => r.json()).then((body) => body.data?.level === 1)`, 'Dave Lv1 approved');
    record(true, 'admin approval raises Dave to Lv1');
    await admin.page.js(`location.hash = '#/overview'`);
    await waitFor(admin.page, `document.body.innerText.includes('运营总览')`, 'admin overview after approval');

    await dave.page.goto(`${baseUrl}/#/kyc`, 1400);
    await waitFor(dave.page, `Boolean(document.querySelector('[data-kyc-advanced]'))`, 'advanced KYC form');
    await setFile(dave.page, '#kyc-selfie');
    await dave.page.js(`document.querySelector('[data-kyc-advanced]').requestSubmit()`);
    await waitFor(dave.page, `Boolean(document.querySelector('.acct-alert.is-wait')) && document.body.innerText.includes('Lv2')`, 'Lv2 selfie pending');
    await admin.page.js(`location.hash = '#/kyc'`);
    await waitFor(admin.page, `Boolean(document.querySelector('[data-kyc-open]'))`, 'admin KYC queue Lv2');
    const openedLv2 = await admin.page.js(`(() => {
      const row = [...document.querySelectorAll('tr')].find((item) => item.innerText.includes('e2e_dave'));
      const button = row?.querySelector('[data-kyc-open]');
      if (!button) return false;
      button.click();
      return true;
    })()`);
    record(openedLv2, 'admin opens Dave advanced KYC dossier');
    await waitFor(admin.page, `Boolean(document.querySelector('.kyc-modal'))`, 'Lv2 KYC modal');
    const selfieViews = await admin.page.js(`[...document.querySelectorAll('.kyc-modal img')].filter((img) => (img.getAttribute('src') || '').startsWith('data:image/')).length`);
    record(selfieViews >= 1, 'advanced dossier displays the selfie image');
    await admin.page.js(`document.querySelector('[data-kyc-decision="approve"]').click()`);
    await waitFor(dave.page, `fetch('/api/kyc').then((r) => r.json()).then((body) => body.data?.level === 2)`, 'Dave Lv2 approved');
    record(true, 'admin approval raises Dave to Lv2');

    // 6. Only verified users bind one wallet address / one bank card, then withdraw with configurable fee.
    await dave.page.js(`location.hash = '#/wallet?tab=addresses'`);
    await waitFor(dave.page, `Boolean(document.querySelector('[data-funding-address]'))`, 'wallet address form');
    await setField(dave.page, '#funding-address-network', 'TRC20');
    await setField(dave.page, '#funding-address-value', TRC_ADDRESS);
    await setField(dave.page, '#funding-address-label', 'E2E wallet');
    await dave.page.js(`document.querySelector('[data-funding-address]').requestSubmit()`);
    await waitFor(dave.page, `Boolean(document.querySelector('[data-address-id]'))`, 'bound wallet address row');
    const wallet2 = dataOf(await api(dave.page, '/api/wallet/overview'), 'wallet after address');
    record(wallet2.addresses.length === 1 && wallet2.addresses[0].address === TRC_ADDRESS, 'KYC-approved user binds one TRC20 USDT address');

    await dave.page.js(`location.hash = '#/wallet?tab=cards'`);
    await waitFor(dave.page, `Boolean(document.querySelector('[data-bank-card-form]'))`, 'bank card form');
    await setField(dave.page, '#bank-card-number', '4242424242424242');
    await setField(dave.page, '#bank-card-holder', 'DAVE E2E');
    await setField(dave.page, '#bank-exp-month', '12');
    await setField(dave.page, '#bank-exp-year', '2030');
    await setField(dave.page, '#bank-country', 'US');
    await dave.page.js(`document.querySelector('[data-bank-card-form]').requestSubmit()`);
    await waitFor(dave.page, `Boolean(document.querySelector('[data-bank-card-id]'))`, 'bound bank card row');
    const wallet3 = dataOf(await api(dave.page, '/api/wallet/overview'), 'wallet after bank card');
    record(wallet3.bankCards.length === 1 && wallet3.bankCards[0].last4 === '4242' && !JSON.stringify(wallet3.bankCards).includes('4242424242424242'),
      'KYC-approved user binds a Visa card and only masked data is returned');
    await shot(dave.page, '11-wallet-bank-card', true);

    await dave.page.js(`location.hash = '#/wallet?tab=withdraw'`);
    await waitFor(dave.page, `Boolean(document.querySelector('[data-funding-withdraw]'))`, 'withdrawal form');
    await setField(dave.page, '#funding-withdraw-amount', '50');
    const feeText = await dave.page.js(`document.querySelector('[data-withdraw-fee]')?.textContent.trim()`);
    const netText = await dave.page.js(`document.querySelector('[data-withdraw-net]')?.textContent.trim()`);
    record(feeText === '1.00 USDT' && netText === '49.00 USDT', `2% fee preview shows 1.00 USDT and 49.00 net (got ${feeText} / ${netText})`);
    const withdrawDefault = await dave.page.js(`document.querySelector('[data-withdraw-method].is-active')?.dataset.withdrawMethod`);
    record(withdrawDefault === 'wallet', 'withdrawal form selects the bound wallet address by default');
    await dave.page.js(`document.querySelector('[data-funding-withdraw]').requestSubmit()`);
    await waitFor(dave.page, `Boolean(document.querySelector('[data-funding-order="withdrawal"][data-status="pending"]'))`, 'pending withdrawal row');
    let wallet4 = dataOf(await api(dave.page, '/api/wallet/overview'), 'wallet after withdrawal');
    const firstWithdrawal = wallet4.withdrawals[0];
    record(firstWithdrawal.amount === 50 && firstWithdrawal.fee === 1 && firstWithdrawal.netAmount === 49 && firstWithdrawal.status === 'pending',
      'withdrawal locks 50 USDT, charges 1 USDT (2%) and records 49 USDT net');
    await shot(dave.page, '12-wallet-withdraw-pending', true);

    // 7. Admin updates both fee and all referral rates. User-side quote reflects the new fee.
    const oldSettings = dataOf(await api(admin.page, '/api/admin/settings'), 'old settings');
    record(oldSettings.withdrawalFeePercent === 2, 'settings start at the default 2% withdrawal fee');
    const newSettings = dataOf(await api(admin.page, '/api/admin/settings', { method: 'PUT', body: {
      withdrawalFeePercent: 2.5, referralRates: { level1: 1.2, level2: 0.15, level3: 0.02 },
    } }), 'update settings');
    record(newSettings.withdrawalFeePercent === 2.5 && newSettings.referralPercent.level1 === 1.2 && newSettings.referralPercent.level3 === 0.02,
      'admin changes withdrawal fee to 2.5% and referral rates to 1.2 / 0.15 / 0.02');
    const updatedWallet4 = dataOf(await api(dave.page, '/api/wallet/overview'), 'wallet after settings update');
    record(updatedWallet4.settings.withdrawalFeePercent === 2.5, 'wallet overview receives the updated business settings');
    await dave.page.js(`location.hash = '#/wallet?tab=deposit'`);
    await dave.page.js(`location.hash = '#/wallet?tab=withdraw'`);
    await waitFor(dave.page, `Boolean(document.querySelector('[data-funding-withdraw]'))`, 'withdraw form after settings');
    await setField(dave.page, '#funding-withdraw-amount', '20');
    const feeText2 = await dave.page.js(`document.querySelector('[data-withdraw-fee]')?.textContent.trim()`);
    const netText2 = await dave.page.js(`document.querySelector('[data-withdraw-net]')?.textContent.trim()`);
    record(feeText2 === '0.50 USDT' && netText2 === '19.50 USDT', `new 2.5% fee preview is 0.50 USDT on 20 USDT (got ${feeText2} / ${netText2})`);
    record(dataOf(await api(alice.page, '/api/team'), 'alice team updated rates').rates.level1 === 1.2,
      'team API exposes updated referral rates immediately');

    // 8. Admin can directly pay a verified user's withdrawal; a bank withdrawal also works.
    const allWithdrawals = dataOf(await api(admin.page, '/api/admin/finance/withdrawals?status=pending'), 'admin withdrawal queue');
    record(allWithdrawals.items.some((item) => item.id === firstWithdrawal.id && item.status === 'pending'), 'admin withdrawal queue sees the new pending request');
    const paid = dataOf(await api(admin.page, `/api/admin/finance/withdrawals/${firstWithdrawal.id}/pay`, {
      method: 'POST', body: { reason: 'E2E manual local payout' },
    }), 'pay withdrawal');
    record(paid.status === 'paid', 'super admin directly marks the withdrawal as paid (manual local payout)');
    wallet4 = dataOf(await api(dave.page, '/api/wallet/overview'), 'wallet after payout');
    record(wallet4.balance.locked === 0 && wallet4.balance.available === 50, 'paying 50 removes it from locked balance');
    record(wallet4.withdrawals.some((item) => item.id === firstWithdrawal.id && item.status === 'paid' && item.netAmount === 49),
      'wallet history shows the paid withdrawal with its net amount');

    await dave.page.js(`location.hash = '#/wallet?tab=withdraw'`);
    await waitFor(dave.page, `Boolean(document.querySelector('[data-funding-withdraw]'))`, 'withdraw form after payout');
    await setField(dave.page, '#funding-withdraw-amount', '20');
    await dave.page.js(`document.querySelector('[data-withdraw-method="bank"]').click()`);
    record(await dave.page.js(`document.querySelector('[data-method-panel="bank"]')?.hidden === false`), 'withdrawal method switches to a bound bank card');
    await dave.page.js(`document.querySelector('[data-funding-withdraw]').requestSubmit()`);
    await waitFor(dave.page, `document.querySelectorAll('[data-funding-order="withdrawal"]').length === 2`, 'bank withdrawal row');
    const wallet5 = dataOf(await api(dave.page, '/api/wallet/overview'), 'wallet after bank withdrawal');
    const bankWithdrawal = wallet5.withdrawals.find((item) => item.id !== firstWithdrawal.id);
    record(bankWithdrawal?.method === 'bank' && bankWithdrawal?.fee === 0.5 && bankWithdrawal?.netAmount === 19.5 && bankWithdrawal?.address?.includes('4242'),
      'bank withdrawal uses the new 2.5% fee and records the bound card last four digits');

    // 9. Restore default business rules through the admin UI to prove the form persists them.
    await admin.page.goto(`${baseUrl}/admin.html#/rules`, 1400);
    await waitFor(admin.page, `Boolean(document.querySelector('#business-rules-form'))`, 'admin rules page');
    await setField(admin.page, '#rule-withdrawal-fee', '2');
    await setField(admin.page, '#rule-rate-1', '1');
    await setField(admin.page, '#rule-rate-2', '0.1');
    await setField(admin.page, '#rule-rate-3', '0.01');
    await admin.page.js(`document.querySelector('#business-rules-form').requestSubmit()`);
    await waitFor(admin.page, `document.querySelector('#rule-withdrawal-fee')?.value === '2' && document.querySelector('#rule-rate-1')?.value === '1'`, 'rules restored');
    const restored = dataOf(await api(admin.page, '/api/admin/settings'), 'restored settings');
    record(restored.withdrawalFeePercent === 2 && restored.referralPercent.level2 === 0.1, 'admin rules form restores the default 2% / 1 / 0.1 / 0.01 settings');
    await shot(admin.page, '13-admin-rules-restored', true);

    // 10. New user area/settings/logout/login smoke, and existing trading pages still render under the new shell.
    await alice.page.js(`location.hash = '#/account'`);
    await waitFor(alice.page, `Boolean(document.querySelector('[data-account-logout]'))`, 'account hub');
    record(await alice.page.js(`document.querySelector('[data-copy]') && document.body.innerText.includes('钱包') && document.body.innerText.includes('身份认证')`), 'account hub exposes wallet, KYC, security, team and referral controls');
    await shot(alice.page, '14-account-hub', true);
    await alice.page.js(`location.hash = '#/settings'`);
    await waitFor(alice.page, `Boolean(document.querySelector('[data-settings-form]'))`, 'settings page');
    await setField(alice.page, '#settings-name', 'Alice Updated');
    await setField(alice.page, '#settings-currency', 'EUR');
    await alice.page.js(`document.querySelector('[data-settings-form]').requestSubmit()`);
    await waitFor(alice.page, `(async () => (await (await fetch('/api/account/overview')).json()).data.user.displayName === 'Alice Updated')()`, 'settings saved');
    const updatedMe = dataOf(await api(alice.page, '/api/account/overview'), 'alice account after preferences');
    record(updatedMe.user.defaultCurrency === 'EUR', 'account preferences save display name and default currency');
    await shot(alice.page, '15-settings-mobile-ready', true);

    const oldRoutes = [
      ['dashboard', '我的资产'], ['markets', '币对行情'], ['exchanges', '交易量排名'],
      ['trade', '现货交易台'], ['earn', '合约交易'], ['swap', '币币兑换'], ['contracts', '合约交易'], ['loans', '借币'], ['lockup', '锁仓挖矿'], ['portfolio', '资产明细'], ['ledger', '资金账单'],
    ];
    for (const [route, probe] of oldRoutes) {
      await alice.page.js(`location.hash = '#/${route}'`);
      await waitFor(alice.page, `document.body.innerText.includes(${q(probe)})`, `legacy route ${route}`, 15000);
      const routeState = await alice.page.js(`({
        error: Boolean(document.querySelector('.error-state')),
        overflow: document.documentElement.scrollWidth - window.innerWidth,
        text: document.body.innerText.length,
      })`);
      if (routeState.error || routeState.overflow > 2 || routeState.text < 80) {
        throw new Error(`legacy route ${route} unhealthy: ${JSON.stringify(routeState)}`);
      }
    }
    record(true, 'dashboard, markets, exchanges, trade, earn(legacy alias → contracts), swap, contracts, loans, lockup, portfolio and ledger still render without visible errors');

    // 11. Mobile width check on key new pages.
    await alice.page.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
    for (const route of ['dashboard', 'account', 'team', 'share', 'wallet?tab=addresses', 'settings']) {
      await alice.page.goto(`${baseUrl}/#/${route}`, 900);
      await sleep(250);
      const overflow = await alice.page.js(`document.documentElement.scrollWidth - window.innerWidth`);
      record(overflow <= 1, `mobile ${route} has no horizontal overflow (${overflow})`);
    }
    await alice.page.goto(`${baseUrl}/#/account`, 900);
    await shot(alice.page, '16-account-mobile', true);
    await alice.page.goto(`${baseUrl}/#/wallet?tab=withdraw`, 900);
    await shot(alice.page, '17-wallet-mobile', true);

    // 12. Logout returns to the public landing page and login works without demo credentials.
    await alice.page.goto(`${baseUrl}/#/account`, 900);
    await alice.page.js(`document.querySelector('[data-account-logout]').click()`);
    await waitFor(alice.page, `Boolean(document.querySelector('[data-confirm-ok]'))`, 'logout confirmation');
    const confirmClicked = await alice.page.js(`(() => { const button=document.querySelector('[data-confirm-ok]'); if(!button)return false; button.click(); return true; })()`);
    if (confirmClicked) {
      await waitFor(alice.page, `Boolean(document.querySelector('.landing-page'))`, 'landing after logout');
    } else {
      throw new Error('logout confirmation button not found');
    }
    record(await alice.page.js(`Boolean(document.querySelector('[data-auth-open="login"]'))`), 'logout returns to the public landing page');
    await alice.page.js(`document.querySelector('[data-auth-open="login"]').click()`);
    await waitFor(alice.page, `Boolean(document.querySelector('#login-form'))`, 'login modal');
    await setField(alice.page, '#auth-login-username', 'e2e_alice');
    await setField(alice.page, '#auth-login-password', PASS);
    await alice.page.js(`document.querySelector('#login-form').requestSubmit()`);
    await waitFor(alice.page, `Boolean(document.querySelector('.exchange-shell'))`, 're-login to shell');
    await waitFor(alice.page, `(async () => (await (await fetch('/api/account/overview')).json()).data.user.displayName === 'Alice Updated')()`, 're-login restored saved profile');
    record(true, 'registered account can log out and log back in with its own password');

    for (const tab of [alice, admin, bob, dave]) collect(tab);
    record(errors.length === 0, `no uncaught page exceptions or unexpected console errors (${errors.join(' | ') || 'none'})`);
  } finally {
    for (const tab of [alice, admin, bob, dave]) {
      if (tab) { try { await tab.page.close(); } catch { /* ignore */ } }
    }
  }
};

let fatal = null;
try {
  await run();
} catch (error) {
  fatal = String(error?.stack || error);
  console.error('\nE2E FAILED:', fatal);
}

const report = {
  ok: !fatal,
  generatedAt: new Date().toISOString(),
  baseUrl,
  checks: checks.length,
  passed: checks.length,
  screenshots,
  failures: fatal ? [fatal] : [],
  otherErrors: [],
  checkMessages: checks,
};
writeFileSync(reportFile, JSON.stringify(report, null, 2));
console.log(`\n${report.ok ? 'PASS' : 'FAIL'}: ${checks.length} checks; ${screenshots.length} screenshots`);
console.log(`Report: ${reportFile}`);
if (fatal) process.exitCode = 1;
