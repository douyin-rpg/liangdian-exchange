// Browser smoke test for the default on-chain wallet path.
// Start from a reset database with WALLET_MODE=onchain (the default), then run:
//   node scripts/e2e-onchain.mjs
// It never signs or broadcasts a transaction. The chain gateway itself is
// covered by server/test/chain-wallet.test.js with a deterministic fake gateway.
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { openBrowser, sleep } from './lib/cdp-client.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const baseUrl = (process.env.BASE_URL || 'http://127.0.0.1:4317').replace(/\/$/, '');
const artifactDir = path.join(root, 'artifacts', 'onchain-e2e');
const shotsDir = path.join(artifactDir, 'screenshots');
const reportFile = path.join(artifactDir, 'report.json');
mkdirSync(shotsDir, { recursive: true });

const checks = [];
const screenshots = [];
const errors = [];
const username = `chain_${Date.now().toString(36).slice(-7)}`;
const displayName = 'Onchain E2E';
const password = 'ChainE2E123!';
let browser;

function check(condition, message) {
  if (!condition) throw new Error(`ASSERTION FAILED: ${message}`);
  checks.push(message);
  console.log(`  ok  ${message}`);
}

async function waitFor(expression, label, timeout = 15000) {
  const deadline = Date.now() + timeout;
  let last;
  while (Date.now() < deadline) {
    try {
      last = await browser.js(expression);
      if (last) return last;
    } catch (error) {
      last = error.message;
    }
    await sleep(120);
  }
  throw new Error(`Timed out waiting for ${label}: ${String(last)}`);
}

async function shot(name, fullPage = false) {
  const file = path.join(shotsDir, name);
  await browser.screenshot(file, { fullPage });
  screenshots.push(file);
}

async function setField(selector, value) {
  const done = await browser.js(`(() => {
    const el = document.querySelector(${JSON.stringify(selector)});
    if (!el) return false;
    el.value = ${JSON.stringify(value)};
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
    return true;
  })()`);
  if (!done) throw new Error(`Field not found: ${selector}`);
}

async function pageFetch(requestPath) {
  return browser.js(`(async () => {
    const response = await fetch(${JSON.stringify(requestPath)}, { credentials: 'same-origin' });
    return { status: response.status, body: await response.json().catch(() => null) };
  })()`);
}

try {
  const healthResponse = await fetch(`${baseUrl}/api/health`);
  const health = await healthResponse.json();
  check(healthResponse.status === 200, '服务健康检查返回 200');
  check(health.data?.walletMode === 'onchain', '服务处于默认链上钱包模式');
  check(health.data?.demoOnly === false, '默认模式不下发体验账号或体验金');

  browser = await openBrowser({ port: 9463, width: 1440, height: 1000, profileName: 'onchain-e2e' });
  browser.on('Runtime.exceptionThrown', ({ exceptionDetails }) => {
    errors.push(exceptionDetails?.exception?.description || exceptionDetails?.text || 'page exception');
  });
  browser.on('Runtime.consoleAPICalled', ({ type, args }) => {
    if (type !== 'error' && type !== 'assert') return;
    const message = (args || []).map((arg) => arg.value ?? arg.description ?? '').join(' ');
    // Anonymous boot probes /api/me once and receives the expected 401.
    if (/Failed to load resource: the server responded with a status of 401/.test(message)) return;
    errors.push(message);
  });

  await browser.goto(`${baseUrl}/`, 1200);
  await waitFor(`Boolean(document.querySelector('#landing-hero-title'))`, '公开落地页');
  const landingText = await browser.js('document.body.innerText');
  check(/看清市场/.test(landingText) && /创建账户/.test(landingText), '首次访问展示公开产品落地页');
  check(!/一键演示|一键进入演示|本地账本|不接真实资金|本地沙箱/.test(landingText), '落地页不再展示旧沙箱口径');
  check(await browser.js(`Boolean(document.querySelector('[data-auth-open="login"]'))`), '落地页提供登录入口');
  check(await browser.js(`Boolean(document.querySelector('[data-auth-open="register"]'))`), '落地页提供注册入口');
  await shot('01-landing.png');

  await browser.js(`document.querySelector('[data-auth-open="register"]').click()`);
  await waitFor(`Boolean(document.querySelector('#register-form'))`, '注册弹窗');
  await shot('02-register.png');
  await setField('#auth-register-username', username);
  await setField('#auth-register-display', displayName);
  await setField('#auth-register-password', password);
  await browser.js(`document.querySelector('#register-form').requestSubmit()`);
  await waitFor(`Boolean(document.querySelector('.exchange-shell'))`, '完成注册并进入工作台');
  await waitFor(`Boolean(document.querySelector('[data-total-equity]'))`, '资产总览');
  const equity = await browser.js(`document.querySelector('[data-total-equity]')?.textContent.trim()`);
  check(equity === '0.00', '新注册账户的资产从 0.00 USDT 开始');

  const account = await pageFetch('/api/account/overview');
  check(account.status === 200 && account.body?.ok === true, '注册后会话可读取账户中心');
  check(account.body.data?.user?.kycLevel === 0, '新用户的 KYC 等级为未认证');
  check(/^[A-Z0-9]{8}$/.test(account.body.data?.user?.referralCode || ''), '新用户自动获得 8 位专属邀请码');

  await browser.js(`location.hash = '#/wallet?tab=deposit'`);
  await waitFor(`Boolean(document.querySelector('.wallet-page[data-wallet-mode="onchain"]'))`, '链上钱包页');
  await waitFor(`document.querySelectorAll('.wallet-deposit-qr svg').length === 2`, '两个充值地址二维码', 20000);
  const wallet = await browser.js(`({
    networks: [...document.querySelectorAll('.funding-network')].map((card) => ({
      network: card.dataset.fundingNetwork,
      address: card.querySelector('[data-deposit-address]')?.textContent.trim(),
      confirmations: card.querySelector('.funding-network-confirm')?.textContent.trim(),
      qr: Boolean(card.querySelector('.wallet-deposit-qr svg')),
    })),
    manualDepositForm: Boolean(document.querySelector('[data-funding-deposit]')),
  })`);
  check(wallet.networks.length === 2, '钱包显示 TRC20 与 ERC20 两个网络');
  const trc = wallet.networks.find((row) => row.network === 'TRC20');
  const erc = wallet.networks.find((row) => row.network === 'ERC20');
  check(Boolean(trc?.address && /^T[1-9A-HJ-NP-Za-km-z]{33}$/.test(trc.address)), 'TRC20 显示当前用户专属地址');
  check(Boolean(erc?.address && /^0x[0-9a-fA-F]{40}$/.test(erc.address)), 'ERC20 显示当前用户专属地址');
  check(trc?.qr && erc?.qr, '两个充值地址均渲染二维码');
  check(trc?.confirmations === '19 次确认' && erc?.confirmations === '12 次确认', '充值卡片显示网络确认数');
  check(wallet.manualDepositForm === false, '链上充值页没有手工凭证或测试哈希表单');
  await shot('03-wallet-deposit-desktop.png', true);

  await browser.js(`location.hash = '#/wallet?tab=withdraw'`);
  await waitFor(`Boolean(document.querySelector('.acct-kyc-gate'))`, '未认证提现拦截');
  check(await browser.js(`Boolean(document.querySelector('.acct-kyc-gate')) && !document.querySelector('#funding-withdraw-amount')`), '未完成 KYC 时提现被身份认证拦截');
  await shot('04-wallet-withdraw-gate.png', true);

  await browser.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true, screenWidth: 390, screenHeight: 844 });
  await sleep(350);
  await browser.js(`location.hash = '#/wallet?tab=deposit'`);
  await waitFor(`document.querySelectorAll('.wallet-deposit-qr svg').length === 2`, '手机充值地址');
  const mobile = await browser.js(`({ viewport: innerWidth, scroll: document.documentElement.scrollWidth })`);
  check(mobile.viewport === 390 && mobile.scroll <= 390, '390px 手机端充值页无页面级横向溢出');
  await shot('05-wallet-deposit-mobile.png', true);
  await browser.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false, screenWidth: 1440, screenHeight: 1000 });

  await browser.js(`location.hash = '#/account'`);
  await waitFor(`Boolean(document.querySelector('.acct-page'))`, '账户中心');
  await browser.js(`location.hash = '#/team'`);
  await waitFor(`Boolean(document.querySelector('.acct-page'))`, '团队页');
  check(await browser.js(`document.body.innerText.includes(${JSON.stringify(account.body.data.user.referralCode)})`), '团队页显示本人邀请码');
  await shot('06-team-desktop.png', true);

  check(errors.length === 0, '浏览器控制台没有未处理异常或额外错误');
  const report = { ok: true, at: new Date().toISOString(), username, checks: checks.length, screenshots, errors, passed: checks };
  writeFileSync(reportFile, JSON.stringify(report, null, 2));
  console.log(`\nONCHAIN E2E PASSED: ${checks.length} checks, ${screenshots.length} screenshots.`);
} catch (error) {
  const report = { ok: false, at: new Date().toISOString(), username, error: error.stack || String(error), passed: checks, screenshots, errors };
  writeFileSync(reportFile, JSON.stringify(report, null, 2));
  console.error('ONCHAIN E2E FAILED:', error.stack || error);
  if (errors.length) console.error('BROWSER ERRORS:', JSON.stringify(errors.slice(0, 10), null, 2));
  process.exitCode = 1;
} finally {
  if (browser) await browser.close();
}
